import type { Context, Hono } from "hono";
import { AppError } from "../../../platform/errors";
import type { Db } from "../../../platform/db";
import { requireGrant } from "../../../platform/auth/principal";
import { parse, queryObject, type AppEnv } from "../../../platform/http";
import { readOptions } from "../../stock/card";
import { readValueCards, readValueHeader, readValueTransactions, type FxRates } from "../../stock/value";
import type { MasterApi } from "../../../platform/master-api";
import type { Logger } from "../../../platform/logger";
import { STOCK_VALUE_CODES, ReportGuard, runReport, type ReportOptions } from "../guard";
import { cardKeyParam, valueCardsExportQuerySchema, valueCardsQuerySchema, valueTransactionsExportQuerySchema, valueTransactionsQuerySchema } from "./schemas";
import { exportOf, exportPage } from "../../../platform/report-export";

/**
 * `/api/inventory/v1/stock-value*` (stock-value SA rev 1 api-contract.md, authorization.md): GET only, every route checks
 * `stock-value:VIEW` on the server before any query (`stock-card:VIEW` does not grant it), `Cache-Control: no-store` (platform
 * middleware). A malformed card key and an unknown one return the same 404 (no oracle). The guard is the ONE instance shared with
 * Stock Card (composition root), so both reports together keep at most two queries in flight.
 */
export type StockValueDeps = { db: Db; master: Pick<MasterApi, "currencyRates">; logger?: Pick<Logger, "warn">; guard?: ReportGuard; statementTimeoutMs?: number };

export function registerStockValueRoutes(api: Hono<AppEnv>, deps: StockValueDeps) {
  const guard = deps.guard ?? new ReportGuard();
  const options = (extra: ReportOptions = {}): ReportOptions => ({ ...extra, codes: STOCK_VALUE_CODES, ...(deps.statementTimeoutMs ? { statementTimeoutMs: deps.statementTimeoutMs } : {}) });
  const cardKey = (value: string) => {
    if (!cardKeyParam(value)) throw new AppError(404, "STOCK_VALUE_NOT_FOUND");
    return value;
  };

  // SA rev 2 (BE-SV-203): the Selling Rates are read from master BEFORE the report transaction opens (503 MASTER_UNAVAILABLE when
  // master is down and no 60 s copy exists), so no connection or guard slot waits on master. A currency without a rate logs once.
  const rates = async (c: Context<AppEnv>) => {
    const { companyCurrency, rates } = await deps.master.currencyRates({ requestId: c.get("requestId") });
    const missing = (codes: string[]) => deps.logger?.warn({ requestId: c.get("requestId"), currencies: codes }, "stock_value.rate_missing");
    return { fx: { company: companyCurrency, rates } satisfies FxRates, missing };
  };

  api.get("/stock-value/options", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    return c.json(await runReport(deps.db, guard, options(), (tx) => readOptions(tx)));
  });
  api.get("/stock-value/cards", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    const query = parse(valueCardsQuerySchema, queryObject(c));
    const { fx, missing } = await rates(c);
    return c.json(await runReport(deps.db, guard, options(), (tx) => readValueCards(tx, query, fx, missing)));
  });
  // export-print SA rev 1 (BE-EP-006): all cards that match (limit ≤ 5,000), the SAME statement with page 1 / size limit + 1;
  // VIEW then (PRINT or EXCEL) before parsing. Registered before /stock-value/cards/:cardKey.
  api.get("/stock-value/cards/export", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    requireGrant(c.get("principal"), "stock-value", "PRINT", "EXCEL");
    const { limit, ...query } = parse(valueCardsExportQuerySchema, queryObject(c));
    const { fx, missing } = await rates(c);
    const page = await runReport(deps.db, guard, options(), (tx) => readValueCards(tx, { ...query, ...exportPage(limit) }, fx, missing));
    return c.json(exportOf(page.items, page.total, limit));
  });
  api.get("/stock-value/cards/:cardKey/transactions/export", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    requireGrant(c.get("principal"), "stock-value", "PRINT", "EXCEL");
    const key = cardKey(c.req.param("cardKey"));
    const { limit, ...query } = parse(valueTransactionsExportQuerySchema, queryObject(c));
    const { fx, missing } = await rates(c);
    const page = await runReport(deps.db, guard, options({ isolation: "RepeatableRead" }), (tx) => readValueTransactions(tx, key, { ...query, ...exportPage(limit) }, fx, missing));
    return c.json(exportOf(page.items, page.total, limit));
  });
  api.get("/stock-value/cards/:cardKey", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    const key = cardKey(c.req.param("cardKey"));
    const { fx, missing } = await rates(c);
    return c.json(await runReport(deps.db, guard, options(), (tx) => readValueHeader(tx, key, fx, missing)));
  });
  api.get("/stock-value/cards/:cardKey/transactions", async (c) => {
    requireGrant(c.get("principal"), "stock-value", "VIEW");
    const key = cardKey(c.req.param("cardKey"));
    const query = parse(valueTransactionsQuerySchema, queryObject(c));
    const { fx, missing } = await rates(c);
    return c.json(await runReport(deps.db, guard, options({ isolation: "RepeatableRead" }), (tx) => readValueTransactions(tx, key, query, fx, missing)));
  });
}
