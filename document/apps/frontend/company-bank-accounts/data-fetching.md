# Data fetching: company-bank-accounts

- UI revision: 1 (pending-review). Every new or changed contract below is **requires-sa**; the SA bundle for `company-bank-accounts` is being written in parallel (**pending**). Names are UI proposals; the approved SA contract replaces them. Until then the UI uses typed fixtures in tests only.

| UI need | Existing contract (C) | Change requested (requires-sa) | Caching |
|---|---|---|---|
| Load the profile with accounts | `masterTrpc.companyProfile.get` → `{ profile }` | `profile.bankAccounts: { id, bankCode, bankName, details, showOnInvoice, position }[]` (active only, ordered) | existing `staleTime 30 s` |
| Bank choices for the card select | `companyProfile.options` (countries, currencies) | `banks: { code, name }[]` (fixed list, Q-CBA-03) | existing `staleTime 60 s` |
| Save | `companyProfile.save` (all fields + `expectedVersion`) | `bankAccounts: { id: string \| null, bankCode, details, showOnInvoice }[]` in list order (replace-set semantics: missing ids are removed/soft-removed), same optimistic `version` | mutation, no retry; result written to the `get` cache |
| Payable Bank dropdown | `masterTrpc.payable.options` | `bankAccounts: { id, label }[]` (or `{id, bankName, summary}`) of active accounts, gated by `payable` VIEW (Q-CBA-14) | existing `staleTime 60 s`; refetch on window focus |
| Receivable Bank dropdown | inventory `GET /receivable/options` | same field, gated by `receivable` VIEW; inventory reads master internally | same |
| Payable / Receivable save | BANK_TRANSFER `{ amount, bankName, paidAt, slipFileId }` | BANK_TRANSFER `{ amount, bankAccountId, paidAt, slipFileId }`; server writes `bankName` snapshot (Q-CBA-17) and keeps nullable `bank_account_id` (ADR-0061 D9 / ADR-0062 D11) | — |
| Payable / Receivable get | payment `bankName` | add `bankAccountId: string \| null`; `bankName` stays the display text | — |

- Mapping: `toFormValues` / `toSaveInput` in `company-profile/api.ts` add `bankAccounts` (details through `normalizePlainText`). Settlement `toPaymentRows` / payload builders map `bankAccountId`; a loaded row whose `bankAccountId` is null or not in options keeps `bankName` as `legacyText` and starts with an empty selection.
- Bounded data: ≤ 20 accounts, ≤ 1,000 chars each; no pagination needed; no polling.
- No change to `printContext` or export-print reads (owner decision D-06).
