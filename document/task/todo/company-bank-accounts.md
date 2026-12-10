# TODO: company-bank-accounts (Company Profile "Select Bank" → Payable / Receivable Bank dropdown)

- feature-id: `company-bank-accounts`
- revision: 1 (UI rev 1, TODO rev 1)
- status: **approved**
- request: owner 2026-12-08 (Thai): "อยากให้เพิ่ม Select Bank ใน company profile เพิ่มหลัง หัวข้อ Company Currency ให้เพิ่ม Select Bank แต่เอา Set as default account ออก และนำพวก list bank ในนี้ไป list Bank ใน Receivable, Payable" — requirement, **not approval**.
- owner-decision: 2026-12-08, relayed by the coordinator: the Company Bank Details textarea and its "Need to show on invoice" checkbox stay as they are; their behaviour and the PDF Payment details source (`printContext.bankDetails`, ADR-0066) are unchanged; the Select Bank list is added alongside and feeds **only** the Bank dropdown in Payable and Receivable (ui-spec D-06). A scope decision, not approval of this revision.
- source: owner prototype "Option B (inline cards)" + images 365–368 in [source/](../../apps/frontend/company-bank-accounts/source/)
- ui-spec: [ui-spec.md](../../apps/frontend/company-bank-accounts/ui-spec.md); decisions D-01…D-08; [open questions Q-CBA-01…17](../../apps/frontend/company-bank-accounts/open-questions.md); flow [diagram/company-bank-accounts-flow.md](../../diagram/company-bank-accounts-flow.md)
- dependencies: none ([dependencies](../../apps/frontend/company-bank-accounts/dependencies.md))
- backend-bundles: SA revision 1 approved 2026-12-08: [apps/backend/master/company-bank-accounts/](../../apps/backend/master/company-bank-accounts/decisions.md) + [ADR-0067](../../adr/0067-company-bank-accounts.md); see "Backend items" BE-CBA-001…009
- approved-revision: UI 1 + SA 1
- approved-by: owner
- approved-at: 2026-12-08
- approval-evidence: owner chat 2026-12-08 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0067; all defaults Q-CBA-01…17 and Q-CBA-SA-01…07 accepted; owner decision: existing Bank Details field kept)
- review-bundle: [ui-spec](../../apps/frontend/company-bank-accounts/ui-spec.md), [open-questions](../../apps/frontend/company-bank-accounts/open-questions.md), [design-system](../../apps/frontend/company-bank-accounts/design-system.md), [conventions](../../apps/frontend/company-bank-accounts/conventions.md), [form-guidelines](../../apps/frontend/company-bank-accounts/form-guidelines.md), [data-fetching](../../apps/frontend/company-bank-accounts/data-fetching.md), [error-handling](../../apps/frontend/company-bank-accounts/error-handling.md), [dependencies](../../apps/frontend/company-bank-accounts/dependencies.md), [testing](../../apps/frontend/company-bank-accounts/testing.md), [flow](../../diagram/company-bank-accounts-flow.md), [source](../../apps/frontend/company-bank-accounts/source/)
- related: [company-profile](company-profile.md) (rev 3 page, extended), [payable](payable.md) (Q-PA-01 / FE-PA-009 free-text Bank, superseded for new entries once approved), [receivable](receivable.md) (Q-RC-01 / FE-RC Bank, same), [export-print](export-print.md) (unchanged)
- infra / devops: none expected (no new service, container or storage)
- updated-at: 2026-12-08 +07:00

## Implementation items (frontend)

Nothing starts before the owner approves UI revision 1. FE-CBA-001, 002 and 004 are independent UI (typed fixtures). FE-CBA-003, 005, 006 need the approved SA bundle and backend delivery. Shared files (`settlement/**` used by Payable and Receivable) are edited by one owner.

| Done | ID | Owner | Task | Allowed files | Depends on / requires-sa | Acceptance criteria | Verification |
|---|---|---|---|---|---|---|---|
| [x] | FE-CBA-001 | frontend | **Helpers + section slot**: `bankAccountSummary`, `bankAccountLabel` (prototype rule); `ProfileSection` optional `actions` / title adornment | `frontend/src/features/company-profile/bank-accounts.ts` (new), `components/profile-section.tsx`, tests | UI approval | ui-spec "Summary rule"; other sections render as before | UT-CBA-01, UT-CBA-04 |
| [x] | FE-CBA-002 | frontend | **Select Bank section UI**: `BankAccountsSection` + `BankAccountCard` (header, badge, Show all / Hide all, description, numbered collapsible cards, On invoice pill, trash, Show on invoice checkbox, Bank select, Account details + counter, dashed Add, empty state, view mode, responsive, a11y/focus rules); **no Default control**; placed after Company Currency; schema `bankAccounts` (≤ 20, bank required, details ≤ 1,000, duplicates); field order + focus-first-error expands card; dirty/cancel | `frontend/src/features/company-profile/{company-profile-page.tsx,schema.ts,components/bank-accounts-section.tsx,components/bank-account-card.tsx}`, `frontend/test/company-profile/**` | FE-CBA-001; Q-CBA-01/04/05/06/07/13/16 defaults; bank list fixture until SA | ui-spec "Company Profile — Select Bank"; form-guidelines; Company Bank Details textarea + checkbox untouched | UT-CBA-02, UT-CBA-05 |
| [x] | FE-CBA-003 | frontend | **Company Profile data**: `toFormValues` / `toSaveInput` / `formFieldFor` with `bankAccounts`; bank options from `companyProfile.options`; server errors on `bankAccounts.N.*` | `frontend/src/features/company-profile/{api.ts,hooks.ts,company-profile-page.tsx}`, tests | **requires-sa** (SA approval + BE delivery) | data-fetching rows 1–3; error-handling | UT-CBA-03, IT-CBA-01 |
| [x] | FE-CBA-004 | frontend | **Shared Bank select** in the Bank / Mobile Transfer block: `BankAccountSelect` (options, label, detail line, single-account preselect, empty hint + Company Profile link (new tab, only with `company-profile:VIEW`), "Previously entered", errors, locked state); settlement form `bankAccountId` rule "Choose a bank account."; read-only `bankLine` unchanged | `frontend/src/features/settlement/{form.ts,components/payment-methods-panel.tsx,components/bank-account-select.tsx}`, `frontend/test/settlement/**` | FE-CBA-001; Q-CBA-09/10/11 defaults; options fixture until SA | ui-spec "Payable and Receivable — Bank field" | UT-CBA-06, UT-CBA-07 |
| [x] | FE-CBA-005 | frontend | **Payable wiring**: `payable.options` bank accounts → panel; payload `bankAccountId`; get mapping (legacy rows) | `frontend/src/features/payable/{api.ts,form.ts,types.ts,contract.ts,components/payment-methods-panel.tsx,components/PayablePage.tsx}`, `frontend/test/payable/**` | FE-CBA-004; **requires-sa** | new payable saves with an account; old documents show stored text | IT-CBA-02 |
| [x] | FE-CBA-006 | frontend | **Receivable wiring**: inventory options bank accounts → panel; payload `bankAccountId`; get mapping | `frontend/src/features/receivable/{api.ts,form.ts,types.ts,components/ReceivablePage.tsx}`, `frontend/test/receivable/**` | FE-CBA-004; **requires-sa** | as FE-CBA-005 | IT-CBA-03 |
| [ ] | FE-CBA-007 | frontend → manual-tester | **Verification**: relevant suites, full frontend suite, typecheck, lint; export-print regression (Payment details unchanged); sec-auditor + security-auditor once on the final diff (**waived by the owner 2026-12-09**); manual-tester TC-CBA-01…11 (automated part done 2026-12-09, see testing.md; manual-tester open) | none | all | results in testing.md | testing.md |

## Backend items

- sa-revision: 1 — **approved** (2026-12-08); sa-approved-revision: 1; sa-approval-evidence: owner chat 2026-12-08 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0067; all defaults Q-CBA-01…17 and Q-CBA-SA-01…07 accepted; owner decision: existing Bank Details field kept)
- sa-bundle: [decisions](../../apps/backend/master/company-bank-accounts/decisions.md), [api-contract](../../apps/backend/master/company-bank-accounts/api-contract.md), [database-diagram](../../apps/backend/master/company-bank-accounts/database-diagram.md), [sequence-diagram](../../apps/backend/master/company-bank-accounts/sequence-diagram.md), [authorization](../../apps/backend/master/company-bank-accounts/authorization.md), [error-handling](../../apps/backend/master/company-bank-accounts/error-handling.md), [testing](../../apps/backend/master/company-bank-accounts/testing.md), [ADR-0067](../../adr/0067-company-bank-accounts.md) (Proposed)
- owner decision 2026-12-08 recorded as SA-CBA-09: Company Profile `bankDetails` / `showBankDetailsOnInvoice` and ADR-0066 `printContext` unchanged; the list feeds only the Payable/Receivable Bank selection.
- No infra/devops item (no container, network, storage or package change). Release BE-CBA-001…008 with FE-CBA-003/005/006 together (SA-CBA-11: BANK_TRANSFER input is breaking).
- Contract field names vs UI requests: `bankAccounts.N.bankCode` / `bankAccounts.N.accountDetails` (SA-CBA-R3 named them `bank` / `details`); `showOnInvoice` stored only (R6, Q-CBA-SA-01).

Nothing starts before the owner approves `company-bank-accounts` SA revision 1.

| Done | ID | Status | Owner | Task | Allowed files | Depends on | Acceptance criteria | Verification |
|---|---|---|---|---|---|---|---|---|
| [x] | BE-CBA-001 | done | backend (parent serializes `prisma/**` per ownership) | Master Prisma model `CompanyBankAccount` + `PayablePayment.bankAccountId/bankAccountDetails`; migration `20261208090000_company_bank_account` + `prisma/rollback/…down.sql` exactly as database-diagram | `backend-api-master/prisma/**` | SA approval | database-diagram.md; existing BANK_TRANSFER rows validate | IT-CBA-B09 |
| [x] | BE-CBA-002 | done | backend | `BANK_OPTIONS` (SA-CBA-03, Q-CBA-SA-02 answer/default) + bankName rule helper | `backend-api-master/src/common/reference-data.ts`, new `src/company-profile/bank-accounts.ts` | BE-CBA-001 | append-only codes, `OTHER` rule | UT-CBA-B02, B03 |
| [x] | BE-CBA-003 | done | backend | Company Profile: `bankAccounts` input schema, list diff/replace in the save transaction under the row lock, `profile.bankAccounts` output on get/save/removeLogo/logo PUT, `options.banks`; `bankDetails` fields untouched | `backend-api-master/src/company-profile/**`, `src/master/router.ts` (company-profile block only), `test/company-profile/**` | BE-CBA-002 | api-contract §2; SA-CBA-04/05/09 | UT-CBA-B01, B04, B07; IT-CBA-B01…B04 |
| [x] | BE-CBA-004 | done | backend | Payable: `options.bankAccounts`; BANK_TRANSFER `bankAccountId` (schema, `bankName` → `not_allowed`); in-transaction account read + snapshot/stored-id rule; get/printDetail output fields | `backend-api-master/src/payable/**`, `test/payable/**` | BE-CBA-002 | api-contract §3; SA-CBA-07/08 | UT-CBA-B05, B06; IT-CBA-B05, B06 |
| [x] | BE-CBA-005 | done | backend | Master internal: `receivable/reference` adds `bankAccounts`; `receivable/prepare` optional `bankAccountId` → `bankAccount{…, active}` | `backend-api-master/src/inventory-internal/**`, `test/inventory-internal/**` | BE-CBA-002 | api-contract §4; +1 query each | IT-CBA-B07 |
| [x] | BE-CBA-006 | done | backend (parent serializes `prisma/**`) | Inventory Prisma `ReceivablePayment` columns + migration `20261208100000_receivable_bank_account` + rollback script | `backend-api-inventory/prisma/**` | SA approval | database-diagram.md | IT-CBA-B09 |
| [x] | BE-CBA-007 | done | backend | Inventory receivable: master client types/calls (reference, prepare with id), options passthrough, BANK_TRANSFER `bankAccountId` schema, snapshot/stored-id rule before the transaction, repository/read output fields | `backend-api-inventory/src/platform/master-api.ts`, `src/modules/receivable/**`, `test/receivable/**` | BE-CBA-005, BE-CBA-006 | api-contract §4; SA-CBA-07/08 | UT-CBA-B05, B06; IT-CBA-B08 |
| [x] | BE-CBA-008 | done (audits waived by owner) | backend | Verification: relevant master + inventory suites, typecheck, lint; permission + query-budget checks; sec-auditor + security-auditor once on the final diff | none | BE-CBA-001…007 | testing.md all pass | IT-CBA-B10, B11 |
| [x] | BE-CBA-009 | done | backend → frontend | Handoff of the verified contract (revision, paths, field paths) to FE-CBA-003/005/006 | — | BE-CBA-008 | — | — |

### SA requests from the UI (affected TODO IDs)

| ID | Request | TODO |
|---|---|---|
| SA-CBA-R1 | Storage of ordered company bank accounts (bank code, details ≤ 1,000, showOnInvoice), ≤ 20, soft removal so document references stay valid (Q-CBA-05/07) | FE-CBA-003 |
| SA-CBA-R2 | Fixed bank list (code + name), initial 7 banks of the prototype; served with `companyProfile.options` (Q-CBA-03) | FE-CBA-002/003 |
| SA-CBA-R3 | `companyProfile.get/save` contract with `bankAccounts` (replace-set, ids, optimistic version, field error paths `bankAccounts.N.bank/details`, duplicate rule) (Q-CBA-04/06) | FE-CBA-003 |
| SA-CBA-R4 | Read of active accounts for users of Payable / Receivable without `company-profile:VIEW` (`payable.options`, inventory `receivable/options`) (Q-CBA-14) | FE-CBA-005/006 |
| SA-CBA-R5 | BANK_TRANSFER `bankAccountId` (required for new writes; must be active) + server-written `bankName` snapshot; legacy rows keep `bankName` with null id; get returns `bankAccountId` (Q-CBA-10/17) | FE-CBA-004…006 |
| SA-CBA-R6 | Confirm no change to `printContext` / ADR-0066 (owner decision D-06) and whether `showOnInvoice` is stored only (Q-CBA-02) | FE-CBA-002 |

## Approval and revisions

| Revision | Date | Change | Affected IDs | Approval |
|---|---|---|---|---|
| UI 1 | 2026-12-08 | Created from the owner request, prototype Option B and images 365–368; "Set as default account" removed; owner decision D-06 (Company Bank Details + PDF unchanged, list feeds only Payable/Receivable Bank) | FE-CBA-001…007 | none (pending-review) |

To approve, the owner states approval of `company-bank-accounts` UI revision 1 (optionally answering Q-CBA-01…17; unanswered questions take their defaults). UI approval releases FE-CBA-001, 002, 004; it does **not** approve the SA bundle, which needs its own approval before FE-CBA-003, 005, 006 and the backend items.

## Handoffs, evidence, and completion

- SA: running in parallel for the same feature ID (pending); this TODO's SA-CBA-R1…R6 are the UI inputs.
- Backend (2026-12-09): BE-CBA-001…009 implemented on a throwaway DB; evidence and N+1 review in [testing.md](../../apps/backend/master/company-bank-accounts/testing.md#implementation-evidence-backend-2026-12-09-be-cba-001009). Migrations ready, not applied by the backend role (note: the dev api-master container auto-applied the master migration on restart 2026-12-09 01:38Z, see the parent report). Contract notes: inventory VALIDATION_ERROR / RECEIVABLE_REFERENCE_INVALID are 422 (platform convention); `printDetail` has no payments array, so it is unchanged.
- Check results, manual-tester report and completion report are linked here when they exist.

## Corrective work

None open. Use [bounded remediation](../../workflow/remediation.md) (default 3 passes, initial fix included).
