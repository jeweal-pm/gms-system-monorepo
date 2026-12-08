import type { Hono } from "hono";
import type { Db } from "../../../platform/db";
import type { MasterApi } from "../../../platform/master-api";
import { requireGrant } from "../../../platform/auth/principal";
import { parse, queryObject, type AppEnv } from "../../../platform/http";
import { OS_RECEIVABLE_CODES, ReportGuard, runReport, type ReportOptions } from "../guard";
import { readOptions, readReceivables, readRows } from "./read";
import { osReceivableHistoryQuerySchema, osReceivableOptionsQuerySchema, osReceivableRowsExportQuerySchema, osReceivableRowsQuerySchema } from "./schemas";
import { exportOf, exportPage } from "../../../platform/report-export";

/**
 * `/api/inventory/v1/os-receivable*` (os-receivable SA rev 2 api-contract.md, authorization.md, error-handling.md; ADR-0063 + Revision 2): GET only,
 * every route checks `outstanding-receivable:VIEW` on the server before any query or master call (`sale:VIEW` / `receivable:VIEW` do not
 * grant it), then the strict query (422), then the company currency (60 s copy; failure with no copy -> 503 MASTER_UNAVAILABLE, no
 * transaction opened), then ONE statement in a READ ONLY, JIT-off report transaction on the ONE guard shared with Stock Card, Stock
 * Value and Aging Stock (503 OS_RECEIVABLE_BUSY + Retry-After 2 / OS_RECEIVABLE_TIMEOUT). `Cache-Control: no-store` (platform).
 */
export type OsReceivableDeps = { db: Db; master: Pick<MasterApi, "companyCurrency">; guard?: ReportGuard; statementTimeoutMs?: number };

export function registerOsReceivableRoutes(api: Hono<AppEnv>, deps: OsReceivableDeps) {
  const guard = deps.guard ?? new ReportGuard();
  const options: ReportOptions = { codes: OS_RECEIVABLE_CODES, noJit: true, ...(deps.statementTimeoutMs ? { statementTimeoutMs: deps.statementTimeoutMs } : {}) };
  /** SA-OR-15 / ADR-0063 R2-D7 (PF-OR-07): a due-date range may cover up to 366 days of Sales and spilled at the default work_mem. */
  const rangedOptions: ReportOptions = { ...options, workMem: "16MB" };

  api.get("/os-receivable/options", async (c) => {
    requireGrant(c.get("principal"), "outstanding-receivable", "VIEW");
    const range = parse(osReceivableOptionsQuerySchema, queryObject(c)); // rev 2: optional due range, validated before master / guard
    const companyCurrency = await deps.master.companyCurrency({ requestId: c.get("requestId") });
    return c.json(await runReport(deps.db, guard, range.dueFrom ? rangedOptions : options, (tx) => readOptions(tx, companyCurrency, range)));
  });
  api.get("/os-receivable/rows", async (c) => {
    requireGrant(c.get("principal"), "outstanding-receivable", "VIEW");
    const query = parse(osReceivableRowsQuerySchema, queryObject(c));
    const companyCurrency = await deps.master.companyCurrency({ requestId: c.get("requestId") });
    return c.json(await runReport(deps.db, guard, query.dueFrom ? rangedOptions : options, (tx) => readRows(tx, query, companyCurrency)));
  });
  // export-print SA rev 1 (BE-EP-006): all rows that match (limit ≤ 5,000), the SAME statement with page 1 / size limit + 1;
  // VIEW then (PRINT or EXCEL) before parsing and before the master currency read.
  api.get("/os-receivable/rows/export", async (c) => {
    requireGrant(c.get("principal"), "outstanding-receivable", "VIEW");
    requireGrant(c.get("principal"), "outstanding-receivable", "PRINT", "EXCEL");
    const { limit, ...query } = parse(osReceivableRowsExportQuerySchema, queryObject(c));
    const companyCurrency = await deps.master.companyCurrency({ requestId: c.get("requestId") });
    const page = await runReport(deps.db, guard, query.dueFrom ? rangedOptions : options, (tx) => readRows(tx, { ...query, ...exportPage(limit) }, companyCurrency));
    return c.json(exportOf(page.items, page.total, limit));
  });
  api.get("/os-receivable/receivables", async (c) => {
    requireGrant(c.get("principal"), "outstanding-receivable", "VIEW");
    const { saleIds } = parse(osReceivableHistoryQuerySchema, queryObject(c));
    return c.json(await runReport(deps.db, guard, options, (tx) => readReceivables(tx, saleIds)));
  });
}
