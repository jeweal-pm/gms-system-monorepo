# Error handling: Daybook filters (SA revision 1)

No new error code. Existing envelopes: master tRPC `data.domainCode` + `data.fieldErrors[{path, code}]` (through `withFieldErrors` / `validationException`); inventory `{ code, fieldErrors }` from `validationError` / `AppError`.

| Case | Master (tRPC) | Inventory (HTTP) | Frontend handling |
|---|---|---|---|
| No session | `UNAUTHORIZED` | 401 | existing redirect |
| No VIEW grant | `PERMISSION_DENIED` (403) | 403 `PERMISSION_DENIED` | existing no-access state |
| `to` before `from` | `VALIDATION_ERROR` `{path:"to", code:"before_from"}` | 400 same | should not happen (presets); show generic load error |
| Range > 366 days | `{path:"to", code:"range_too_long"}` | same | same |
| Unknown / duplicate status, > 5 values | `{path:"statuses", code:"invalid"}` / `too_big` | same (comma list parsed by the helper) | n/a |
| `status` and `statuses` together | `{path:"statuses", code:"conflict"}` | same | n/a |
| Unknown `sort` | `{path:"sort", code:"invalid"}` | same | n/a |
| Bad / foreign-direction cursor | `{path:"cursor", code:"invalid"}` | same | refetch from page 1 (query key change already resets) |
| Unknown param (strict schema) | `VALIDATION_ERROR` (unchanged) | 400 | n/a |
| Database error | existing per-document mapper (`errors.map(error, "list")`, `mapQuotationError`, `payableErrors.map`); counts reuse the same mapper with op `"daybookCounts"` | existing `AppError` 500 / 503 mapping | existing transient retry |

Counts and list fail independently: a failed counts read shows the chips without numbers (ui-spec state) and does not block the list.
