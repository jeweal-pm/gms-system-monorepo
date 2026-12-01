# Main flow: aging-stock (UI revision 1)

Aging Stock is a read-only report (formerly the Closing Stock menu). One row per own Stock ID with its original Load date, Load no., Account, Stone code, **Aging** in days (red over 365) and the Balance Pcs / Weight / Price / Amount. No detail page in revision 1. Dashed edges are open questions. SA refines the service side in its own sequence diagram.

```mermaid
flowchart LR
  MENU[Sidebar Report › Aging Stock<br/>or Home Report card] --> LIST[Aging Stock list<br/>server-paged, default Aging desc]
  LIST -->|search, location, Load date Start → Due, sort, page| LIST
  LIST -->|tick rows| SEL[Rows ticked]
  SEL -->|Print| PRINT[Print selected rows]
  LIST -->|Print / Refresh| LIST
  LIST -->|Excel| XLS[Disabled in rev 1, Q-AG-11]
  LIST -.->|row click, Q-AG-09| NONE[No navigation in rev 1]
```

Aging start (assumption, SA decides, [handoff](../coordination/handoffs/aging-stock-sa.md)):

```mermaid
flowchart TD
  L[Load to Stock approved<br/>Load date = ref_doc_date] --> S[Aging start = Load date]
  S --> T{Stock Transfer Location<br/>moved this stock?}
  T -->|yes, new Stock ID, ADR-0060 D3| R[Aging start = transfer document date<br/>Load date column unchanged]
  T -->|no| K[Keep aging start]
  K -.-> M{Merge/Split result?<br/>Q-AG-04}
  M -.->|same location| K2[Inherit source aging start]
  M -.->|location changed| R2[Restart at the Merge/Split date]
  R --> D[Aging days = today Bangkok − aging start<br/>red when > 365]
  K --> D
  K2 --> D
  R2 --> D
```

UI: [ui-spec](../apps/frontend/aging-stock/ui-spec.md); questions: [open-questions](../apps/frontend/aging-stock/open-questions.md).
