# Flow: os-receivable (UI revision 1, pending-review)

Main user flow of Account › Account Outstanding › O/S Receivable ([ui-spec](../apps/frontend/os-receivable/ui-spec.md)). Defaults are in [open-questions](../apps/frontend/os-receivable/open-questions.md) (Q-OR-01…22, pending owner review). SA adds service interactions in `document/apps/backend/inventory/os-receivable/` without duplicating this flow. Money state comes from the Receivable flow ([receivable-flow](receivable-flow.md)).

```mermaid
flowchart TD
  A[Open O/S Receivable from the sidebar or Home] --> B{outstanding-receivable VIEW?}
  B -- no --> X[No-access card]
  B -- yes --> C[Load options, summary and page 1: approved Sales with Balance above 0, sorted by Due date ascending]
  C --> D{Any rows?}
  D -- no --> E[Empty: No sales waiting for payment]
  D -- yes --> F[Table: Document, Date, Customer, Due date, Amount, Received, Balance, Status, Total row]
  F --> G[Change search, Status, Customers or Start to Due] --> C
  F --> H[Sort a column or change page / page size] --> C
  F --> I[Expand a row: chevron or row click]
  I --> J[Load receivables of the open Sales, one batched call]
  J --> K{Any receivable?}
  K -- no --> L[No receivables yet for this sale]
  K -- yes --> M[List Approved, Pending approval, Revision requested receivables with Received amounts]
  M --> N[Open a receivable in an app tab, needs receivable VIEW]
  F --> O[Open the Sale from Document, needs sale VIEW]
  F --> P[Tick rows then Print, else Print prints the page; Excel disabled]
  F --> Q[Customize view: columns kept per browser]
  R[Elsewhere: a Receivable is approved, rejected, deleted or sent to approve] --> S[Notification or Refresh invalidates the report]
  S --> T{Sale Balance after approved receipts = 0?}
  T -- yes --> U[Sale leaves the list]
  T -- no --> V[Row shows new Received, Pending caption and Balance]
```

Open transitions (SA): Balance with or without pending receivables (Q-OR-05/06), foreign Sales without a rate (Q-OR-09), report concurrency guard and limits.

## Revision 2 note (2026-12-07)

The toolbar's date range filters the Sale **Due date** (`dueFrom` / `dueTo`, both ends required, presets This week / Next 7 days / This month / Next month in Asia/Bangkok). Without a range the flow is unchanged (open Sales only). With a range, `rows` and `options` receive it; open and fully settled Sales due in the range are listed, settled ones as "Received" with Balance "-". Status `all` is the default; `notSettled` / `settled` exist only with a range.
