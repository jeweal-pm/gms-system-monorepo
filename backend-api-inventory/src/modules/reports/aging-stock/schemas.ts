import { z } from "zod";
import { exportLimit } from "../../../platform/report-export";
import { AGING_SORTS, type AgingParams, type AgingSort } from "../../stock/aging";
import { date, page, pageSize, range, text } from "../stock-card/schemas";

/**
 * Query schema of Aging Stock (aging-stock api-contract.md "Types"): Stock Card's strict query (unknown keys refused, numbered paging
 * 1..200 x 10 | 25 | 50, `YYYY-MM-DD`, `from <= to` -> 422 `to` / `before_from`, `q` <= 100, `location` <= 40) with the aging sorts.
 * `dir` defaults to `desc` for the default `aging` sort, else `asc`.
 */
const agingFields = {
  q: text(100), location: text(40), from: date, to: date,
  sort: z.enum(AGING_SORTS as [AgingSort, ...AgingSort[]]).default("aging"),
  dir: z.enum(["asc", "desc"]).optional(),
};
export const agingRowsQuerySchema = z.object({
  ...agingFields,
  page, pageSize,
}).strict().superRefine(range).transform((value): AgingParams => ({ ...value, dir: value.dir ?? (value.sort === "aging" ? "desc" : "asc") }));

/** export-print BE-EP-006: the export query = the rows query without `page` / `pageSize`, plus `limit` 1..5,000; same `dir` default. */
export const agingRowsExportQuerySchema = z.object({ ...agingFields, limit: exportLimit }).strict().superRefine(range)
  .transform((value): Omit<AgingParams, "page" | "pageSize"> & { limit: number } => ({ ...value, dir: value.dir ?? (value.sort === "aging" ? "desc" : "asc") }));
