# Error handling: payable (UI revision 2)

- API/domain error mapping: SA [error-handling](../../backend/master/payable/error-handling.md) (SA revision 2) is authoritative. Handling mirrors Purchase (C `features/purchase/api.ts`, `DocumentForm` `mapSaveError`) and ADR-0050 codes go through `useDocumentFlow.handleError` / `mapFlowError` (C `flow-status.ts`, prefix `PAYABLE`).

| User action | Error / condition | Inline / page / toast feedback | Recovery action | Focus / accessibility | TODO ID |
|---|---|---|---|---|---|
| Open page | no VIEW (403) | standard no-access page | — | heading focus | FE-PA-001 |
| Save / Edit / Delete / Send | no ADD / EDIT / DELETE | buttons hidden; a direct call → toast "You don't have permission." | — | — | FE-PA-001 |
| Open saved | 404 | "Payable not found." | Create New | — | FE-PA-007 |
| Open saved | deleted | read-only with the deleted banner; no Restore | Create New | banner `role="status"` | FE-PA-007 |
| Save | client S-01…S-09 | inline field errors + toast "Can't save. 1 thing to fix." / "Can't save. N things to fix." | fix fields | first invalid field focused; errors tied by `aria-describedby` | FE-PA-005, FE-PA-006 |
| Save | methods short of the Grand Total (S-06) | split panel turns red (D 15); toast "Can't save. Payment methods are {d} short of the Grand Total." | "Add {d} to {method}", Fill, or lower Paid | focus to the first method amount | FE-PA-005 |
| Save | methods over the Grand Total (S-06) | split panel turns red (D 20); toast "Can't save. Payment methods are {d} over the Grand Total." | "Use the Grand Total ({Z})", Fill, or raise Paid | focus to the first method amount | FE-PA-005 |
| Save / Send / Approve | outstanding changed or overpay (`PAYABLE_EXCEEDS_OUTSTANDING`, `lines.N.paidAmount` + outstanding now) | row red: "{PU} now has {x} outstanding."; Outstanding cell updated; edits kept. In Approve Center: the standard row error with the same text | lower Paid or remove the row | focus to that row's Paid | FE-PA-006, FE-PA-014 |
| Save | PU no longer payable (deleted, not approved, other vendor): `PAYABLE_REFERENCE_INVALID lines.N.purchaseId` | row red: "{PU} can no longer be paid." | remove the row | — | FE-PA-006 |
| Save | duplicate method (`payments.N.method` duplicate) | method error "Each method can be used once." (should not occur: Add method lists unused methods only) | remove the duplicate | — | FE-PA-005 |
| Save / Send / Delete | stale version 409 | "This payable was changed by someone else." + Refresh; edits kept | Refresh | — | FE-PA-006 |
| Save / Delete / Send | ADR-0050 codes `PAYABLE_STATUS_INVALID`, `PAYABLE_APPROVAL_OFF`, `PAYABLE_REVISE_LIMIT` (not editable in this status, approval turned on/off, already sent back once) | standard `mapFlowError` toast; page reloads the flow | — | — | FE-PA-007 |
| Outstanding Payable | load failure | "Couldn't load outstanding purchases." + Retry | Retry | Retry focusable | FE-PA-004 |
| Outstanding Payable | no rows | "No outstanding purchases for this vendor." / filtered "No purchase matches." | Cancel or change filters | — | FE-PA-004 |
| Attach Slip | wrong type or > 5 MB | inline "Use a JPEG or PNG up to 5 MB." | pick another file | — | FE-PA-008 |
| Attach Slip | upload failure | toast "Couldn't upload the slip."; method kept without slip | retry | — | FE-PA-008 |
| Options / number preview | failure | inline error + Retry; number shows "—"; Save still works | Retry | — | FE-PA-002 |
| Purchase page | edit/delete of a purchase with payable lines (`PURCHASE_IN_USE`) | existing in-use message "Purchase can't be changed: its items are used in {payable no.}." / status note "Used in {docNo} · Read-only" (C `mapFlowError`, `statusNote`) | — | — | FE-PA-010 |

Messages never expose stack traces or internal IDs. Entered data is kept on every server error.
