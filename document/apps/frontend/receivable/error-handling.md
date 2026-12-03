# Error handling: receivable (UI revision 1)

- Authoritative error contract: SA `document/apps/backend/inventory/receivable/error-handling.md` (SA rev 1, approved 2026-12-02; names aligned by FE-RC-013, implemented in `features/receivable/api.ts` `mapReceivableSaveError` / `uploadReceivableSlip`). Handling mirrors [Payable error-handling](../payable/error-handling.md) (P) and the Sale inventory client (`isInventoryApiError`, C `features/sale/api.ts`); ADR-0050 codes go through `useDocumentFlow.handleError` / `mapFlowError` with prefix `RECEIVABLE`.

| User action | Error / condition | Feedback | Recovery | TODO ID |
|---|---|---|---|---|
| Open page | no VIEW | standard no-access page | — | FE-RC-001 |
| Save / Edit / Delete / Send | no grant | buttons hidden; direct call → "You don't have permission." | — | FE-RC-001 |
| Open saved | 404 / deleted | "Receivable not found." / read-only deleted banner, no Restore | Create New | FE-RC-007 |
| Save | client S-01…S-09 | inline + "Can't save. 1 thing to fix." / "N things to fix." | fix fields; first invalid focused | FE-RC-006 |
| Save | short / over (S-06) | red split panel; "Can't save. Payment methods are {d} short of / over the Grand Total." | Add {d} / Use the Grand Total / Fill | FE-RC-006 |
| Save / Send / Approve | `RECEIVABLE_EXCEEDS_OUTSTANDING` | row red: "{SL} now has {x} outstanding."; Outstanding updated; edits kept | lower Received / remove row | FE-RC-007 |
| Save | `RECEIVABLE_REFERENCE_INVALID` (`lines.N.saleId`, incl. `sync_pending` / `rate_missing`; `customerId`) | row red: "{SL} can no longer be received." / customer: "This customer can no longer be used." | remove row / choose again | FE-RC-007 |
| Save / Send / Delete | stale version 409 | "This receivable was changed by someone else." + Refresh; edits kept | Refresh | FE-RC-007 |
| Save / Delete / Send | `RECEIVABLE_STATUS_INVALID`, `_APPROVAL_OFF`, `_REVISE_LIMIT` | standard `mapFlowError` toast; reload flow | — | FE-RC-007 |
| Any call | `SERVICE_UNAVAILABLE` / `NETWORK_ERROR` (inventory client) | "The inventory service can't be reached. Your changes are kept; try again in a moment." | retry | FE-RC-003 |
| Save / Send | `MASTER_UNAVAILABLE`, `DB_UNAVAILABLE`, `RATE_LIMITED` (503 / 429, nothing written) | "The server is busy. Your changes are kept; try again in a moment." | retry | FE-RC-003 |
| Outstanding Receivable | load failure / empty / filtered empty | "Couldn't load outstanding sales." + Retry / "No outstanding sales for this customer." / "No sale matches." | Retry / change filters | FE-RC-005 |
| Attach Slip | type/size / upload failure | "Use a JPEG or PNG up to 5 MB." / "Couldn't upload the slip." | pick again | FE-RC-008 |
| Sale page | edit/delete of a sale with receivable lines (`SALE_IN_USE {usedBy}`) | existing in-use message / status note naming the receivable | — | FE-RC-010 |

Messages never expose stack traces or internal IDs; entered data is kept on every server error.
