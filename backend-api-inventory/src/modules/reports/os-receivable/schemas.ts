import { z } from "zod";
import { exportLimit } from "../../../platform/report-export";
import { code, date, page, pageSize, range, text } from "../stock-card/schemas";

/**
 * Query schemas of the O/S Receivable report (os-receivable SA rev 1 api-contract.md "Types"; ADR-0063). Stock Card's strict query
 * conventions (unknown keys refused, numbered paging 1..200 x 10 | 25 | 50, `YYYY-MM-DD`, `from <= to` -> 422 `to` / `before_from`,
 * `q` <= 100, blank = absent) plus: a doc-date span of at most 366 days (`to` / `range_too_long`), comma-separated uuid lists
 * (`customerIds` <= 50, `saleIds` 1..25; de-duplicated; `invalid` / `too_many` / `required`), the status filter and the sort keys.
 */
export const OS_RECEIVABLE_SORTS = ["dueDate", "docNo", "docDate", "customer", "amount", "received", "balance"] as const;
export type OsReceivableSort = (typeof OS_RECEIVABLE_SORTS)[number];
export const OS_RECEIVABLE_STATUSES = ["notSettled", "overdue", "open", "dueIn7Days"] as const;
export type OsReceivableStatusFilter = (typeof OS_RECEIVABLE_STATUSES)[number];
export const OS_RECEIVABLE_MAX_CUSTOMERS = 50;
export const OS_RECEIVABLE_MAX_SALE_IDS = 25;
export const OS_RECEIVABLE_MAX_RANGE_DAYS = 366;

export type OsReceivableParams = {
  q?: string; customerIds?: string[]; status: OsReceivableStatusFilter; from?: string; to?: string;
  sort: OsReceivableSort; dir: "asc" | "desc"; page: number; pageSize: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A comma-separated uuid list: trimmed items, de-duplicated (first occurrence kept, lower-cased), each a uuid, at most `max`. */
function uuidList(max: number, required: boolean) {
  return z.string().max(64 * 40).optional().transform((value, ctx): string[] | undefined => {
    const items = (value ?? "").split(",").map((item) => item.trim()).filter((item) => item.length > 0);
    if (items.length === 0) {
      if (required) ctx.addIssue({ code: "custom", message: "required", ...code("required") });
      return undefined;
    }
    if (!items.every((item) => UUID.test(item))) { ctx.addIssue({ code: "custom", message: "invalid", ...code("invalid") }); return z.NEVER; }
    const unique = [...new Set(items.map((item) => item.toLowerCase()))];
    if (unique.length > max) { ctx.addIssue({ code: "custom", message: "too_many", ...code("too_many") }); return z.NEVER; }
    return unique;
  });
}

const DAY_MS = 86_400_000;
const span = (value: { from?: string; to?: string }, ctx: z.RefinementCtx) => {
  range(value, ctx);
  if (value.from && value.to && value.from <= value.to && (Date.parse(`${value.to}T00:00:00Z`) - Date.parse(`${value.from}T00:00:00Z`)) / DAY_MS > OS_RECEIVABLE_MAX_RANGE_DAYS) {
    ctx.addIssue({ code: "custom", path: ["to"], message: "range_too_long", ...code("range_too_long") });
  }
};

const osReceivableFields = {
  q: text(100),
  customerIds: uuidList(OS_RECEIVABLE_MAX_CUSTOMERS, false),
  status: z.enum(OS_RECEIVABLE_STATUSES).default("notSettled"),
  from: date, to: date,
  sort: z.enum(OS_RECEIVABLE_SORTS).default("dueDate"),
  dir: z.enum(["asc", "desc"]).optional(),
};
export const osReceivableRowsQuerySchema = z.object({
  ...osReceivableFields,
  page, pageSize,
}).strict().superRefine(span).transform((value): OsReceivableParams => ({
  ...value, dir: value.dir ?? (value.sort === "docDate" ? "desc" : "asc"),
}));

/** export-print BE-EP-006: the export query = the rows query without `page` / `pageSize`, plus `limit` 1..5,000; same `dir` default. */
export const osReceivableRowsExportQuerySchema = z.object({ ...osReceivableFields, limit: exportLimit }).strict().superRefine(span)
  .transform((value): Omit<OsReceivableParams, "page" | "pageSize"> & { limit: number } => ({ ...value, dir: value.dir ?? (value.sort === "docDate" ? "desc" : "asc") }));

export const osReceivableHistoryQuerySchema = z.object({
  saleIds: uuidList(OS_RECEIVABLE_MAX_SALE_IDS, true),
}).strict().transform((value) => ({ saleIds: value.saleIds ?? [] }));
