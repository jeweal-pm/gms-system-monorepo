import { HttpStatus } from "@nestjs/common";
import { z } from "zod";
import { partnerException } from "./errors";

/**
 * export-print SA rev 1 api-contract §4 / ADR-0066 (BE-EP-004): the report export reads. Input = the page read's input without
 * `page` / `pageSize`, plus `limit` 1..5,000 (default 5,000). The existing report query runs ONCE with page 1 and an internal page
 * size `limit + 1` (the public page-size unions stay 10 | 25 | 50), so the rows equal the on-screen report rows.
 */
export const EXPORT_ROWS_MAX = 5000;
export const exportLimitField = z.number().int().min(1).max(EXPORT_ROWS_MAX).default(EXPORT_ROWS_MAX);

export type ExportResult<R> = { rows: R[]; total: number; truncated: boolean };

/** `{ rows ≤ limit, total, truncated }` from a page read with page size `limit + 1`. Pure. */
export function exportOf<R>(items: readonly R[], total: number, limit: number): ExportResult<R> {
  const rows = items.slice(0, limit);
  return { rows, total, truncated: total > rows.length };
}

/** The internal page of an export: page 1, `limit + 1` rows (never exposed as a public page size). */
export const exportPage = (limit: number) => ({ page: 1, pageSize: limit + 1 });

export const exportTooLarge = () => partnerException("EXPORT_TOO_LARGE", HttpStatus.UNPROCESSABLE_ENTITY, null, { limit: EXPORT_ROWS_MAX });
