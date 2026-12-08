# Data fetching: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **Implemented (FE-OP-004, 2026-12-03) against SA rev 1** ([api-contract](../../backend/master/os-payable/api-contract.md)): master tRPC `osPayable.options()`, `osPayable.rows(OsPayableQuery)` (JSON-array `vendorIds`), `osPayable.payables({ purchaseIds: string[] })` via the typed `masterTrpc` client inside TanStack `useQuery`; keys `["master","os-payable","options" | "rows" | "payables",…]`; no `syncPending`; errors from `data.domainCode` (`OS_PAYABLE_BUSY` retried after `data.details.retryAfterSeconds`, `OS_PAYABLE_TIMEOUT` not auto-retried, no `MASTER_UNAVAILABLE`); `payable` / `purchase` notifications invalidate `["master","os-payable"]`. The REST / `["inventory",…]` wording below is the superseded pre-SA assumption. **UI assumption until SA rev 1 is written**: the SA contract (`document/apps/backend/inventory/os-payable/api-contract.md` + ADR-0064) is the source of truth and wins on any difference; frontend updates this file to the SA names when it implements FE-OP-004. Shapes mirror the approved [O/S Receivable data-fetching](../os-receivable/data-fetching.md) with Sale → Purchase, customer → vendor, receivable → payable, received → paid. Data path per [Q-OP-23](open-questions.md): read-only REST under `/api/inventory/v1/os-payable` via `@/lib/inventory-client` and TanStack Query; implementation `frontend/src/features/os-payable/{types,api}.ts` (FE-OP-004).

As in O/S Receivable there is **no `GET /summary`**: counts, totals, `excludedNoRate`, `asOf`, `companyCurrency` arrive in `rows.summary`.

| Data / action | Call (assumed) | Cache key | Bounds / notes |
|---|---|---|---|
| Access | `auth.me` permissions: leaf `outstanding-payable` (VIEW opens, PRINT prints, EXCEL shows the disabled button); `purchase` VIEW / `payable` VIEW for links | existing | UX only; the server checks `outstanding-payable:VIEW` on every route |
| Filter options | `GET /os-payable/options` → `OsPayableOptions { companyCurrency: string \| null; vendors: { id; code; name }[] }` (≤ 1000, name order) | `["inventory","os-payable","options"]`, stale 60 s | failure "Couldn't load vendors." + Retry in the popover; list still loads |
| List page + summary | `GET /os-payable/rows?q&vendorIds&status&from&to&sort&dir&page&pageSize` → `OsPayablePage { items: OsPayableRow[]; total; page; pageSize; summary: OsPayableSummary }` | `["inventory","os-payable","rows",state]`, stale 15 s, keep previous data | `pageSize` 10/25/50; `page` ≤ 200; `q` ≤ 100; `vendorIds` ≤ 50 uuids; `status` `notSettled` (default, not sent) / `overdue` / `open` / `dueIn7Days`; ISO dates, `from ≤ to`, ≤ 366 days (not requested when invalid); `sort` `dueDate` (default) / `docNo` / `docDate` / `vendor` / `amount` / `paid` / `balance`, `dir` with a chosen sort. `summary.counts` ignore the status filter; `summary.totals` cover the status-filtered set, rows without a rate excluded |
| Payables of Purchases (expansion) | `GET /os-payable/payables?purchaseIds=a,b` → `OsPayableHistory { items: { purchaseId; payables: OsPayableHistoryItem[]; truncated }[] }` | open set `["inventory","os-payable","payables","open",sortedIds]`; per Purchase `["inventory","os-payable","payables","purchase",id]`, 30 s | 1..25 ids per call; only Purchases not cached in the last 30 s are requested, chunks of 25; omitted ids cache as empty; ≤ 100 payables per Purchase (`truncated`) |

Shapes (decimal strings, 2 dp; company currency unless named `…Doc`):

- `OsPayableRow`: `purchaseId, docNo, docDate, dueDate, ref, overdueDays, status ("OPEN" | "OVERDUE"), vendorId, vendorCode, vendorName, lineCount, firstStoneCode, extraStoneCodes, currency, rate (6 dp | null), amountDoc, paidDoc, pendingDoc, balanceDoc, amount, paid, pending, balance (null without a rate), payableCount, syncPending (optional)`.
- `OsPayableSummary`: `asOf, companyCurrency, counts { notSettled, overdue, open, dueIn7Days }, totals { amount, paid, pending, balance }, excludedNoRate`.
- `OsPayableHistoryItem`: `payableId, docNo, docDate, status ("APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED"), paidAmount, paidAmountDoc, remark`.

Field mapping to the source: `amountDoc` = `purchase.grand_total`; `paidDoc` = `purchase.paid_amount`; `pendingDoc` = `purchase.payable_reserved_amount`; `balanceDoc` = `grand_total − paid_amount`; company values × `exchange_rate` (NULL = company currency) half-up 2 dp; `paidAmount` / `paidAmountDoc` / `remark` = `payable_line` columns (ADR-0061 D3/D4/D8).

Client rules:

- The client never computes balances, statuses or day counts; it formats with `formatMoney` / Decimal Setup places. The only sum is the print Total of printed rows (exact decimal, rows without a rate excluded).
- Zod parsing (`types.ts`): unknown keys dropped; status values stay open strings.
- Invalidation: Refresh invalidates `["inventory","os-payable"]`. Notifications: `payable` and `purchase` events also invalidate `["inventory","os-payable"]` (Q-OP-24, FE-OP-010) — unlike O/S Receivable this is **not** automatic, because those events refresh master keys only.
- Errors via `readDomainError`: `PERMISSION_DENIED` → no-access text; `OS_PAYABLE_BUSY` → "The report is busy. Try again in a moment." + Retry; `OS_PAYABLE_TIMEOUT` → "Took too long. Narrow the search or filters."; `VALIDATION_ERROR` → "Some filters aren't valid…"; `MASTER_UNAVAILABLE` and others → "Couldn't load O/S Payable. Try again." + Retry. Exact codes per SA.
- `vendorCode` in the vendor tooltip; `ref` searchable only; `syncPending` parsed, not displayed.
- If SA chooses the master tRPC path (Q-OP-23 alternative), keys become the tRPC keys of that router and the notification rule targets them; field names stay as above.

## Revision 2 (SA-OP-18…25, ADR-0064 R2)

- `rows` input: `dueFrom` / `dueTo` (both or neither, sent only when valid) replace `from` / `to` (never sent); `status` ∈ `all` (default, omitted) / `notSettled` / `overdue` / `open` / `dueIn7Days` / `settled`; `notSettled` / `settled` are sent only with an applied range.
- `options` takes the applied range (`{ dueFrom, dueTo }` or nothing); query key `[..., "options", {dueFrom, dueTo} | {}]`, previous list kept while another range loads.
- Zod: row `status` stays an open string (`OPEN` / `OVERDUE` / `SETTLED`); `summary.counts` adds `all` and `settled`.
- A `VALIDATION_ERROR` with a `dueFrom` / `dueTo` field error (`required`, `before_from`, `range_too_long`) is shown as the range text under the control (`rangeFieldError`).
- Calls: master tRPC `osPayable.{rows,options}`.
