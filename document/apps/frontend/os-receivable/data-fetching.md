# Data fetching: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1 + SA rev 1). Updated 2026-12-03 to the **approved SA contract**, which is the source of truth: [api-contract](../../backend/inventory/os-receivable/api-contract.md) / [ADR-0063](../../../adr/0063-os-receivable-report.md). A read-only REST module in `backend-api-inventory` under `/api/inventory/v1/os-receivable`, called through `@/lib/inventory-client` with TanStack Query (C `aging-stock/api.ts`). Implementation: `frontend/src/features/os-receivable/{types,api}.ts` (FE-OR-004).

**Changed from the UI's first assumption:** there is **no `GET /summary`**. Status counts, totals, `excludedNoRate`, `asOf` and `companyCurrency` arrive in `rows.summary` (one statement, one report-guard slot per page load). Rows also carry `customerCode`, `ref` and `syncPending`; each `receivables` entry carries `truncated`.

| Data / action | Call (SA rev 1) | Cache key | Bounds / notes |
|---|---|---|---|
| Access | existing `auth.me` permissions: leaf `outstanding-receivable` (VIEW opens, PRINT prints, EXCEL shows the disabled button); `sale` VIEW / `receivable` VIEW for links | existing | UX only; the server checks `outstanding-receivable:VIEW` on every route |
| Filter options | `GET /os-receivable/options` → `OsReceivableOptions { companyCurrency: string \| null; customers: { id; code; name }[] }` (≤ 1000, name order) | `["inventory","os-receivable","options"]`, stale 60 s | failure shows "Couldn't load customers." + Retry in the popover; the list still loads |
| List page + summary | `GET /os-receivable/rows?q&customerIds&status&from&to&sort&dir&page&pageSize` → `OsReceivablePage { items: OsReceivableRow[]; total; page; pageSize; summary: OsReceivableSummary }` | `["inventory","os-receivable","rows",state]`, stale 15 s, keep previous data | `pageSize` 10 / 25 / 50; `page` ≤ 200; `q` ≤ 100; `customerIds` comma-separated ≤ 50 uuids; `status` `notSettled` (default, not sent) / `overdue` / `open` / `dueIn7Days`; ISO dates, `from ≤ to`, ≤ 366 days (a bad range is not requested; the field shows the problem); `sort` `dueDate` (default) / `docNo` / `docDate` / `customer` / `amount` / `received` / `balance`, `dir` sent with a chosen sort. `summary.counts` ignore the status filter; `summary.totals` cover the status-filtered set, rows without a rate excluded (`excludedNoRate`) |
| Receivables of Sales (expansion) | `GET /os-receivable/receivables?saleIds=a,b` → `OsReceivableHistory { items: { saleId; receivables: OsReceivableHistoryItem[]; truncated }[] }` | open set `["inventory","os-receivable","receivables","open",sortedIds]`; per Sale `["inventory","os-receivable","receivables","sale",id]`, 30 s | 1..25 ids per call; only Sales not cached in the last 30 s are requested, in chunks of 25; omitted Sales cache as empty; ≤ 100 receivables per Sale (`truncated` shows a note) |

Shapes (decimal strings, 2 dp; company currency unless named `…Doc`) — see the api-contract `Types` for the full list:

- `OsReceivableRow`: `saleId, docNo, docDate, dueDate, ref, overdueDays, status ("OPEN" | "OVERDUE"), customerId, customerCode, customerName, lineCount, firstStoneCode, extraStoneCodes, currency, rate (6 dp | null), amountDoc, receivedDoc, pendingDoc, balanceDoc, amount, balance, received, pending (null without a rate), receivableCount, syncPending`.
- `OsReceivableSummary`: `asOf, companyCurrency, counts { notSettled, overdue, open, dueIn7Days }, totals { amount, received, pending, balance }, excludedNoRate`.
- `OsReceivableHistoryItem`: `receivableId, docNo, docDate, status ("APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED"), receivedAmount, receivedAmountDoc, remark`.

Client rules:

- The client never computes balances, statuses or day counts; it formats with `formatMoney` / Decimal Setup places. The only sum is the print Total of the printed rows (exact decimal, rows without a rate excluded).
- Responses are parsed with Zod (`types.ts`): unknown keys dropped; `status` values stay open strings so a new value renders as plain text.
- Invalidation: Refresh invalidates `["inventory","os-receivable"]` (list, summary, options, open expansions). Keys sit under the inventory root, so the notification stream's `sale` / `receivable` events (`features/notifications/api.ts` invalidates `INVENTORY_QUERY_KEY`) refresh the report with no extra wiring.
- Errors map through `readDomainError`: `PERMISSION_DENIED` → no-access text; `OS_RECEIVABLE_BUSY` → "The report is busy. Try again in a moment." + Retry; `OS_RECEIVABLE_TIMEOUT` → "Took too long. Narrow the search or filters."; `VALIDATION_ERROR` → "Some filters aren't valid…"; `MASTER_UNAVAILABLE` and others → "Couldn't load O/S Receivable. Try again." + Retry.
- `customerCode` shows in the customer tooltip; `ref` is searchable only; `syncPending` is parsed but not displayed in rev 1 (no UI text approved for it).
- The Status column is not sortable: the contract has no `status` sort key (Due date ascending already lists overdue first).

## Revision 2 (SA-OR-18…25, ADR-0063 R2)

- `rows` input: `dueFrom` / `dueTo` (both or neither, sent only when valid) replace `from` / `to` (never sent); `status` ∈ `all` (default, omitted) / `notSettled` / `overdue` / `open` / `dueIn7Days` / `settled`; `notSettled` / `settled` are sent only with an applied range.
- `options` takes the applied range (`{ dueFrom, dueTo }` or nothing); query key `[..., "options", {dueFrom, dueTo} | {}]`, previous list kept while another range loads.
- Zod: row `status` stays an open string (`OPEN` / `OVERDUE` / `SETTLED`); `summary.counts` adds `all` and `settled`.
- A `VALIDATION_ERROR` with a `dueFrom` / `dueTo` field error (`required`, `before_from`, `range_too_long`) is shown as the range text under the control (`rangeFieldError`).
- Calls: `GET /api/inventory/v1/os-receivable/{rows,options}`.
