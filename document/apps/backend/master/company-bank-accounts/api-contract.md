# API contract: company-bank-accounts (SA revision 1 approved 2026-12-08; revision 2 owner-directed 2026-12-10)

> **Revision 2 (owner 2026-12-10, free-text bank name):** `bankCode` / `BANK_OPTIONS` / `options.banks` and the
> `OTHER` rule are removed; every account carries a free-typed `bankName`. This file shows the rev 2 contract.

Decisions: [decisions.md](decisions.md) · ADR: [ADR-0067](../../../../adr/0067-company-bank-accounts.md) ·
TODO: [company-bank-accounts](../../../../task/todo/company-bank-accounts.md) (frontend items by ui-spec; backend BE-CBA-001…009)

All changes are additive except the BANK_TRANSFER payment input of Payable and Receivable (§4, §5).
Unchanged: `printContext.get` (ADR-0066), `companyProfile.bankDetails` / `showBankDetailsOnInvoice`,
logo REST, every other procedure.

## 1. Shared types

```ts
type CompanyBankAccount = {           // Company Profile view/edit
  id: string;                         // uuid
  position: number;                   // 1..20, array order
  bankName: string;                   // rev 2: free-typed, trimmed, 1–100 characters (stored bank_name)
  accountDetails: string;             // plain text ≤ 1,000, LF line breaks, "" allowed
  showOnInvoice: boolean;             // stored only; no print effect (SA-CBA-09)
};

type PaymentBankAccountOption = {     // Payable / Receivable picker (rev 2: no bankCode)
  id: string;
  bankName: string;                   // the stored bank_name; also the payment snapshot bankName
  accountDetails: string;
};
```

Payment snapshot `bankName` (rev 2) = the account's stored `bank_name` at save time.

## 2. Company Profile (master tRPC, existing procedures)

| Procedure | Change |
|---|---|
| `companyProfile.options` (company-profile:VIEW) | Unchanged from before this feature (rev 2: **no** `banks`; the rev 1 `banks` list is removed). |
| `companyProfile.get` (company-profile:VIEW) | `profile` (when not null) adds `bankAccounts: CompanyBankAccount[]` (active, ordered by position, ≤ 20). |
| `companyProfile.save` (company-profile:EDIT + CSRF) | Input adds optional `bankAccounts` (below). Output `profile.bankAccounts`. |
| `companyProfile.removeLogo`, `PUT /…/company-profile/logo` | Output `profile.bankAccounts` (same mapper). |
| Internal REST `GET/PUT /internal/v1/company-profile` | Same schema/mapper as tRPC (shared Zod). |

```ts
type CompanyBankAccountInput = {
  id: string | null;                  // existing active account id, or null = new
  bankName: string;                   // required; trimmed; 1–100 characters; any text (rev 2)
  accountDetails?: string;            // optional (absent → ""); plainText(1000)
  showOnInvoice: boolean;
};
// companyProfile.save input = existing fields (unchanged, incl. bankDetails/showBankDetailsOnInvoice) + expectedVersion +
bankAccounts?: CompanyBankAccountInput[];   // 0..20; order = position 1..n; absent = keep list unchanged
```

Rules (server, inside the save transaction after the version check):

- `.strict()` objects; > 20 entries → `bankAccounts` / `too_many`.
- `bankName` empty after trim (or absent) → `bankAccounts.N.bankName` / `required`; > 100 characters → `bankAccounts.N.bankName` / `too_long`. An unknown key (e.g. the rev 1 `bankCode`) → `unrecognized_keys`.
- Details > 1,000 after normalization → `bankAccounts.N.accountDetails` / `too_long`. Details are optional for every account.
- Same id twice → `bankAccounts.N.id` / `duplicate`; id not an active account → `bankAccounts.N.id` / `invalid_reference`.
- Same `bankName` (case-insensitive, after trim) and identical normalized details in two entries → `bankAccounts.N.accountDetails` / `duplicate` (second entry).
- Effects: omitted active ids soft-deleted; listed ids updated (only changed rows); `id: null` inserted (uuidV7); positions 1..n; profile `version` +1 once, `updatedBy/At` set. `expectedVersion: null` (first create) may carry `bankAccounts` (all `id: null`).
- Errors use the existing envelope (`validationException` → `VALIDATION_ERROR` 400 + `fieldErrors[]`), `CONFLICT` (stale version), `COMPANY_PROFILE_NOT_FOUND`, `PARTNER_UNAVAILABLE`.

## 3. Payable (master tRPC)

| Procedure | Change |
|---|---|
| `payable.options` (payable:VIEW) | Output adds `bankAccounts: PaymentBankAccountOption[]` (active, ordered, ≤ 20; `[]` when none). |
| `payable.create` / `payable.update` | BANK_TRANSFER payment input: `bankAccountId` replaces `bankName` (below). |
| `payable.get` / `payable.printDetail` | `payments[]` adds `bankAccountId: string \| null`, `bankAccountDetails: string \| null`; `bankName` unchanged (snapshot or legacy free text). |

```ts
| { method: "BANK_TRANSFER"; amount: Money; bankAccountId: string /* uuid */; paidAt: string; slipFileId: string | null }
```

- `bankName` sent → `payments.N.bankName` / `not_allowed`; missing id → `payments.N.bankAccountId` / `required`.
- Server, in the write transaction: one read of `partner.company_bank_account` by id. Accepted when active, or when equal to the stored BANK_TRANSFER `bank_account_id` of this payable (update only; stored snapshot kept). Otherwise `PAYABLE_REFERENCE_INVALID` with `fieldErrors: [{path: "payments.N.bankAccountId", code: "invalid_reference"}]`.
- Stored: `bank_account_id`, `bank_name` = the account's `bank_name`, `bank_account_details` = details at save time.

## 4. Receivable (inventory Hono REST + master internal)

| Operation | Change |
|---|---|
| `GET /receivable/options` (receivable:VIEW) | Output adds `bankAccounts: PaymentBankAccountOption[]` from master reference. |
| `POST /receivable`, `PUT /receivable/{id}` | BANK_TRANSFER payment input as §3 (`bankAccountId`; `bankName` → `not_allowed`). |
| `GET /receivable/{id}`, print detail | `payments[]` adds `bankAccountId`, `bankAccountDetails` (null for legacy rows). |
| master internal `GET receivable/reference` | Output adds `bankAccounts: PaymentBankAccountOption[]` (one extra indexed query in the existing `Promise.all`). |
| master internal `GET receivable/prepare?customerId=<uuid>[&bankAccountId=<uuid>]` | Optional query `bankAccountId`; output adds `bankAccount: (PaymentBankAccountOption & { active: boolean }) \| null` (null when not requested or not found; deleted rows returned with `active: false`). |

Inventory rule (before its transaction, using `prepare`): `bankAccount` null, or `active: false` and
not equal to the stored payment's `bank_account_id` (update) → `RECEIVABLE_REFERENCE_INVALID` with
`payments.N.bankAccountId` / `invalid_reference`. Stored id kept with a deleted account → stored
snapshot kept. Otherwise snapshot from `bankAccount`. Approve/reject/revise/submit unchanged.

## 5. Compatibility

- Company Profile: additive; old clients that omit `bankAccounts` keep the list unchanged.
- Payable/Receivable BANK_TRANSFER input is **breaking**: frontend, master and inventory release together (SA-CBA-11). Legacy rows: `bankAccountId: null`, `bankAccountDetails: null`, `bankName` = old text.
- Master internal API: additive output, optional query parameter; an older inventory ignores the new fields.
- No pagination needed (≤ 20 rows). No new error codes; new field paths only.
