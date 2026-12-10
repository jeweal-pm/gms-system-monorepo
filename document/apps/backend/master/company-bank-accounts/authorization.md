# Authorization: company-bank-accounts (SA revision 1, pending-review)

No new catalog leaf, action, auth migration or `MasterMenu` value. Live per-request authorization,
license and CSRF order as every master router (ADR-0031); inventory uses its existing principal +
grant check (ADR-0052/0062).

| Operation | Grant | CSRF | Exposes |
|---|---|---|---|
| `companyProfile.get`, `companyProfile.options` | `company-profile:VIEW` | — | all active accounts incl. `showOnInvoice`; bank list |
| `companyProfile.save` (incl. `bankAccounts`) | `company-profile:EDIT` | yes | — |
| `companyProfile.removeLogo`, logo PUT | `company-profile:EDIT` (unchanged) | yes | profile incl. `bankAccounts` |
| `payable.options` | `payable:VIEW` (unchanged) | — | active accounts: id, bankCode, bankName, accountDetails |
| `payable.create` / `update` with `bankAccountId` | `payable:ADD` / `payable:EDIT` (unchanged) | yes | — |
| `payable.get` / `printDetail` | unchanged (`VIEW` or approver of a pending payable; print rules) | — | payment snapshot |
| inventory `GET /receivable/options` | `receivable:VIEW` (unchanged) | — | active accounts as above |
| inventory `POST` / `PUT /receivable` | `receivable:ADD` / `EDIT` (unchanged) | yes | — |
| master internal `receivable/reference`, `receivable/prepare` | inventory service token (unchanged guard) | n/a | as above; prepare also returns `active` for one id |

Decision (Q-CBA-SA-04 default): Payable/Receivable VIEW is enough to see the company's own account
details in the picker; it does not grant Company Profile VIEW. `showOnInvoice`, creator/updater ids
and deleted accounts are not returned to Payable/Receivable callers.

Security notes: account details are plain text, rendered as text (never HTML), ≤ 1,000 characters,
and never logged (logs carry ids, counts and versions only). The client never supplies the bank
label or snapshot — the server derives them from the id. An id of a deleted account is accepted only
when already stored on that document, so a user cannot revive a removed account. Ids are UUIDs;
a probe for unknown ids only yields `invalid_reference`.
