# Flow: receivable (UI revision 1, pending-review)

Main user flow of Account › Receivable ([ui-spec](../apps/frontend/receivable/ui-spec.md)). Mirrors the approved [payable flow](payable-flow.md) with Customer / Sale / Received. Defaults are in [open-questions](../apps/frontend/receivable/open-questions.md) (Q-RC-01…24, pending owner review). SA adds service interactions in `document/apps/backend/inventory/receivable/` without duplicating this flow.

```mermaid
flowchart TD
  A[Open Receivable] --> B{VIEW grant?}
  B -- no --> X[No-access page]
  B -- yes --> C[New document: Doc Date today, Currency = company currency read-only, methods locked]
  C --> D[Choose Customer]
  D --> E[Outstanding Receivable dialog: approved Sales of the customer, any currency, outstanding above 0, shown in company currency]
  E -- Cancel --> D
  E -- OK --> F[Rows added with Outstanding, Received 0.00, toast]
  F --> G[Type Received per row: above 0, not above Outstanding]
  G --> H[Grand Total = sum of Received, methods unlock]
  H --> I{One method?}
  I -- yes --> J[Method follows Grand Total unless typed]
  I -- no --> K[Type each amount or Fill; Add method lists unused methods only]
  J --> L{Methods = Grand Total?}
  K --> L
  L -- short --> M1[Still to split + Add d to method] --> K
  L -- over --> M2[More than the Grand Total + Use the Grand Total] --> K
  L -- yes --> N[Save]
  N --> O{Valid on server?}
  O -- outstanding changed --> P[Row error, edits kept] --> G
  O -- yes --> AP{Approval on for Receivable? inventory settings}
  AP -- no --> Q[Approved at once: Sale outstanding reduced; Edit/Delete stay available]
  AP -- yes --> DR[Draft: editable / deletable]
  DR --> SND[Send to approve: amounts re-checked and held] --> PE[Pending Approval: read-only]
  PE --> AC{Approve Center › Receivable}
  AC -- Approve --> QA[Approved: Sale outstanding reduced; locked]
  AC -- Revise --> RV[Revision requested: editable] --> G
  AC -- Reject --> RJ[Rejected: locked, amounts released]
  Q --> R{Sale outstanding = 0?}
  QA --> R
  R -- yes --> S[Sale leaves Outstanding Receivable]
  R -- no --> T[Sale stays with the remaining outstanding: partial receipt]
  Q --> U[Edit: outstanding re-checked with own amounts added back] --> G
  Q --> V[Delete: soft delete, amounts return to the Sale, no Restore]
  DR --> V2[Delete: soft delete]
  S --> SL[Sale with receivable lines cannot be edited or deleted: SALE_IN_USE]
  T --> SL
```

Open transitions (SA): hold rules (Q-RC-21), conversion of a foreign Sale without an exchange rate (Q-RC-04), Sale in-use guard across the Sale's own master consumption saga (Q-RC-10).
