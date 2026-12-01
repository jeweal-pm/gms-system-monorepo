# Service error handling: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Envelope: GMS `{ "error": { "code", "message", "requestId", "details?" } }`; English message, never SQL, prices, vendor names or search text. Cases follow Stock Value ([error-handling](../stock-value/error-handling.md)) with the codes renamed; there is no detail route, so no `NOT_FOUND` / `TOO_LARGE`.

| Scenario | Code / status | Details | User-visible outcome (ui-spec States) | Retry | Logging |
|---|---|---|---|---|---|
| No / bad access cookie, session expired | `UNAUTHENTICATED` 401 | — | app-shell sign-in | after sign-in | warn, no token |
| License denied | `LICENSE_DENIED` 403 | — | existing | n/a | info |
| No `aging-stock:VIEW` | `PERMISSION_DENIED` 403 | `{required:"aging-stock:VIEW"}` | "You don't have access to Aging Stock" | none | info, user id, route |
| Authorization or license service unavailable | `AUTH_UNAVAILABLE` 503 | — | "Couldn't load Aging Stock." + Retry | safe GET | error |
| Invalid query (`sort`, `dir`, `pageSize`, `page` > 200, bad date, `from > to`, `q` > 100, `location` > 40, unknown key) | `VALIDATION_ERROR` 422 | `[{path, code}]`, e.g. `to` / `before_from` | inline range problem or banner | fix input | debug count |
| Shared report guard full (2 in flight across Stock Card / Stock Value / Aging Stock; 250 ms wait) | `AGING_STOCK_BUSY` 503, `Retry-After: 2` | `{retryAfterSeconds:2}` | Stock Card busy text, one automatic retry | safe | info |
| Statement timeout 5 s | `AGING_STOCK_TIMEOUT` 503 | `{limitSeconds:5}` | "Took too long. Narrow the search or date range" | user narrows | warn: sort, filters present (booleans), duration |
| Database unavailable / pool exhausted | `SERVICE_UNAVAILABLE` 503 | — | banner + Retry | safe | error |
| Unexpected exception | `INTERNAL_ERROR` 500 | `requestId` | banner + request id | safe | error with stack (logs only) |
| No price for a Stock ID | **not an error**: `price`, `amount` null, `priceSource = NONE` | — | "—" with accessible name "No price" | n/a | none |
| Last sale line unusable (unit conversion over zero quantity) | not an error → `NONE` | — | "—" | n/a | none |
| Aging start in the future (future-dated Load or transfer) | not an error: `agingDays = 0` | — | 0 | n/a | none |
| Page beyond the last page | not an error: `items: []`, true `total` | — | UI clamps to the last page | n/a | none |
| Stock changes between page requests | not an error: each page is one consistent statement | — | refresh shows the new state | n/a | none |

Write side: a stock writer that omits the aging columns or produces a start before `ref_doc_date` fails the apply transaction with a constraint error → `500 INTERNAL_ERROR`, nothing is written; this is a programming error caught by IT-AG-W1…W4, not a user path.

The report writes nothing, so there is no rollback or saga. No master call.
