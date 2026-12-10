# Error handling: company-bank-accounts (SA revision 1, pending-review)

No new error code. New field paths reuse existing codes and envelopes.

| Where | Condition | Response | UI (frontend TODO) |
|---|---|---|---|
| `companyProfile.save` | > 20 entries | 400 `VALIDATION_ERROR` `bankAccounts` / `too_many` | "You can add up to 20 bank accounts." |
| 〃 | bank code empty | `bankAccounts.N.bankCode` / `required` | "Choose a bank" (prototype text) |
| 〃 | code not in list (and not the stored code of that id) | `bankAccounts.N.bankCode` / `unknown` | "Choose a bank from the list"; reload options |
| 〃 | details > 1,000 | `bankAccounts.N.accountDetails` / `too_long` | counter / message |
| 〃 | `OTHER` with empty details | `bankAccounts.N.accountDetails` / `required` | "Enter the bank name and account details" |
| 〃 | same bank + identical details twice | `bankAccounts.N.accountDetails` / `duplicate` | "This account is already listed" |
| 〃 | same id twice / id not an active account | `bankAccounts.N.id` / `duplicate` / `invalid_reference` | treat as stale: reload prompt |
| 〃 | stale `expectedVersion` | 409 `CONFLICT` (existing) | existing conflict dialog |
| 〃 | DB unavailable | 503 `PARTNER_UNAVAILABLE` (existing) | existing toast |
| `payable.create/update` | `bankName` sent | `VALIDATION_ERROR` `payments.N.bankName` / `not_allowed` | (client bug) |
| 〃 | BANK_TRANSFER without id / invalid uuid | `payments.N.bankAccountId` / `required` / `invalid` | "Choose a bank account" |
| 〃 | account missing, or deleted and not stored on this payable | `PAYABLE_REFERENCE_INVALID` + `payments.N.bankAccountId` / `invalid_reference` | "This bank account was removed. Choose another." + refetch options |
| inventory `POST/PUT /receivable` | same three rows | `VALIDATION_ERROR` / `RECEIVABLE_REFERENCE_INVALID` with the same paths | same texts |
| 〃 | master `receivable/prepare` timeout / 5xx | existing master-unavailable mapping (503), nothing written | existing toast, retry |

Logging: events `company_profile.updated` gain `bankAccountCount` (count only). No account details,
bank labels or payment text are logged. A CHECK violation on the new constraints is a guard bug:
logged with the constraint name and mapped to 500 by the existing mappers.

Retry: reads (`options`, internal `reference`/`prepare`) use the existing client retry; writes are
never retried automatically.
