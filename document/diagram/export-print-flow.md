# Flow: export-print (UI revision 1, pending-review)

Main user flow of the shared Export / Print preview and Excel export ([ui-spec](../apps/frontend/export-print/ui-spec.md), [inventory](../apps/frontend/export-print/inventory.md)). Defaults in [open-questions](../apps/frontend/export-print/open-questions.md). SA adds service interactions (R-EP-2…5) without duplicating this flow.

```mermaid
flowchart TD
  A[User clicks Print on a document header, report toolbar, Daybook footer or setup header] --> B{PRINT grant and printable?}
  B -- no --> B1[Button hidden or disabled with reason]
  B -- yes --> C[Open Export / Print modal; settings from remembered choices or defaults]
  C --> D[Lazy load pdfmake + fonts, print context, rows for the scope]
  D --> E{Loaded?}
  E -- no --> E1[Inline error + Try again] --> D
  E -- yes --> F[Preview page 1 with 1 sample row; debounced page count]
  F --> G{Variant}
  G -- V1 document / V2 report --> H[Change COLUMNS / ROWS / INCLUDE / PAPER]
  H --> I{ROWS = all that match and not loaded?}
  I -- yes --> I1{Count within cap?}
  I1 -- no --> I2[Option disabled: narrow the filters] --> H
  I1 -- yes --> I3[Fetch all matching rows] --> F
  I -- no --> F
  G -- V3 fixed --> J[Preview only]
  F --> K[Print / Save as PDF]
  J --> K
  K --> L[Build PDF with real images]
  L --> M{Build ok?}
  M -- no --> E1
  M -- yes --> N[Hidden iframe print dialog: printer or Save as PDF]
  N --> O{Iframe print available?}
  O -- no --> P[Open PDF in a new tab; if blocked, toast with Download PDF]
  O -- yes --> Q[Dialog closes; modal closes; focus returns to Print]
  P --> Q
  C --> R[Cancel / Esc: abort fetches, close, keep remembered settings]

  X[User clicks Excel] --> Y{EXCEL grant?}
  Y -- no --> Y1[Hidden or disabled]
  Y -- yes --> Z[Lazy load write-excel-file; rows = selected, else all that match within 5,000; remembered columns]
  Z --> Z1{Within cap and loaded?}
  Z1 -- no --> Z2[Toast: too many rows / could not create]
  Z1 -- yes --> Z3[Download .xlsx; toast Exported n rows]
```

Open transitions (SA): print context read (company profile + declaration) for PRINT users, missing document print fields, report "all that match" read with count, Daybook detail lines read, EXCEL server check.
