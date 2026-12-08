# Error handling: export-print (SA revision 1, pending-review)

| Case | Server response | Frontend handling (ui-spec error-handling) |
|---|---|---|
| Missing VIEW / PRINT / EXCEL | master `FORBIDDEN` `PERMISSION_DENIED`; inventory 403 `PERMISSION_DENIED` — before validation and any query | Button should already be hidden/disabled; show the standard permission message |
| Invalid input (ids not UUID, duplicates, 0 or > 100 ids, limit out of 1..5000, unknown target / `for`) | master `BAD_REQUEST` with `data.fieldErrors`; inventory the module's existing validation envelope | Programming error; generic "Couldn't prepare the print" + Try again |
| > 2,000 lines in `printDetail` | 422 `PRINT_TOO_LARGE`, `details.limit = 2000`, no partial data | "Too many lines ({limit}). Select fewer documents." |
| > 5,000 memo items in an export | 422 `EXPORT_TOO_LARGE`, `details.limit = 5000` | "Too many rows. Narrow the filters." |
| Some ids deleted / unknown | 200 with `missingIds` | Partial state: "{k} document(s) could not be printed" |
| Company Profile never saved | `company: null` | Header without company block |
| No logo | logo GET 404 `COMPANY_LOGO_NOT_FOUND` | No logo box |
| Report filter errors (e.g. range > 366 days) | existing report errors, unchanged | Same as the page |
| DB timeout / unexpected | existing `INTERNAL_SERVER_ERROR` mapping; request log has operation + duration, no row data | Error with Try again; settings kept |
| Client abort (modal Cancel) | request cancelled by AbortController; server finishes its one statement | Result discarded |

Retries: reads are idempotent; the UI retries only on the user's Try again (no automatic retry loop).
Timeouts: existing per-request limits; no long-running request is introduced (one statement per call).
