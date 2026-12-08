import { HttpStatus } from "@nestjs/common";
import { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";
import { partnerException } from "./errors";
import { isStatementTimeout, type Tx } from "./persistence";

/**
 * Master report limits (os-payable SA rev 1 / ADR-0064 SA-OP-15; port of inventory `src/modules/reports/guard.ts`): at most 2
 * report queries in flight per process (the Prisma pool of 5 keeps three connections for document writes and other reads); a
 * third waits up to 250 ms, then `503 <report>_BUSY` with `details.retryAfterSeconds` 2 (tRPC has no per-procedure response
 * header). Every report statement runs inside a READ ONLY, READ COMMITTED transaction under a 5 s `statement_timeout`
 * (SQLSTATE 57014 → `503 <report>_TIMEOUT` with `details.limitSeconds`), JIT optionally off. The limits are shared; the error
 * codes belong to the caller. In revision 1 only O/S Payable uses it (existing master reports are unchanged).
 */
export const REPORT_MAX_IN_FLIGHT = 2;
export const REPORT_WAIT_MS = 250;
export const REPORT_STATEMENT_TIMEOUT_MS = 5_000;
export const REPORT_RETRY_AFTER_SECONDS = 2;

export type ReportCodes = { busy: string; timeout: string };
export const OS_PAYABLE_CODES: ReportCodes = { busy: "OS_PAYABLE_BUSY", timeout: "OS_PAYABLE_TIMEOUT" };

type Waiter = { grant: () => void; timer: NodeJS.Timeout };

export class ReportGuard {
  private active = 0;
  private readonly waiters: Waiter[] = [];

  constructor(private readonly max: number = REPORT_MAX_IN_FLIGHT, private readonly waitMs: number = REPORT_WAIT_MS) {}

  get inFlight(): number { return this.active; }

  /** Runs `work` in a slot; refused with `busyCode` when no slot frees within the wait. */
  async run<T>(work: () => Promise<T>, busyCode: string): Promise<T> {
    await this.acquire(busyCode);
    try { return await work(); } finally { this.release(); }
  }

  private acquire(busyCode: string): Promise<void> {
    if (this.active < this.max) { this.active += 1; return Promise.resolve(); }
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        grant: resolve,
        timer: setTimeout(() => {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          reject(partnerException(busyCode, HttpStatus.SERVICE_UNAVAILABLE, null, { retryAfterSeconds: REPORT_RETRY_AFTER_SECONDS }));
        }, this.waitMs),
      };
      this.waiters.push(waiter);
    });
  }

  /** The slot is handed to the next waiter directly, so `active` never exceeds `max`. */
  private release(): void {
    const next = this.waiters.shift();
    if (next) { clearTimeout(next.timer); next.grant(); } else this.active -= 1;
  }
}

/** The one process-wide master report guard (architecture.md "Components"). */
export const masterReportGuard = new ReportGuard();

/**
 * `workMemMb`: transaction-local `work_mem` set in the same `set_config` round trip (SA-OP-15: applied only because PF-OP-07
 * showed a spill on a 366-day due range; the database-wide default is unchanged).
 */
export type ReportOptions = { codes: ReportCodes; noJit?: boolean; statementTimeoutMs?: number; workMemMb?: number };

/** The transaction runner `runReport` needs (the Prisma client by default; tests inject a fake). */
export type ReportDb = { $transaction: typeof prisma.$transaction };

/**
 * Runs `work` in a bounded read-only transaction under the guard. The `set_config` round trip is the first statement; a
 * statement timeout (57014) becomes the caller's timeout code. Other errors pass through unchanged (the router maps them).
 */
export async function runReport<T>(guard: ReportGuard, options: ReportOptions, work: (tx: Tx) => Promise<T>, db: ReportDb = prisma): Promise<T> {
  const timeoutMs = options.statementTimeoutMs ?? REPORT_STATEMENT_TIMEOUT_MS;
  const workMem = options.workMemMb ? Prisma.sql`, set_config('work_mem', ${`${Math.trunc(options.workMemMb)}MB`}, true)` : Prisma.empty;
  return guard.run(async () => {
    try {
      return await db.$transaction(async (tx) => {
        if (options.noJit) await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true), set_config('transaction_read_only', 'on', true), set_config('jit', 'off', true)${workMem}`;
        else await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true), set_config('transaction_read_only', 'on', true)${workMem}`;
        return work(tx);
      }, { timeout: timeoutMs + 3_000, maxWait: 2_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (isStatementTimeout(error)) {
        throw partnerException(options.codes.timeout, HttpStatus.SERVICE_UNAVAILABLE, null, { limitSeconds: timeoutMs / 1000 });
      }
      throw error;
    }
  }, options.codes.busy);
}
