import { HttpException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { masterReportGuard, OS_PAYABLE_CODES, REPORT_MAX_IN_FLIGHT, REPORT_WAIT_MS, ReportGuard, runReport } from "../../src/common/report-guard";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

/** UT-OP-B04 (os-payable SA rev 1 testing.md / SA-OP-15): the master report guard and `runReport`. */
const body = (error: unknown) => (error as HttpException).getResponse() as { error: { code: string; message: string; details?: Record<string, unknown> } };

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function fakeDb(onData: () => Promise<unknown> = async () => [{ n: 1 }]) {
  const statements: string[] = [];
  const options: unknown[] = [];
  const tx = { $queryRaw: vi.fn(async (strings: readonly string[]) => {
    const text = Array.isArray(strings) ? strings.join("?") : String((strings as { sql?: string }).sql);
    statements.push(text);
    return text.includes("set_config") ? [{}] : onData();
  }) };
  const db = { $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>, opts: unknown) => { options.push(opts); return work(tx); }) };
  return { db, statements, options, tx };
}

afterEach(() => { vi.useRealTimers(); });

describe("UT-OP-B04 ReportGuard", () => {
  it("two run at once; the third waits and receives the released slot (never more than 2 active)", async () => {
    const guard = new ReportGuard();
    const gates = [deferred(), deferred(), deferred()];
    let peak = 0;
    const order: number[] = [];
    const runs = gates.map((gate, index) => guard.run(async () => {
      peak = Math.max(peak, guard.inFlight);
      order.push(index);
      await gate.promise;
    }, "BUSY"));
    await Promise.resolve();
    expect(guard.inFlight).toBe(REPORT_MAX_IN_FLIGHT);
    expect(order).toEqual([0, 1]);
    gates[0].resolve();
    await runs[0];
    await new Promise((done) => setTimeout(done, 0));
    expect(order).toEqual([0, 1, 2]);
    expect(guard.inFlight).toBe(2);
    gates[1].resolve();
    gates[2].resolve();
    await Promise.all(runs);
    expect(peak).toBeLessThanOrEqual(2);
    expect(guard.inFlight).toBe(0);
  });

  it("full for 250 ms → 503 OS_PAYABLE_BUSY with details.retryAfterSeconds 2; the slot count is unchanged", async () => {
    vi.useFakeTimers();
    const guard = new ReportGuard();
    const gate = deferred();
    const holders = [guard.run(() => gate.promise, OS_PAYABLE_CODES.busy), guard.run(() => gate.promise, OS_PAYABLE_CODES.busy)];
    const third = guard.run(async () => "never", OS_PAYABLE_CODES.busy).catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(REPORT_WAIT_MS);
    const error = await third;
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect(body(error).error).toMatchObject({ code: "OS_PAYABLE_BUSY", details: { retryAfterSeconds: 2 } });
    expect(guard.inFlight).toBe(2);
    gate.resolve();
    await Promise.all(holders);
    expect(guard.inFlight).toBe(0);
  });

  it("one process-wide instance", () => {
    expect(masterReportGuard).toBeInstanceOf(ReportGuard);
  });
});

describe("UT-OP-B04 runReport", () => {
  it("set_config (timeout 5 s, read only, JIT off) is the first statement; READ COMMITTED, 8 s / maxWait 2 s", async () => {
    const { db, statements, options, tx } = fakeDb();
    const result = await runReport(new ReportGuard(), { codes: OS_PAYABLE_CODES, noJit: true }, (client) => client.$queryRaw`SELECT 1`, db as never);
    expect(result).toEqual([{ n: 1 }]);
    expect(statements[0]).toContain("set_config('statement_timeout'");
    expect(statements[0]).toContain("set_config('transaction_read_only', 'on', true)");
    expect(statements[0]).toContain("set_config('jit', 'off', true)");
    expect((tx.$queryRaw.mock.calls[0] as unknown[])[1]).toBe("5000");
    expect(((tx.$queryRaw.mock.calls[0] as unknown[])[2] as { sql: string }).sql).toBe(""); // no work_mem unless asked
    expect(options[0]).toEqual({ timeout: 8_000, maxWait: 2_000, isolationLevel: "ReadCommitted" });
  });

  it("workMemMb adds a transaction-local work_mem to the same set_config statement (bound value, no extra statement)", async () => {
    const { db, statements, tx } = fakeDb();
    await runReport(new ReportGuard(), { codes: OS_PAYABLE_CODES, noJit: true, workMemMb: 16 }, (client) => client.$queryRaw`SELECT 1`, db as never);
    expect(statements).toHaveLength(2);
    const workMem = (tx.$queryRaw.mock.calls[0] as unknown[])[2] as { sql: string; values: unknown[] };
    expect(workMem.sql).toBe(", set_config('work_mem', ?, true)");
    expect(workMem.values).toEqual(["16MB"]);
  });

  it("without noJit the JIT setting is left alone", async () => {
    const { db, statements } = fakeDb();
    await runReport(new ReportGuard(), { codes: OS_PAYABLE_CODES }, (client) => client.$queryRaw`SELECT 1`, db as never);
    expect(statements[0]).not.toContain("jit");
  });

  it("SQLSTATE 57014 → 503 OS_PAYABLE_TIMEOUT with details.limitSeconds 5 and no raw database text", async () => {
    const raw = Object.assign(new Error("canceling statement due to statement timeout on partner.purchase"), { cause: { code: "57014" } });
    const { db } = fakeDb(async () => { throw raw; });
    const error = await runReport(new ReportGuard(), { codes: OS_PAYABLE_CODES, noJit: true }, (client) => client.$queryRaw`SELECT 1`, db as never).catch((caught: unknown) => caught);
    expect((error as HttpException).getStatus()).toBe(503);
    expect(body(error).error).toMatchObject({ code: "OS_PAYABLE_TIMEOUT", details: { limitSeconds: 5 } });
    expect(JSON.stringify(body(error))).not.toContain("partner.purchase");
  });

  it("other errors pass through unchanged and release the slot", async () => {
    const guard = new ReportGuard();
    const other = new Error("boom");
    const { db } = fakeDb(async () => { throw other; });
    await expect(runReport(guard, { codes: OS_PAYABLE_CODES }, (client) => client.$queryRaw`SELECT 1`, db as never)).rejects.toBe(other);
    expect(guard.inFlight).toBe(0);
  });
});
