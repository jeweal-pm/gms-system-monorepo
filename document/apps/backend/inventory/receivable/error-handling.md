# Service error handling: inventory / receivable (SA revision 1, 2026-12-02, pending-review)

Inventory error body (existing `platform/errors.ts`): `{error: {code, message, details?, requestId}}`; field errors in `details.fieldErrors: {path, code, params?}[]` (≤ 50). Baseline: [Payable error-handling](../../master/payable/error-handling.md).

| HTTP | Code | When | Details |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | zod (strict keys, ranges, distinct sale / method, method shape, balance `payments` `short`/`over`, cursor, date range) | `fieldErrors`; balance `params.difference` |
| 400 | `BAD_REQUEST` | malformed multipart / missing `file` | — |
| 401 / 403 | `UNAUTHENTICATED`, `PERMISSION_DENIED`, CSRF refusal | existing middleware | — |
| 404 | `RECEIVABLE_NOT_FOUND` | unknown / non-uuid id; get by an approver of a non-pending receivable | — |
| 404 | `PHOTO_NOT_FOUND` | slip not readable by the caller | — |
| 409 | `RECEIVABLE_CHANGED` | stale `expectedVersion`; approve finds reserved < line doc (also logs `receivable.counter_mismatch`) | `currentVersion` |
| 409 | `RECEIVABLE_DELETED` | write on a deleted receivable | — |
| 409 | `RECEIVABLE_STATUS_INVALID` | edit / delete / submit / review in a status that does not allow it | `status` |
| 409 | `RECEIVABLE_APPROVAL_OFF` | submit while the `receivable` approval setting is OFF | — |
| 400 | `RECEIVABLE_SLIP_INVALID` | `slipFileId` not a ready `receivable.slip`, not uploaded by the caller, or linked to another payment | `fieldErrors` `payments.N.slipFileId` |
| 409 | `RECEIVABLE_REVISE_LIMIT` | second request-revision | — |
| 409 | `RECEIVABLE_EXCEEDS_OUTSTANDING` | a line > available under lock (create, update, submit) | `fieldErrors` `lines.N.receivedAmount` with `params.outstanding` (company) |
| 409 | `SALE_IN_USE` (Sale routes) | auto-approved Sale edit / delete while referenced | `usedBy` (receivable doc no) |
| 413 | `PHOTO_TOO_LARGE` / `PAYLOAD_TOO_LARGE` | slip > 5 MiB; body cap | — |
| 415 | `PHOTO_TYPE_INVALID`, `UNSUPPORTED_MEDIA_TYPE` | not JPEG/PNG by signature; not multipart | — |
| 422 | `RECEIVABLE_REFERENCE_INVALID` | customer missing / inactive (new); Sale `not_found`, `not_approved`, `deleted`, `other_customer`, `sync_pending`, `rate_missing` | `fieldErrors` `customerId`, `lines.N.saleId` |
| 429 | `RATE_LIMITED` | slip limiter full | `Retry-After` |
| 503 | `MASTER_UNAVAILABLE` | master read failed / timed out before the tx (nothing written) | `Retry-After: 5` |
| 503 | `DB_UNAVAILABLE` | pool / timeout | `Retry-After: 5` |
| 500 | `INTERNAL_ERROR` | unexpected; CHECK violation `sale_receivable_amounts_check` (guard bug) | — |

Rules:

- All failing lines are reported together; the transaction is rolled back on any business refusal (nothing partially written).
- A P2002 / unique violation on the running number → `RECEIVABLE_CHANGED` (retry), as Sale / Payable.
- A transaction timeout (`WRITE_TX`) maps to `DB_UNAVAILABLE`; the client retries the same request with the same `expectedVersion`.
- No retry loop in the service; the master client keeps its existing single attempt + timeout.
- Logs: `receivable.created|updated|deleted|submitted|approved|rejected|revision_requested|counter_mismatch` with `requestId`, `actorId`, `id`, `docNo`, `version`, `lineCount` — never amounts, bank names, notes, customer names or file names.
