# Main flow: company-bank-accounts

- UI revision: 1 (pending-review), [ui-spec](../apps/frontend/company-bank-accounts/ui-spec.md). Service interactions are refined by the SA bundle (pending); this file is the user flow only. Unknown transitions are marked with their open question.

```mermaid
flowchart TD
  A[Setup › Company Profile] -->|company-profile:VIEW| B[View mode: Select Bank cards collapsed]
  B -->|Show / Hide, Show all / Hide all| B
  B -->|Edit, needs company-profile:EDIT| C[Edit mode]
  C -->|+ Add another bank account| D[New card open, focus Bank]
  D --> C
  C -->|Trash| E[Card removed, pending until Save]
  E --> C
  C -->|Cancel| F{Unsaved changes?}
  F -->|yes| G[Discard dialog] -->|Discard| B
  F -->|no| B
  C -->|Save| H{Valid? bank required, details ≤ 1,000, no duplicate, ≤ 20}
  H -->|no| I[Invalid cards open, focus first error] --> C
  H -->|yes| J[companyProfile.save incl. bankAccounts, requires-sa]
  J -->|ok| B
  J -->|CONFLICT| K[Reload dialog]

  P[Payable / Receivable, Bank / Mobile Transfer method] --> Q{Company accounts loaded}
  Q -->|none| R[Select disabled + hint to Company Profile, Q-CBA-11]
  Q -->|one| S[Preselected, Q-CBA-09]
  Q -->|many| T[User chooses account]
  S --> U[Save sends bankAccountId; server stores snapshot, Q-CBA-17]
  T --> U
  V[Existing draft with free-text bank] --> W[Previously entered: text; must choose, Q-CBA-10] --> T
  X[Read-only / approved document, preview, PDF] --> Y[Stored bank text unchanged]
```

Company Bank Details textarea, "Need to show on invoice" and PDF Payment details are outside this flow and unchanged (owner decision 2026-12-08, ui-spec D-06).
