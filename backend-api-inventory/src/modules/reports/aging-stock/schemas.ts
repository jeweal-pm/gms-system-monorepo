import { z } from "zod";
import { AGING_SORTS, type AgingParams, type AgingSort } from "../../stock/aging";
import { date, page, pageSize, range, text } from "../stock-card/schemas";

/**
 * Query schema of Aging Stock (aging-stock api-contract.md "Types"): Stock Card's strict query (unknown keys refused, numbered paging
 * 1..200 x 10 | 25 | 50, `YYYY-MM-DD`, `from <= to` -> 422 `to` / `before_from`, `q` <= 100, `location` <= 40) with the aging sorts.
 * `dir` defaults to `desc` for the default `aging` sort, else `asc`.
 */
export const agingRowsQuerySchema = z.object({
  q: text(100), location: text(40), from: date, to: date,
  sort: z.enum(AGING_SORTS as [AgingSort, ...AgingSort[]]).default("aging"),
  dir: z.enum(["asc", "desc"]).optional(),
  page, pageSize,
}).strict().superRefine(range).transform((value): AgingParams => ({ ...value, dir: value.dir ?? (value.sort === "aging" ? "desc" : "asc") }));
