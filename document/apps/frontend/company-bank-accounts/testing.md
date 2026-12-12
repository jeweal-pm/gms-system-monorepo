# Frontend acceptance and verification: company-bank-accounts

- UI revision: 1 (pending-review)
- Reference: [source/](source/) P, 365–368; app viewport 1920 CSS px (company-profile S8)
- TODO: [company-bank-accounts](../../../task/todo/company-bank-accounts.md) FE-CBA-001…007; SA bundle pending

## Automated coverage (planned)

| Target / behavior | Unit case (path) | Integration case (path) | Fixture |
|---|---|---|---|
| `bankAccountSummary` / `bankAccountLabel`: 0 / 1 / many lines, blank lines, CRLF, "No account details yet" | UT-CBA-01 `frontend/test/company-profile/bank-accounts.test.ts` | — | strings |
| Schema: bank required, details ≤ 1,000 after normalize, max 20, duplicate pair → error on later card | UT-CBA-02 `frontend/test/company-profile/schema.test.ts` | — | — |
| `toFormValues` / `toSaveInput` / `formFieldFor` with `bankAccounts` (order, `id` null for new, normalized details) | UT-CBA-03 `frontend/test/company-profile/api.test.ts` | — | typed profile fixture |
| `ProfileSection` `actions` / adornment slot; existing sections unchanged | UT-CBA-04 `frontend/test/company-profile/profile-section.test.tsx` | — | — |
| `BankAccountsSection`: collapsed on load, toggle (click/Enter/Space, `aria-expanded`), Show all / Hide all, count badge + aria-label, pill only when flagged, **no Default control**, Add focuses Bank and highlights, remove focus order + live message, empty state (tools hidden), max 20 hides Add, view mode (no trash/Add, disabled controls, toggles work), invalid card auto-expands | UT-CBA-05 `frontend/test/company-profile/bank-accounts-section.test.tsx` | — | RHF wrapper |
| Company Profile page: section after Company Currency and before Company Bank Details; Save sends accounts; Cancel restores; dirty only on data change; server field error focuses card field; Company Bank Details textarea + checkbox unchanged | — | IT-CBA-01 `frontend/test/company-profile/company-profile-page.integration.test.tsx` | mocked tRPC |
| `BankAccountSelect`: options/label, detail line, preselect single account, empty list hint + link only with `company-profile:VIEW`, legacy "Previously entered", error message, disabled when locked, options error + Retry | UT-CBA-06 `frontend/test/settlement/bank-account-select.test.tsx` | — | options fixture |
| Settlement form: `bankAccountId` rule and message, payload mapping, legacy row mapping, `bankLine` read-only text unchanged | UT-CBA-07 `frontend/test/settlement/form.test.ts` | — | — |
| Payable: options → dropdown, save payload `bankAccountId`, read-only shows snapshot | — | IT-CBA-02 `frontend/test/payable/*.integration.test.tsx` | mocked master client |
| Receivable: same via inventory options | — | IT-CBA-03 `frontend/test/receivable/*.integration.test.tsx` | mocked inventory client |
| Export-print regression: `paymentDisabledReason` still uses `bankDetails` only | UT-CBA-08 existing `frontend/test/export-print/*` | — | — |

Commands: `pnpm --filter frontend exec vitest run test/company-profile test/settlement test/payable test/receivable test/export-print`, then the full frontend suite, `tsc --noEmit`, `eslint`. Results are recorded here after implementation.

## Results (2026-12-09, FE-CBA-001…006 against the backend working tree of SA revision 1)

The repo has no jsdom: component cases render with `renderToStaticMarkup` and use `.test.ts` names (the planned `.tsx` paths above map to these files).

| Case | File | Result |
|---|---|---|
| UT-CBA-01…04 | `frontend/test/company-profile/bank-accounts.test.ts` | 17 pass |
| UT-CBA-05 | `frontend/test/company-profile/bank-accounts-section.test.ts` | 11 pass |
| IT-CBA-01 | `frontend/test/company-profile/company-profile-page.integration.test.ts` | 4 pass |
| UT-CBA-06 / UT-CBA-07 | `frontend/test/settlement/bank-account-select.test.ts` (+ updated `settlement/form`, `components`, `inv-20261204-001`) | 13 pass |
| IT-CBA-02 | `frontend/test/payable/payable-page.integration.test.ts`, `payable/api.test.ts` (+ updated fixtures, form, components) | pass |
| IT-CBA-03 | `frontend/test/receivable/receivable-page.integration.test.ts`, `receivable/api.test.ts` (+ updated fixtures, form) | pass |
| UT-CBA-08 export-print regression | existing `frontend/test/export-print/*` (unchanged, `bankDetails` only) | pass |

- Relevant suites (company-profile, settlement, payable, receivable, export-print): 25 files, 303 tests pass.
- Full frontend suite: 223 files, 2,088 tests pass. `npx tsc --noEmit` clean (against the master router with `bankAccounts`). `eslint .` clean.
- Not automated (browser behaviour): focus after Add / Remove, focus-first-error opening a card, single-account preselect effect, refetch on window focus, responsive widths: manual-tester TC-CBA-01…11.

## Revision 2 (owner 2026-12-10, FE-CBA-008)

- Updated or added tests:
  - `test/company-profile/bank-accounts.test.ts`: free-text `bankName` required, trimmed and ≤ 100; details optional; trimmed duplicate; `bankName` mapping and save; `bankAccounts.N.bankName` paths and messages; an old `bankCode` is ignored; `ProfileSection` description.
  - `bank-accounts-section.test.ts`: text input with the label above and max 445 px; no `<select>`; 24 px body gap and order; token label colour; trimmed header name; read-only and error states.
  - `company-profile-page.integration.test.ts`: the "Terms and Conditions" title, description, placeholder, `aria-describedby` and "Show on documents".
  - `schema.test.ts`: the message is now "Terms and conditions must be 5,000 characters or fewer".
  - `test/settlement/bank-account-select.test.ts`: free-text labels; the receivable options schema drops an old `bankCode`.
  - `test/export-print/{model,dialog,pdf}.test.ts`: the "Terms & conditions" option, description and disabled reason; `lower.terms`; exactly one "Terms & conditions" heading in the preview and the PDF and no "Payment details"; the note still prints.
  - Payable and receivable fixtures drop `bankCode`.
- Results (2026-12-11, against the BE-CBA-010 working tree): the full frontend vitest run passed 223 files and 2,093 tests. `npx tsc --noEmit` and `npx eslint src test` were clean. The security audits were waived by the owner.

## Manual / browser checks

| ID | Check |
|---|---|
| TC-CBA-01 | Company Profile View: Select Bank after Company Currency; cards collapsed; Show all / Hide all |
| TC-CBA-02 | Edit: add two accounts, one flagged Show on invoice → pill; Save; reload keeps order and values |
| TC-CBA-03 | Edit: remove an account, Cancel → restored; remove + Save → gone from Payable/Receivable dropdowns |
| TC-CBA-04 | Save with an empty Bank → card opens, focus on Bank, "Choose a bank" |
| TC-CBA-05 | Keyboard only through the section (Tab order, Enter/Space toggles, focus after remove) and screen-reader names |
| TC-CBA-06 | Payable new: dropdown lists accounts with summary; save; view shows "{bank · summary} · date time" |
| TC-CBA-07 | Receivable same as TC-CBA-06 |
| TC-CBA-08 | No accounts: Payable Bank disabled with hint/link; Cash-only payable saves |
| TC-CBA-09 | Existing free-text draft: "Previously entered: KBank"; Save requires a choice; approved old documents unchanged |
| TC-CBA-10 | Document PDF Payment details unchanged (textarea + "Need to show on invoice") |
| TC-CBA-11 | Widths 1920 / 1280 / 1024 / 768 / 375: no horizontal scroll |

## Security review before handoff

| Reviewer | Source revision / changed scope | Status | Evidence / ticket IDs |
|---|---|---|---|
| `sec-auditor` | — | waived by the owner (2026-12-09 handoff) | — |
| `security-auditor` | — | waived by the owner (2026-12-09 handoff) | — |
