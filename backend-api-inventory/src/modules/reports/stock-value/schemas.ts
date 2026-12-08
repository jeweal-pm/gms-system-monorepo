import { z } from "zod";
import { exportLimit } from "../../../platform/report-export";
import { date, dir, page, pageSize, range, text } from "../stock-card/schemas";

/**
 * Query schemas of Stock Value (stock-value api-contract.md "Types"): Stock Card's strict query (unknown keys refused, numbered
 * paging, `YYYY-MM-DD`, `from <= to`, `q` <= 100) with the value sorts added: `price`, `amount`, `profitLoss` on the list and
 * `profitLoss` on the detail.
 */
export { cardKeyParam } from "../stock-card/schemas";

const valueCardsFields = {
  q: text(100), location: text(40), from: date, to: date,
  sort: z.enum(["stoneCode", "location", "lot", "balancePcs", "balanceWeightCt", "price", "amount", "profitLoss"]).default("stoneCode"), dir,
};
export const valueCardsQuerySchema = z.object({ ...valueCardsFields, page, pageSize }).strict().superRefine(range);

const valueTransactionsFields = { q: text(100), from: date, to: date, sort: z.enum(["date", "docNo", "stockId", "account", "profitLoss"]).default("date"), dir };
export const valueTransactionsQuerySchema = z.object({ ...valueTransactionsFields, page, pageSize }).strict().superRefine(range);

/** export-print BE-EP-006: the export queries = the page queries without `page` / `pageSize`, plus `limit` 1..5,000. */
export const valueCardsExportQuerySchema = z.object({ ...valueCardsFields, limit: exportLimit }).strict().superRefine(range);
export const valueTransactionsExportQuerySchema = z.object({ ...valueTransactionsFields, limit: exportLimit }).strict().superRefine(range);
