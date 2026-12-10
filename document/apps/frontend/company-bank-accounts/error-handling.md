# Error handling: company-bank-accounts

- UI revision: 1 (pending-review). Reuses the company-profile, payable and receivable handling (C); only the additions are listed.

| Case | Where | Behaviour |
|---|---|---|
| Company Profile options fail (bank list) | card Bank select | existing `SelectField` `status="error"` with Retry; saved bank name still shown as the selected text |
| Save `VALIDATION_ERROR` on `bankAccounts.N.*` | Company Profile | field error via `formFieldFor`; card expands; focus first |
| Save `CONFLICT` | Company Profile | existing conflict dialog (one `version` covers the list) |
| Save `PERMISSION_DENIED` | Company Profile | existing toast |
| Payable/Receivable options fail | Bank select | select disabled, inline "Couldn't load bank accounts." + Retry link; Save of a Bank method blocked by the field rule |
| Options load, empty list | Bank select | empty-state hint (ui-spec, Q-CBA-11) |
| Chosen account removed meanwhile (server `payments.N.bankAccountId` unknown/inactive, SA) | Bank select | field error "Choose a bank account.", options refetched, selection cleared |
| Legacy free-text payment on edit | Bank select | "Previously entered: {text}" + required choice |

Messages are plain text; Account details are never interpreted as HTML or links.
