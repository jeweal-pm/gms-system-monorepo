import type { Hono } from "hono";
import type { Db } from "../../../platform/db";
import { requireGrant } from "../../../platform/auth/principal";
import { parse, queryObject, type AppEnv } from "../../../platform/http";
import { readAgingRows } from "../../stock/aging";
import { readOptions } from "../../stock/card";
import { AGING_STOCK_CODES, ReportGuard, runReport, type ReportOptions } from "../guard";
import { agingRowsQuerySchema } from "./schemas";

/**
 * `/api/inventory/v1/aging-stock*` (aging-stock SA rev 1 api-contract.md, authorization.md, ADR-0061 D7/D8/D9): GET only, every
 * route checks `aging-stock:VIEW` on the server before any query (`stock-card:VIEW` / `stock-value:VIEW` do not grant it),
 * `Cache-Control: no-store` (platform middleware). The guard is the ONE instance shared with Stock Card and Stock Value
 * (composition root): the three reports together keep at most two queries in flight.
 */
export type AgingStockDeps = { db: Db; guard?: ReportGuard; statementTimeoutMs?: number };

export function registerAgingStockRoutes(api: Hono<AppEnv>, deps: AgingStockDeps) {
  const guard = deps.guard ?? new ReportGuard();
  const options: ReportOptions = { codes: AGING_STOCK_CODES, noJit: true, ...(deps.statementTimeoutMs ? { statementTimeoutMs: deps.statementTimeoutMs } : {}) };

  api.get("/aging-stock/options", async (c) => {
    requireGrant(c.get("principal"), "aging-stock", "VIEW");
    return c.json(await runReport(deps.db, guard, options, (tx) => readOptions(tx)));
  });
  api.get("/aging-stock/rows", async (c) => {
    requireGrant(c.get("principal"), "aging-stock", "VIEW");
    const query = parse(agingRowsQuerySchema, queryObject(c));
    return c.json(await runReport(deps.db, guard, options, (tx) => readAgingRows(tx, query)));
  });
}
