/**
 * export-print caps (ui-spec S-10, ADR-0066 point 7, SA-EP-11). The UI checks the known total before any read;
 * the server enforces its own bound on the new reads.
 */
export const PDF_ROWS_MAX = 1_000;
export const PDF_PHOTOS_MAX = 300;
export const EXCEL_ROWS_MAX = 5_000;
export const DAYBOOK_DOCS_MAX = 100;
export const DAYBOOK_LINES_MAX = 2_000;
/** SA-EP-10 / Q-EPS-11: setup list Excel reuses the keyset list reads, 50 a call, at most 1,000 records. */
export const SETUP_LIST_MAX = 1_000;
export const SETUP_LIST_PAGE = 50;
/** Photos are fetched four at a time (ui-spec "Photos"). */
export const IMAGE_CONCURRENCY = 4;
export const PHOTO_PX = 96;
export const LOGO_PX = 160;
/** Page count run after settings stop changing (S-04). */
export const COUNT_DEBOUNCE_MS = 400;
/** Object URLs of a printed PDF are revoked after this (S-05). */
export const URL_REVOKE_MS = 60_000;

export const overCapText = (count: number, cap: number) =>
  `Too many rows (${count.toLocaleString("en-US")}). Narrow the filters to ${cap.toLocaleString("en-US")} or fewer.`;
