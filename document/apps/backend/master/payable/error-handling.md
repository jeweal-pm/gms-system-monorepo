# Service error handling: master / payable (SA revision 2, 2026-12-01, APPROVED)

| Condition | Source | tRPC / HTTP | `domainCode` (fieldErrors) | Frontend behaviour (FE-PA items) |
|---|---|---|---|---|
| No session | auth context | UNAUTHORIZED 401 | `UNAUTHENTICATED` | Shared sign-in handling |
| Authorization view / license check unavailable | auth context | SERVICE_UNAVAILABLE 503 | `AUTHORIZATION_UNAVAILABLE` | Shared transient message; edits kept |
| License not eligible | auth context | FORBIDDEN 403 | `LICENSE_REQUIRED` | Shared licence handling |
| Missing grant | `requireMasterGrant("payable", …)` / `permittedFor` | FORBIDDEN 403 | `PERMISSION_DENIED` | Page text (VIEW) or toast (writes) |
| CSRF missing / invalid | same | FORBIDDEN 403 | `CSRF_INVALID` | Toast "Please reload the page" |
| Shape, bounds, duplicate purchase, Paid ≤ 0, method field rules, duplicate method, bad cursor, date range | zod strict + superRefine | BAD_REQUEST 400 | `VALIDATION_ERROR` (`lines.N.purchaseId` / `duplicate`; `lines.N.paidAmount` / `required`; `payments.N.method` / `duplicate`; `payments.N.<field>` / `required`, `too_long`, `not_allowed`; `to` / `before_from`, `range_too_long`; `cursor` / `invalid`) | Field / row errors |
| Methods ≠ Grand Total | superRefine | BAD_REQUEST 400 | `VALIDATION_ERROR` (`payments` / `short` or `over`, `params.difference`) | Banner "Payment methods are {difference} short of / over the Grand Total." (normally caught client-side first) |
| Paid converts to 0.00 in the purchase currency | service | BAD_REQUEST 400 | `VALIDATION_ERROR` (`lines.N.paidAmount` / `too_small`) | Row error "Amount too small for {currency}" |
| Payable missing | service | NOT_FOUND 404 | `PAYABLE_NOT_FOUND` | "Payable not found." |
| Stale version, number race (P2002) | service | CONFLICT 409 | `PAYABLE_CHANGED` | "This payable was changed by someone else. Refresh to see the latest." Edits kept |
| Update / delete / submit / review of a deleted payable | service | CONFLICT 409 | `PAYABLE_DELETED` | "This payable was deleted." Read-only |
| Edit / delete in PENDING_APPROVAL, reviewed APPROVED or REJECTED; submit from another status; review of a non-pending payable | `assertEditable` / `assertSubmittable` / `assertReviewable` | CONFLICT 409 | `PAYABLE_STATUS_INVALID` | Refresh; buttons follow `flow` |
| Submit while approval is OFF | `assertSubmittable` | CONFLICT 409 | `PAYABLE_APPROVAL_OFF` | "Approval is off for Payable; Save posts it." Refresh |
| Second Revise | `assertReviewable` | CONFLICT 409 | `PAYABLE_REVISE_LIMIT` | Revise disabled (Approve Center) |
| Vendor inactive; purchase missing, not APPROVED, deleted, other vendor, rate missing; slip unknown, not ready, other source or already linked; P2003 | service | UNPROCESSABLE_ENTITY 422 | `PAYABLE_REFERENCE_INVALID` (`vendorId`; `lines.N.purchaseId` / `invalid_reference` or `rate_missing`; `payments.N.slipFileId`) | Row / field error ("Choose again"); row removable |
| Paid above the outstanding under lock (another payable reserved first, or a stale picker) — create, update, submit | service guard | CONFLICT 409 | `PAYABLE_EXCEEDS_OUTSTANDING` (every `lines.N.paidAmount` / `exceeds_outstanding`, `params.outstanding` in company currency) | Row error "Only {outstanding} is still owed"; refresh outstanding values; nothing saved |
| Approve finds a counter below the line amount (should not happen) | service guard | CONFLICT 409 | `PAYABLE_CHANGED` + log `payable.counter_mismatch` | As stale |
| Slip type / size / signature | upload handler | BAD_REQUEST 400 | `PAYABLE_SLIP_INVALID` | "Attach a JPEG or PNG up to 5 MB." |
| Slip body > 5 MB at Nginx / express | Nginx / body parser | 413 | — | Same message |
| Upload / download limiter full | photo limiter | 503 + `retry-after` | `PARTNER_UNAVAILABLE` | Transient toast; retry |
| DB down, pool, lock wait > 4 s | `payableErrors.map` (`isPrismaUnavailable`) | SERVICE_UNAVAILABLE 503 | `PARTNER_UNAVAILABLE` | Transient toast; edits kept; reads retry once |
| CHECK `purchase_payable_amounts_check` (23514) | DB | CONFLICT 409 | `PAYABLE_CHANGED` + log `payable.check_violation` | As stale; indicates a guard bug (IT-PA-B03) |
| Anything else | `domainCall` | SERVICE_UNAVAILABLE 503 | `DEPENDENCY_UNAVAILABLE` | As 503 |

Rules:

- Errors come from `documentErrors("PAYABLE", "Payable", "payable")` (`_NOT_FOUND`, `_CHANGED`, `_DELETED`, `_STATUS_INVALID`, `_APPROVAL_OFF`, `_REVISE_LIMIT`, `_IN_USE` — unreachable, `_REFERENCE_INVALID`) plus `payableExceedsOutstanding(fields)` and `payableSlipInvalid()`.
- Any error inside the transaction rolls back header, lines, payments, status, notifications and every counter change together.
- `_EXCEEDS_OUTSTANDING` and `_REFERENCE_INVALID` list every failing line, not only the first.
- Messages never contain SQL, stack traces, amounts of other documents or other vendors' data. Logs (`payable.created/updated/deleted/submitted/approved/rejected/revision_requested`, `payable.slip_uploaded`) carry ids, doc no, status and counts only — no amounts, bank names, notes or vendor names.
- Purchase side (SA-PA-14): `PURCHASE_IN_USE` 409 with `details.usedBy` = the payable doc no (existing frontend mapping shows the in-use message).
- Approval setting: turning `payable` OFF with waiting payables → existing `APPROVAL_SETTING_HAS_WAITING {pending, revision}`.
