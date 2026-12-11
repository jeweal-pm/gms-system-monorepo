# Form guidelines: company-bank-accounts

- UI revision: 1 (pending-review). Validation timing follows company-profile (`mode: "onTouched"`: first check on blur, then on change; everything on Save). Limits marked **SA** are confirmed by the parallel SA bundle.

## Company Profile — `bankAccounts[]`

| Field | Rule | Message | Prov. |
|---|---|---|---|
| list | 0–20 items (Q-CBA-05) | (Add hidden at 20) | A, SA |
| `bank` | required, one of the server bank list codes | "Choose a bank" (prototype text) | P, SA |
| `details` | optional; LF line breaks, trailing whitespace trimmed (`normalizePlainText`); ≤ 1,000 chars (Q-CBA-04) | "Account details must be 1,000 characters or fewer" | A, SA |
| `showOnInvoice` | boolean, default false; stored only (D-06) | — | P |
| duplicate | identical `bank` + normalized `details` in two cards (Q-CBA-06) | on the later card's details: "This bank account is already listed." | A, SA |
| unknown bank (server) | `bankAccounts.N.bank` `unknown` | "Choose a value from the list" (existing mapping) | C |

- Zod: extend `companyProfileSchema` with `bankAccounts: z.array(bankAccountSchema).max(20)` plus a `superRefine` for duplicates that reports on `bankAccounts.N.details`.
- `COMPANY_PROFILE_FIELD_ORDER`: insert the bank-account controls after `currencyCode` and before `bankDetails`; `focusFirstError` expands the card, then focuses `cp-bankAccounts-{i}-bank` or `-details`.
- `formFieldFor` maps server paths `bankAccounts.N.bank|details` to those fields.
- Dirty: add / remove / any field change. Cancel and the discard dialog restore the saved list.
- No field is required when the list is empty; the section is optional as a whole.

## Payable / Receivable — Bank method

| Field | Rule | Message |
|---|---|---|
| `bankAccountId` | required on a BANK_TRANSFER payment with amount > 0; must be in the current options | "Choose a bank account." |
| legacy / removed value | not selectable; select empty | "Choose a bank account." with "Previously entered: {text}" shown |

- `PaymentRow.bankName: string` becomes `bankAccountId: string` (form) plus a read-only `bankName` snapshot for display; `PAYMENT_MESSAGES.bank` changes text; `bankLong` and `BANK_MAX` are removed from the form rules (kept only if SA keeps a text input elsewhere).
- Server error `payments.N.bankAccountId` `unknown`/`inactive` (SA) → same message on the field, options refetched.
