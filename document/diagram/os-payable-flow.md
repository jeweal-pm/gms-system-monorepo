# Flow: os-payable (UI revision 1, approved 2026-12-03)

Main user flow of Account › Account Outstanding › O/S Payable ([ui-spec](../apps/frontend/os-payable/ui-spec.md)); mirror of [os-receivable-flow](os-receivable-flow.md) with Sale → Purchase and Receivable → Payable. Decisions in [open-questions](../apps/frontend/os-payable/open-questions.md) (Q-OP-01…24, adopted). SA adds service interactions in `document/apps/backend/inventory/os-payable/` without duplicating this flow. Money state comes from the Payable flow ([payable-flow](payable-flow.md)).

```mermaid
flowchart TD
  A[Open O/S Payable from the sidebar or Home] --> B{outstanding-payable VIEW?}
  B -- no --> X[No-access card]
  B -- yes --> C[Load vendor options and page 1 with summary: approved Purchases with Balance above 0, sorted by Due date ascending]
  C --> D{Any rows?}
  D -- no --> E[Empty: No purchases waiting for payment]
  D -- yes --> F[Table: Document, Date, Vendor, Due date, Amount, Paid, Balance, Status, Total row]
  F --> G[Change search, Status, Vendors or Start to Due] --> C
  F --> H[Sort a column or change page / page size] --> C
  F --> I[Expand a row: chevron or row click]
  I --> J[Load payables of the open Purchases, one batched call]
  J --> K{Any payable?}
  K -- no --> L[No payables yet for this purchase]
  K -- yes --> M[Child rows: Approved, Pending approval, Revision requested payables with Paid amounts]
  M --> N[Open a payable in an app tab, needs payable VIEW]
  F --> O[Open the Purchase from Document, needs purchase VIEW]
  F --> P[Tick rows then Print, else Print prints the page; Excel disabled]
  F --> Q[Customize view: columns kept per browser]
  R[Elsewhere: a Payable is sent to approve, approved, rejected, revised or deleted; a Purchase changes] --> S[payable / purchase notification or Refresh invalidates the report]
  S --> T{Purchase Balance after approved payments = 0?}
  T -- yes --> U[Purchase leaves the list]
  T -- no --> V[Row shows new Paid, Pending caption and Balance]
```

Open transitions (SA): how the report reads Purchase / Payable data held by `backend-api-master` (Q-OP-23); report guard, limits and error codes.

## Revision 2 note (2026-12-07)

The toolbar's date range filters the Purchase **Due date** (`dueFrom` / `dueTo`, both ends required, presets This week / Next 7 days / This month / Next month in Asia/Bangkok). Without a range the flow is unchanged (open Purchases only). With a range, `rows` and `options` receive it; open and fully settled Purchases due in the range are listed, settled ones as "Paid" with Balance "-". Status `all` is the default; `notSettled` / `settled` exist only with a range.
