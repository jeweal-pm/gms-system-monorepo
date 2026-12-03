# Flow: payable (UI revision 2, approved 2026-12-01)

Main user flow of Account › Payable ([ui-spec](../apps/frontend/payable/ui-spec.md)). All decisions are resolved ([decisions](../apps/frontend/payable/open-questions.md)). SA adds service interactions in its own bundle (`document/apps/backend/master/payable/`, SA revision 2) without duplicating this flow.

```mermaid
flowchart TD
  A[Open Payable] --> B{VIEW grant?}
  B -- no --> X[No-access page]
  B -- yes --> C[New document: Doc Date today, Currency = company currency read-only, methods locked]
  C --> D[Choose Vendor]
  D --> E[Outstanding Payable dialog: approved PU of the vendor, any currency, outstanding above 0, shown in company currency]
  E -- Cancel --> D
  E -- OK --> F[Rows added with Outstanding, Paid 0.00, toast]
  F --> G[Type Paid per row: above 0, not above Outstanding]
  G --> H[Grand Total = sum of Paid, methods unlock]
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
  O -- yes --> AP{Approval on for Payable?}
  AP -- no --> Q[Approved at once: PU outstanding reduced; Edit/Delete stay available]
  AP -- yes --> DR[Draft: editable / deletable]
  DR --> SND[Send to approve: amounts re-checked and held] --> PE[Pending Approval: read-only, amounts held]
  PE --> AC{Approve Center decision}
  AC -- Approve --> QA[Approved: PU outstanding reduced; locked]
  AC -- Revise --> RV[Revision requested: editable] --> G
  AC -- Reject --> RJ[Rejected: locked, amounts released]
  Q --> R{PU outstanding = 0?}
  QA --> R
  R -- yes --> S[PU leaves Outstanding Payable]
  R -- no --> T[PU stays with the remaining outstanding: partial payment]
  Q --> U[Edit: outstanding re-checked with own amounts added back] --> G
  Q --> V[Delete: soft delete, amounts return to PU, no Restore]
  DR --> V2[Delete: soft delete]
  S --> PL[Purchase with payable lines cannot be edited or deleted: PURCHASE_IN_USE]
  T --> PL
```

No open transitions. Hold rules (Draft holds nothing; Pending / Revision requested hold; Approved paid) and the conversion of foreign-currency purchases are defined by SA revision 2 ([api-contract](../apps/backend/master/payable/api-contract.md)).
