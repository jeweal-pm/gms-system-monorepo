# Frontend acceptance and verification: payable

- UI revision: 2 (approved 2026-12-01). Reference: [source/](source/) 04…20, 1920 × 1080.
- Relevant TODO / API / SA revisions: [`task/todo/payable.md`](../../../task/todo/payable.md) FE-PA-001…012, FE-PA-014; SA revision 2 contract `document/apps/backend/master/payable/`.

## Automated coverage

Per [automated testing](../../../workflow/automated-testing.md); vitest + Testing Library; typed fixtures from the SA contract types. Nothing has run yet (no code).

| Target / behavior | Unit case ID and test path | Integration case ID and test path | Boundary / fixture | Command and result |
|---|---|---|---|---|
| `form.ts` totals: Balance, Σ rows, Grand Total, decimal-safe | UT-PA-01 `features/payable/form.test.ts` | — | 2 dp, 50 rows; mixed-currency rows already converted | not run |
| `form.ts` split status: short / over / equal, one vs many methods, follow vs typed; exact texts of `15` and `20` | UT-PA-02 | — | GT 40,800 / Bank 30,000 → 10,800 short; GT 20,800 / Bank 30,800 → 10,000 over | not run |
| `form.ts` Fill, "Add {d} to", "Use the Grand Total ({Z})" | UT-PA-03 | — | never negative | not run |
| `form.ts` validation S-01…S-09 (Bank text 1–100, Date & Time, one per method) and error-count text | UT-PA-04 | — | Paid 0, Paid > Outstanding, empty Bank, 101-char Bank | not run |
| `api.ts` input mapping (drop 0 methods, decimal strings, one per method), error-code mapping | UT-PA-05 `features/payable/api.test.ts` | — | 409 payloads | not run |
| Page shell: header, Currency read-only = company currency, Outstanding Payable disabled until vendor, access states | — | IT-PA-01 `features/payable/components/PayablePage.test.tsx` | no VIEW / no ADD | not run |
| Outstanding Payable dialog: columns, converted amounts + "1,200.00 USD @ 34.00" line, sort, search, date range, select-all, OK disabled, Load more, empty/error/Retry, excludes picked rows | — | IT-PA-02 `outstanding-payable-dialog.test.tsx` | 51 rows (2 pages); USD row with rate 34.00 | not run |
| Payable table: add rows (Paid 0.00), type Paid, Balance "left to pay"/"settled", overdue text, original-currency line, remove, Total row, error row on Save | — | IT-PA-03 `payable-table.test.tsx` | due date before today | not run |
| Payment methods: locked at GT 0, follow, typed stops following, Add method lists only unused methods and hides at 4, remove re-enables, Fill, short/over panels warning → red, toast texts, Bank text input | — | IT-PA-04 `payment-methods-panel.test.tsx` | screenshots 12–15, 19, 20 | not run |
| Slip: upload, chip, preview, remove, type/size errors | — | IT-PA-05 `slip-attachment.test.tsx` | 5 MB + 1 byte | not run |
| Save → view mode, toast; approval on: Draft → Send to approve → Pending (read-only) → Revise editable; Approved locked; approval off: Approved with Edit/Delete; Delete (no Restore); 409 keeps edits | — | IT-PA-06 `PayablePage.flow.test.tsx` | in-memory contract server; both setting values | not run |
| Navigation Account › Payable opens the route | — | IT-PA-07 `features/home/navigation.test.ts` (update) | — | not run |
| Approve Center: Payable menu (leaf APPROVE), pending list, payable preview variant, approve/revise/reject, invalidation; Approval Setup "Payable" row | — | IT-PA-08 `features/approve-center/*.test.ts(x)`, `features/approval-setup/*.test.tsx` (update) | pending payable fixture | not run |
| Purchase page in-use message for a purchase with payable lines | — | IT-PA-09 `features/purchase/**` (update) | `PURCHASE_IN_USE` with `usedBy` payable no. | not run |
| Regression: other `DocumentForm` users, picker-ui, approval-flow, Approve Center, navigation | existing suites | existing suites | — | not run |

## Security review before handoff

| Reviewer | Source revision / changed scope | Status | Evidence / ticket IDs |
|---|---|---|---|
| `sec-auditor` | — | not run (implementation not started) | — |
| `security-auditor` | — | not run | — |

## UI acceptance

| Case ID | TODO / component | Starting state | User actions | Expected result | Viewport / keyboard | Evidence / result |
|---|---|---|---|---|---|---|
| UA-PA-01 | FE-PA-003 | new payable | open page | as `04`: empty table text, locked methods, Currency = company currency (read-only) | 1920 × 1080 | not run |
| UA-PA-02 | FE-PA-004 | vendor chosen | Outstanding Payable → tick 1 → OK | toast "Added 1 document from Outstanding Payable"; row with Paid 0.00 (`08`) | Tab / Space / Enter; Esc closes | not run |
| UA-PA-03 | FE-PA-005 | row with empty Paid | Save | row red, "Enter the amount paid.", toast "Can't save. 1 thing to fix." (`10`) | — | not run |
| UA-PA-04 | FE-PA-005 | one row | Paid 40,800 | Grand Total 40,800.00, Bank follows (`12`) | — | not run |
| UA-PA-05 | FE-PA-005 | GT 40,800 | Bank typed 30,000 → Save | red panel "10,800.00 still to split…", link "Add 10,800.00 to Bank / Mobile Transfer"; toast "Can't save. Payment methods are 10,800.00 short of the Grand Total." (`15`) | — | not run |
| UA-PA-06 | FE-PA-005 | GT 20,800 | Bank typed 30,800 → Save | red panel "10,000.00 more than the Grand Total. The payment methods add up to 30,800.00, the Grand Total is 20,800.00.", link "Use the Grand Total (20,800.00)"; toast "Can't save. Payment methods are 10,000.00 over the Grand Total." (`20`) | — | not run |
| UA-PA-07 | FE-PA-005 | GT 20,800 | Bank 10,800 + Cash 10,000 → Save | saves; view shows both methods (`19`); Add method no longer offers Bank or Cash | — | not run |
| UA-PA-08 | FE-PA-007 | valid form with slip, approval off | Save | as `17`: Payable Details, Approved badge, methods > 0, "{Bank} · datetime", slip preview, toast "{no} saved · 40,800.00 THB paid to {vendor}."; Edit/Delete enabled | — | not run |
| UA-PA-09 | FE-PA-007/014 | approval on | Save → Send to approve → approve in Approve Center | Draft → Pending Approval (read-only) → Approved (locked); purchase outstanding drops only after Approve | — | not run |
| UA-PA-10 | FE-PA-004 | PU fully paid; another partly paid; a USD PU | reopen dialog | fully paid PU gone; partly paid PU with remaining outstanding; USD PU in company currency with "… USD @ rate" | — | not run |
| UA-PA-11 | FE-PA-010 | PU with payable lines | open the Purchase, try Edit/Delete | existing in-use message naming the payable | — | not run |
