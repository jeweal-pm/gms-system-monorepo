# Error handling: inventory / os-receivable

- SA revision 1 (approved 2026-12-03). GMS error envelope (inventory platform `AppError`), unchanged.

| Status | Code | When | Params / headers | Client behaviour (UI error-handling) |
|---|---|---|---|---|
| 401 | `UNAUTHENTICATED` | no / expired access cookie | — | platform refresh / login |
| 403 | `PERMISSION_DENIED` | no `outstanding-receivable:VIEW` | — | no-access card |
| 422 | `VALIDATION_ERROR` | strict query failures (see api-contract) | `issues[{path, code}]`, e.g. *(rev 2)* `dueTo` / `before_from`, `range_too_long`, `dueFrom` or `dueTo` / `required` (one side only), `from` / `to` → `unrecognized_keys`; `saleIds` / `too_many` | keep filters, show field error / reset invalid URL state |
| 503 | `OS_RECEIVABLE_BUSY` | shared report guard full for 250 ms | `retryAfterSeconds: 2`, `Retry-After: 2` | error banner with Retry |
| 503 | `OS_RECEIVABLE_TIMEOUT` | SQLSTATE 57014 (5 s statement timeout) | `limitSeconds: 5` | banner "took too long; narrow the filters" with Retry |
| 503 | `MASTER_UNAVAILABLE` | company currency read failed with no cached copy (`rows`, `options`) | — | banner with Retry |
| 500 | `INTERNAL_ERROR` | anything else (logged with request id; raw DB text never returned — INV-20261113-001 Part A) | — | generic error |

- No 404: non-listed `saleIds` are omitted from `receivables` (an expansion whose Sale vanished shows the UI's empty state).
- No retries inside the service; no partial results. Read-only: no rollback / compensation concerns.
- Logs: route, request id, duration, row count, guard `inFlight`; no customer names or amounts.

- Revision 2 (approved 2026-12-07, SA-OR-18…25): no new status or domain code. A ranged query that exceeds 5 s maps to the existing `OS_RECEIVABLE_TIMEOUT`; `options` gains the same 422 date issues as `rows`.
