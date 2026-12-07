# Data fetching: daybook-filters (UI revision 1)

Status: **pending-review**. The contract is **pending SA** (designed in parallel; see [handoff](../../../coordination/handoffs/daybook-filters-sa.md)). Names below are the UI's needs; the frontend follows SA's final names.

## Existing (C)

| Use | Today |
|---|---|
| List | `<doc>.list` infinite query, input `{ limit: 50, cursor }` (`daybookInput()`), master tRPC for 9 types, inventory REST/tRPC for Load to Stock, Sale, Stock Transfer, Stock Adjustment, Merge/Split, Receivable; `staleTime` 15 s, `retryTransient` |
| Party options | Each page's header customer / vendor options query (already loaded) |
| Approval setting | `useApprovalSetting(type)` → `requireApproval` |
| Access | `useDocumentAccess(leaf)` (`view/add/edit/delete/approve`) |

## Needed (requires-sa)

| Need | Proposed shape | Bounds |
|---|---|---|
| R-1 Filtered list | Extend each `<doc>.list` input: `docDateFrom?`, `docDateTo?` (ISO date, inclusive, Asia/Bangkok), `partyId?` (types with a party), `statuses?: Status[]` (subset of the ADR-0050 set), `sort: "newest" \| "oldest"`, plus `limit` ≤ 50, `cursor`. Output adds `total` (matching count with all filters) on the first page. Deleted and (Quotation) cancelled documents stay excluded. | limit ≤ 50; one indexed query per page |
| R-2 Status counts | `statusCounts: Record<Status, number>` for period + party, **ignoring** `statuses`, on the first page of R-1 (or a sibling `<doc>.daybookCounts` query — SA's choice) | one grouped count query |
| R-3 Print rows | `<doc>.daybookPrint({ ids: string[] })` (or one shared procedure keyed by type) → `{ id, docNo, docDate, partyName \| summary, status, grandTotal: string \| null, currency: string \| null }[]` in the requested order; missing / unreadable ids omitted. Requires the type's PRINT grant (Q-DB-06). | ids ≤ 100; one query |

Query keys: keep each type's existing list key, with the filter object in the input so a filter change is a new cache entry; counts share that entry. Print rows are fetched on demand (`fetchQuery`, `staleTime` 0) and not cached across prints.

Capacity (4 GB / 2 vCPU): no new service, no polling, counts computed once per filter change, page size and print ids capped; SA confirms indexes for `(deleted_at, doc_date, party_id, status)` per table.
