# Frontend acceptance and verification: receivable

- UI revision: 1 (approved 2026-12-02). Reference: [source/21.png](source/21.png) (empty state) + Payable frames `07`…`20` for the other states (Q-RC-11).
- TODO: [`task/todo/receivable.md`](../../../task/todo/receivable.md) FE-RC-001…013; SA contract `document/apps/backend/inventory/receivable/` (in progress).

## Automated coverage

Per [automated testing](../../../workflow/automated-testing.md); vitest + Testing Library; typed fixtures from the SA contract. Nothing has run (no code).

| Target / behaviour | Unit case | Integration case | Boundary / fixture | Result |
|---|---|---|---|---|
| **Regression of the extraction (FE-RC-002)**: all existing `frontend/test/payable/*` pass **unchanged** (assertions and texts) after the move to `features/settlement/**` | existing UT-PA-01…05 | existing IT-PA-01…09 | — | not run |
| `settlement/form.ts` with both label sets: split texts (Paid vs Received), notices, toasts | UT-RC-01 `test/settlement/form.test.ts` | — | Payable and Receivable labels | not run |
| Settlement components with a fake adapter (table, dialog, panel, slip) | — | IT-RC-01 `test/settlement/components.test.ts` | adapter fixture | not run |
| `receivable/api.ts`: REST paths, query keys, input mapping, error mapping (`RECEIVABLE_*`, inventory errors) | UT-RC-02 `test/receivable/api.test.ts` | — | 409 / 422 payloads, controlled fetch (`InventoryClientDeps`) | not run |
| `receivable/form.ts`: `toReceivableInput` / `fromReceivable` | UT-RC-03 `test/receivable/form.test.ts` | — | mixed currencies | not run |
| Page shell: labels Customer / Currency / Sale No. / Received, Outstanding Receivable disabled until customer, empty text and lock notice exact, access states | — | IT-RC-02 `test/receivable/receivable-page.integration.test.ts` | no VIEW / no ADD | not run |
| Dialog: sales of the customer, converted amounts + original line, sort/search/range, Load more, empty/error | — | IT-RC-03 (same file) | 51 rows; USD sale @ 34.00 | not run |
| Flow: approval on (Draft → Send → Pending → Revise) / off (Approved, Edit/Delete); delete no Restore; 409 keeps edits | — | IT-RC-04 | inventory settings both values | not run |
| Navigation, Approve Center (inventory type, menu, preview, approve/revise/reject), Approval Setup row, notifications | — | IT-RC-05 `test/approve-center/*`, `test/approval-setup/*`, `features/home/navigation` tests (update counts) | pending receivable fixture | not run |
| Sale page in-use message for a sale with receivable lines | — | IT-RC-06 `test/sale/**` (update) | `SALE_IN_USE {usedBy}` | not run |
| Full suite, eslint, tsc | — | — | — | not run |

## Security review before handoff

| Reviewer | Source revision / scope | Status |
|---|---|---|
| `sec-auditor` | — | not run |
| `security-auditor` | — | not run |

## UI acceptance

| Case | TODO | Start | Actions | Expected | Result |
|---|---|---|---|---|---|
| UA-RC-01 | FE-RC-004 | new receivable | open | as `21.png` with corrected copy: Customer, Currency (company), SALE NO., RECEIVED, empty text, lock notice | not run |
| UA-RC-02 | FE-RC-005 | customer chosen | Outstanding Receivable → tick 1 → OK | toast "Added 1 document from Outstanding Receivable"; Received 0.00 | not run |
| UA-RC-03 | FE-RC-006 | GT 40,800, Bank 30,000 | Save | "10,800.00 still to split. Received in the table is 10,800.00 more than the payment methods." + toast short | not run |
| UA-RC-04 | FE-RC-006 | GT 20,800, Bank 30,800 | Save | over panel + toast over | not run |
| UA-RC-05 | FE-RC-007 | valid, approval off | Save | "Receivable Details", Approved, toast "{no} saved · 40,800.00 THB received from {customer}." | not run |
| UA-RC-06 | FE-RC-009 | approval on | Save → Send → Approve in Approve Center › Receivable | Pending → Approved; sale outstanding drops after Approve | not run |
| UA-RC-07 | FE-RC-010 | sale with receivable lines | edit/delete Sale | in-use message naming the receivable | not run |
| UA-RC-08 | FE-RC-002 | Payable page | repeat UA-PA-01…10 | identical behaviour to before the extraction | not run |
