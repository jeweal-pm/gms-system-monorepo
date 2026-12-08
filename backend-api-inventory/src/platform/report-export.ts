import { z } from "zod";

/**
 * export-print SA rev 1 api-contract §4 / ADR-0066 (BE-EP-006): the report export reads. Query = the page read's query without
 * `page` / `pageSize`, plus `limit` 1..5,000 (default 5,000). The existing report statement runs ONCE with page 1 and an internal
 * page size `limit + 1` (the public page sizes stay 10 | 25 | 50), so the rows equal the on-screen report rows.
 */
export const EXPORT_ROWS_MAX = 5000;
const code = (value: string) => ({ params: { code: value } });

/** `limit` as a query string: digits only, 1..5,000, default 5,000. */
export const exportLimit = z.string().regex(/^\d{1,5}$/).transform(Number)
  .pipe(z.number().int().min(1).refine((value) => value <= EXPORT_ROWS_MAX, code("too_large")))
  .default(EXPORT_ROWS_MAX);

export type ExportResult<R> = { rows: R[]; total: number; truncated: boolean };

/** `{ rows ≤ limit, total, truncated }` from a page read with page size `limit + 1`. Pure. */
export function exportOf<R>(items: readonly R[], total: number, limit: number): ExportResult<R> {
  const rows = items.slice(0, limit);
  return { rows, total, truncated: total > rows.length };
}

/** The internal page of an export: page 1, `limit + 1` rows. */
export const exportPage = (limit: number) => ({ page: 1, pageSize: limit + 1 });
