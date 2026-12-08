import { z } from "zod";
import { exportLimitField } from "../common/report-export";

/**
 * osPayable.* inputs (os-payable SA rev 2 api-contract.md "Types"; ADR-0064 Revision 2). Strict objects (unknown key →
 * `unrecognized_keys`, incl. the removed revision 1 `from` / `to`), `q` trimmed ≤ 100 (blank = absent), a `YYYY-MM-DD` DUE-date
 * range `dueFrom` / `dueTo` given both or neither (`required` on the missing side), `dueFrom ≤ dueTo` (`dueTo` / `before_from`)
 * and a span ≤ 366 days (`dueTo` / `range_too_long`) (SA-OP-18), numbered paging 1..200 × 10 | 25 | 50, JSON uuid arrays de-duplicated and lower-cased
 * (`vendorIds` ≤ 50, `[]` = absent; `purchaseIds` 1..25) with array-level codes `invalid` / `too_many` / `required`.
 */
export const OS_PAYABLE_SORTS = ["dueDate", "docNo", "docDate", "vendor", "amount", "paid", "balance"] as const;
export type OsPayableSort = (typeof OS_PAYABLE_SORTS)[number];
/** Status filter (SA-OP-21): `all` (default; = `notSettled` without a range) … `settled` (rows only exist with a range). */
export const OS_PAYABLE_STATUSES = ["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"] as const;
export type OsPayableStatusFilter = (typeof OS_PAYABLE_STATUSES)[number];
export const OS_PAYABLE_MAX_VENDORS = 50;
export const OS_PAYABLE_MAX_PURCHASE_IDS = 25;
export const OS_PAYABLE_MAX_RANGE_DAYS = 366;
export const OS_PAYABLE_MAX_PAGE = 200;
export const OS_PAYABLE_PAGE_SIZES = [10, 25, 50] as const;

export type OsPayableParams = {
  q?: string; vendorIds?: string[]; status: OsPayableStatusFilter; dueFrom?: string; dueTo?: string;
  sort: OsPayableSort; dir: "asc" | "desc"; page: number;
  /** Public reads: 10 | 25 | 50 (schema); the export read uses limit + 1 internally (export-print BE-EP-004). */
  pageSize: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const issue = (code: string, path: PropertyKey[] = []) => ({ code: "custom" as const, message: code, path, params: { code } });
const blankToUndefined = (value: string | undefined) => (value ? value : undefined);

/**
 * A JSON uuid array with array-level error codes: `invalid` (not an array, or an item is not a uuid), `too_many` (more than
 * `max` distinct ids), `required` (absent or empty when `required`). Items are de-duplicated (first kept) and lower-cased.
 */
function uuidArray(max: number, required: boolean) {
  return z.custom<string[]>((value) => value === undefined || (Array.isArray(value) && value.every((item) => typeof item === "string" && UUID.test(item))), issue("invalid"))
    .transform((value: string[] | undefined, ctx): string[] | undefined => {
      const unique = [...new Set((value ?? []).map((item) => item.toLowerCase()))];
      if (unique.length === 0) {
        if (required) ctx.addIssue(issue("required"));
        return undefined;
      }
      if (unique.length > max) { ctx.addIssue(issue("too_many")); return z.NEVER; }
      return unique;
    });
}

const date = z.string().trim().optional().transform(blankToUndefined).pipe(z.iso.date().optional());
const DAY_MS = 86_400_000;

/** Due range rules (SA-OP-18): both or neither; `dueFrom ≤ dueTo`; span ≤ 366 days. */
function dueRange(value: { dueFrom?: string; dueTo?: string } | undefined, ctx: z.RefinementCtx) {
  if (!value) return;
  const { dueFrom, dueTo } = value;
  if (dueFrom && !dueTo) { ctx.addIssue(issue("required", ["dueTo"])); return; }
  if (dueTo && !dueFrom) { ctx.addIssue(issue("required", ["dueFrom"])); return; }
  if (!dueFrom || !dueTo) return;
  const days = (Date.parse(`${dueTo}T00:00:00Z`) - Date.parse(`${dueFrom}T00:00:00Z`)) / DAY_MS;
  if (days < 0) ctx.addIssue(issue("before_from", ["dueTo"]));
  else if (days > OS_PAYABLE_MAX_RANGE_DAYS) ctx.addIssue(issue("range_too_long", ["dueTo"]));
}

/** The validated range: both dates, or none (never one side). */
export type OsPayableDueRange = { dueFrom?: string; dueTo?: string };
const range = (dueFrom: string | undefined, dueTo: string | undefined): OsPayableDueRange =>
  (dueFrom && dueTo ? { dueFrom, dueTo } : {});

const osPayableFilterFields = {
  q: z.string().trim().max(100).optional().transform(blankToUndefined),
  vendorIds: uuidArray(OS_PAYABLE_MAX_VENDORS, false).optional(),
  status: z.enum(OS_PAYABLE_STATUSES).default("all"),
  dueFrom: date,
  dueTo: date,
  sort: z.enum(OS_PAYABLE_SORTS).default("dueDate"),
  dir: z.enum(["asc", "desc"]).optional(),
};

export const osPayableRowsSchema = z.object({
  ...osPayableFilterFields,
  page: z.number().int().min(1).max(OS_PAYABLE_MAX_PAGE).default(1),
  pageSize: z.union([z.literal(10), z.literal(25), z.literal(50)]).default(25),
}).strict().superRefine(dueRange).transform((value): OsPayableParams => {
  const { q, vendorIds, dueFrom, dueTo, dir, ...rest } = value;
  return {
    ...rest,
    ...(q ? { q } : {}),
    ...(vendorIds ? { vendorIds } : {}),
    ...range(dueFrom, dueTo),
    dir: dir ?? (value.sort === "docDate" ? "desc" : "asc"),
  };
});
export type OsPayableRowsInput = z.input<typeof osPayableRowsSchema>;

export const osPayablePayablesSchema = z.object({
  purchaseIds: uuidArray(OS_PAYABLE_MAX_PURCHASE_IDS, true),
}).strict().transform((value) => ({ purchaseIds: value.purchaseIds ?? [] }));
export type OsPayablePayablesInput = z.output<typeof osPayablePayablesSchema>;

/**
 * `osPayable.options` input (SA-OP-18 / SA-OP-23): optional `{ dueFrom?, dueTo? }`, strict, same range rules as `rows`; absent /
 * `{}` = no range (revision 1 behaviour).
 */
export const osPayableOptionsSchema = z.object({ dueFrom: date, dueTo: date }).strict().optional().superRefine(dueRange)
  .transform((value): OsPayableDueRange => range(value?.dueFrom, value?.dueTo));
export type OsPayableOptionsInput = z.input<typeof osPayableOptionsSchema>;

/**
 * export-print SA rev 1 api-contract §4 (BE-EP-004): `osPayable.rowsExport` input = the rows input without `page` / `pageSize`,
 * plus `limit` 1..5,000 (default 5,000); same normalization (blank `q` absent, ids de-duplicated, due range both-or-none,
 * `dir` default by sort).
 */
export const osPayableRowsExportSchema = z.object({
  ...osPayableFilterFields,
  limit: exportLimitField,
}).strict().superRefine(dueRange).transform((value): Omit<OsPayableParams, "page" | "pageSize"> & { limit: number } => {
  const { q, vendorIds, dueFrom, dueTo, dir, ...rest } = value;
  return {
    ...rest,
    ...(q ? { q } : {}),
    ...(vendorIds ? { vendorIds } : {}),
    ...range(dueFrom, dueTo),
    dir: dir ?? (value.sort === "docDate" ? "desc" : "asc"),
  };
});
export type OsPayableRowsExportInput = z.output<typeof osPayableRowsExportSchema>;
