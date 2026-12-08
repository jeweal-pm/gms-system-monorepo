# Flow: daybook-filters (UI revision 1, pending-review)

Main user flow of the shared Daybook on the 15 document pages ([ui-spec](../apps/frontend/daybook-filters/ui-spec.md)). Defaults in [open-questions](../apps/frontend/daybook-filters/open-questions.md). SA adds service interactions without duplicating this flow.

```mermaid
flowchart TD
  A[Document page: click Daybook in the 40 px rail] --> B{Viewport >= 1280 px?}
  B -- yes --> C[Panel opens inside the Item card, table narrows]
  B -- no --> C2[Panel opens as overlay]
  C --> D[Load page 1: This month, All customers/vendors, Newest, all statuses -> rows, total, status counts]
  C2 --> D
  D --> E{Any rows?}
  E -- no --> F[No results found, filters stay]
  E -- yes --> G[List: checkbox, dot, Doc No., party, dd/mm/yy]
  G --> H[Change period / party / sort or toggle a status chip] --> I[Clear selection] --> D
  F --> H
  G --> J[Load more: next 50, selection kept]
  G --> K[Click a row: open the document]
  G --> L{PRINT grant?}
  L -- yes --> M[Tick rows or Select all loaded, max 100]
  M --> N[Footer: n selected, Clear, Print report]
  N --> O[Clear] --> G
  N --> P[Fetch print rows for selected ids]
  P --> Q{Load ok?}
  Q -- no --> R[Toast, selection kept]
  Q -- yes --> S[Browser print: Doc No., Doc date, party, status, grand total + currency]
  G --> T[Close X or rail button: panel closes, filters kept, focus to rail]
```

Open transitions (SA): list filter inputs, status counts, print read and its PRINT check.
