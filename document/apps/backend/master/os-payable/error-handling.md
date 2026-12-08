# Error handling: master / os-payable

- SA revision 1 (approved 2026-12-03). Master tRPC envelope (`errorFormatter`: `data.domainCode`, `data.fieldErrors`, `data.details`), unchanged; domain errors raised with `partnerException` and mapped by `domainCall`.

| HTTP / tRPC code | `domainCode` | When | Details | Client behaviour (UI error-handling) |
|---|---|---|---|---|
| 401 UNAUTHORIZED | `UNAUTHENTICATED` | no / expired access cookie | — | platform refresh / login (`renewAccess`) |
| 403 FORBIDDEN | `PERMISSION_DENIED` | no `outstanding-payable:VIEW` | — | no-access card |
| 403 FORBIDDEN | `LICENSE_REQUIRED` | license not eligible | — | platform license handling |
| 400 BAD_REQUEST | `VALIDATION_ERROR` | strict input failures (see api-contract) | `fieldErrors[{path, code}]`, e.g. *(rev 2)* `dueTo` / `before_from`, `range_too_long`, `dueFrom` or `dueTo` / `required` (one side only), `from` / `to` → `unrecognized_keys`; `purchaseIds` / `too_many` | keep filters, field error / reset invalid URL state |
| 503 SERVICE_UNAVAILABLE | `OS_PAYABLE_BUSY` | master report guard full for 250 ms | `retryAfterSeconds: 2` | error banner with Retry (after ≥ 2 s) |
| 503 SERVICE_UNAVAILABLE | `OS_PAYABLE_TIMEOUT` | SQLSTATE 57014 (5 s statement timeout) | `limitSeconds: 5` | banner "took too long; narrow the filters" with Retry |
| 503 SERVICE_UNAVAILABLE | `AUTHORIZATION_UNAVAILABLE` | live authorization / license check unavailable | — | banner with Retry |
| 503 SERVICE_UNAVAILABLE | `DEPENDENCY_UNAVAILABLE` | anything else (logged with request id; raw DB text never returned — INV-20261113-001 Part A) | — | generic error |

- No `MASTER_UNAVAILABLE` (company currency is read in the same statement) and no 404: non-listed `purchaseIds` are omitted (an expansion whose Purchase vanished shows the UI's empty state).
- No retries inside the service; no partial results. Read-only: no rollback / compensation concerns.
- Logs: procedure, request id, duration, row count, guard `inFlight`, timeout / busy events; no vendor names or amounts.

- Revision 2 (approved 2026-12-07, SA-OP-18…25): no new `domainCode`. A ranged query over 5 s maps to the existing `OS_PAYABLE_TIMEOUT`; `osPayable.options` gains the same `VALIDATION_ERROR` date issues as `rows`.
