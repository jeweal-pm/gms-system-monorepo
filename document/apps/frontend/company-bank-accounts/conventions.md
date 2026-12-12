# Conventions: company-bank-accounts

- UI revision: 1 (pending-review)
- Feature code stays in the existing folders: `frontend/src/features/company-profile/**` (section, cards, pure helpers `bank-accounts.ts`) and `frontend/src/features/settlement/**` (shared Bank select for Payable and Receivable). Payable / Receivable feature folders change only their API adapters and option types. No new route.
- One summary rule: `bankAccountSummary(details)` and `bankAccountLabel(account)` live in `features/company-profile/bank-accounts.ts` and are imported by settlement; no copies.
- Form state: React Hook Form `useFieldArray({ name: "bankAccounts", keyName: "key" })`; the server `id` stays a normal field (`null` for a new row). Expand state and the "new card" highlight are component state, never form values, so toggling never marks the form dirty.
- DOM ids: `cp-bankAccounts-{index}-bank`, `-details`, `-showOnInvoice`, toggle `cp-bankAccounts-{index}-toggle`, body `cp-bankAccounts-{index}-body` (used by focus-first-error). Settlement: `{idPrefix}-BANK_TRANSFER-bankAccount`.
- Text: English UI copy exactly as listed in [ui-spec](ui-spec.md) and [form-guidelines](form-guidelines.md). Account details are plain text, rendered as text (never HTML).
- Server data in TanStack Query only (existing `companyProfile.get` / options, `payable.options`, receivable options). No new store, no localStorage.
- Tests in `frontend/test/company-profile/`, `frontend/test/settlement/`, `frontend/test/payable/`, `frontend/test/receivable/` following [automated testing](../../../workflow/automated-testing.md).
