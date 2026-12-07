import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { loadErrorMessage, loadPayables, osPayableAccess, osPayableCalls, osPayableKeys, osPayableRetryDelay, retryOsPayable, type OsPayableTransport } from "@/features/os-payable/api";
import { emptyListState } from "@/features/os-payable/model";
import { gatewayError } from "../partner/helpers";
import { osPage, PAYABLE_APPROVED } from "./fixtures";

/** UT/IT FE-OP-004: master tRPC calls (input shape, bounds, parsing), batching cache, keys, access, retry and error texts. */
const ids = (n: number) => Array.from({ length: n }, (_, index) => `0193aaaa-0000-4000-8000-${String(index).padStart(12, "0")}`);

function transport(answers: Partial<Record<keyof OsPayableTransport, unknown>>) {
  return {
    options: vi.fn<OsPayableTransport["options"]>(async () => answers.options),
    rows: vi.fn<OsPayableTransport["rows"]>(async () => answers.rows),
    payables: vi.fn<OsPayableTransport["payables"]>(async () => answers.payables),
  } satisfies OsPayableTransport;
}

describe("FE-OP-004 calls", () => {
  it("rows: strict contract input (JSON arrays, defaults left out), parsed page with summary, unknown keys dropped", async () => {
    const server = transport({ rows: { ...osPage(), extra: "dropped" } });
    const signal = new AbortController().signal;
    const vendor = ids(1)[0];
    const page = await osPayableCalls(server).rows({ ...emptyListState(), status: "overdue", q: " PU ", vendorIds: [vendor] }, signal);
    expect(server.rows).toHaveBeenCalledWith({ q: "PU", status: "overdue", vendorIds: [vendor], page: 1, pageSize: 25 }, signal);
    expect(page.summary.counts.overdue).toBe(1);
    expect(page).not.toHaveProperty("extra");
    expect(page.items[0]).not.toHaveProperty("syncPending");
  });

  it("a malformed body is refused by the schema", async () => {
    const server = transport({ rows: { items: [{ purchaseId: "x" }], total: 1, page: 1, pageSize: 25 } });
    await expect(osPayableCalls(server).rows(emptyListState())).rejects.toThrow();
  });

  it("payables: { purchaseIds } as an array, 1..25 only", async () => {
    const server = transport({ payables: { items: [{ purchaseId: ids(1)[0], payables: [PAYABLE_APPROVED] }] } });
    const calls = osPayableCalls(server);
    const result = await calls.payables(ids(2));
    expect(server.payables.mock.calls[0][0]).toEqual({ purchaseIds: ids(2) });
    expect(result.items[0].truncated).toBe(false);
    expect(() => calls.payables([])).toThrow(RangeError);
    expect(() => calls.payables(ids(26))).toThrow(RangeError);
    expect(server.payables).toHaveBeenCalledTimes(1);
  });

  it("options: vendors and company currency", async () => {
    const server = transport({ options: { companyCurrency: "THB", vendors: [{ id: "v1", code: "V001", name: "Bangkok Gems" }] } });
    const options = await osPayableCalls(server).options(null);
    expect(server.options).toHaveBeenCalledTimes(1);
    expect(server.options.mock.calls[0][0]).toBeUndefined();
    await osPayableCalls(server).options({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(server.options.mock.calls[1][0]).toEqual({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(osPayableKeys.options(null)).toEqual(["master", "os-payable", "options", {}]);
    expect(osPayableKeys.options({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })).toEqual(["master", "os-payable", "options", { dueFrom: "2026-12-01", dueTo: "2026-12-31" }]);
    expect(options.vendors).toEqual([{ id: "v1", code: "V001", name: "Bangkok Gems" }]);
  });
});

describe("FE-OP-004 batched payables cache", () => {
  it("one call per <= 25 Purchases; fresh Purchases are not fetched again; omitted Purchases cache as empty", async () => {
    const client = new QueryClient();
    const fetchPayables = vi.fn(async (purchaseIds: string[]) => ({ items: purchaseIds.slice(0, 1).map((purchaseId) => ({ purchaseId, payables: [PAYABLE_APPROVED], truncated: false })) }));
    const all = ids(30);
    const first = await loadPayables(client, all, fetchPayables, 1_000);
    expect(fetchPayables).toHaveBeenCalledTimes(2);
    expect(fetchPayables.mock.calls[0][0]).toHaveLength(25);
    expect(first.get(all[0])?.payables).toHaveLength(1);
    expect(first.get(all[1])).toEqual({ payables: [], truncated: false });
    await loadPayables(client, all.slice(0, 3), fetchPayables, 20_000);
    expect(fetchPayables).toHaveBeenCalledTimes(2);
    await loadPayables(client, all.slice(0, 3), fetchPayables, 40_000);
    expect(fetchPayables).toHaveBeenCalledTimes(3);
    await client.invalidateQueries({ queryKey: osPayableKeys.all });
    await loadPayables(client, all.slice(0, 1), fetchPayables, 40_001);
    expect(fetchPayables).toHaveBeenCalledTimes(4);
  });

  it("keys live under the SA-suggested master root", () => {
    expect(osPayableKeys.all).toEqual(["master", "os-payable"]);
    expect(osPayableKeys.open(["a"]).slice(0, 3)).toEqual(["master", "os-payable", "payables"]);
    expect(osPayableKeys.rows(emptyListState())[2]).toBe("rows");
  });
});

describe("FE-OP-004 access, retry and errors", () => {
  it("VIEW / PRINT on outstanding-payable; links by purchase / payable VIEW", () => {
    expect(osPayableAccess(undefined)).toEqual({ view: false, print: false, excel: false, purchaseView: false, payableView: false });
    expect(osPayableAccess({ isSuperAdmin: false, permissions: ["outstanding-payable:VIEW", "purchase:VIEW"] })).toEqual({ view: true, print: false, excel: false, purchaseView: true, payableView: false });
    expect(osPayableAccess({ isSuperAdmin: false, permissions: ["outstanding-payable:PRINT", "payable:VIEW"] })).toMatchObject({ view: false, print: true, payableView: true });
    expect(osPayableAccess({ isSuperAdmin: false, permissions: ["outstanding-receivable:VIEW"] }).view).toBe(false);
    expect(osPayableAccess({ isSuperAdmin: true, permissions: [] })).toMatchObject({ view: true, print: true, purchaseView: true, payableView: true });
  });

  const busy = gatewayError({ domainCode: "OS_PAYABLE_BUSY", httpStatus: 503, code: "SERVICE_UNAVAILABLE", details: { retryAfterSeconds: 2 } });
  const timeout = gatewayError({ domainCode: "OS_PAYABLE_TIMEOUT", httpStatus: 503, code: "SERVICE_UNAVAILABLE", details: { limitSeconds: 5 } });

  it("BUSY retries after retryAfterSeconds; TIMEOUT and 4xx are not retried", () => {
    expect(retryOsPayable(0, busy)).toBe(true);
    expect(retryOsPayable(2, busy)).toBe(false);
    expect(retryOsPayable(0, timeout)).toBe(false);
    expect(retryOsPayable(0, gatewayError({ domainCode: "VALIDATION_ERROR", httpStatus: 400 }))).toBe(false);
    expect(osPayableRetryDelay(0, busy)).toBe(2_000);
    expect(osPayableRetryDelay(2, busy)).toBe(4_000);
    expect(osPayableRetryDelay(0, gatewayError({ domainCode: "OS_PAYABLE_BUSY", httpStatus: 503 }))).toBe(2_000);
    expect(osPayableRetryDelay(0, new Error("network"))).toBe(1_000);
  });

  it("maps contract error codes to texts", () => {
    expect(loadErrorMessage(busy)).toBe("The report is busy. Try again in a moment.");
    expect(loadErrorMessage(timeout)).toBe("Took too long. Narrow the search or filters.");
    expect(loadErrorMessage(gatewayError({ domainCode: "VALIDATION_ERROR", httpStatus: 400, fieldErrors: [{ path: "to", code: "before_from" }] }))).toBe("Some filters aren't valid. Check them and try again.");
    expect(loadErrorMessage(gatewayError({ domainCode: "UNAUTHENTICATED", httpStatus: 401, code: "UNAUTHORIZED" }))).toBe("Your session has ended. Sign in again.");
    expect(loadErrorMessage(gatewayError({ domainCode: "AUTHORIZATION_UNAVAILABLE", httpStatus: 503 }))).toBe("Couldn't check your access right now. Try again.");
    expect(loadErrorMessage(gatewayError({ domainCode: "LICENSE_REQUIRED", httpStatus: 403 }))).toBe("Your license doesn't allow this page right now.");
    expect(loadErrorMessage(gatewayError({ domainCode: "DEPENDENCY_UNAVAILABLE", httpStatus: 503 }))).toBe("Couldn't load O/S Payable. Try again.");
    expect(loadErrorMessage(new Error("boom"))).toBe("Couldn't load O/S Payable. Try again.");
  });
});
