# SA decisions: inventory / os-receivable, SA revision 2 (revision 1 + revision 2 delta)

- Feature ID / SA revision / source UI: `os-receivable` / **1** / [UI revision 1](../../../frontend/os-receivable/ui-spec.md) ([open-questions](../../../frontend/os-receivable/open-questions.md) Q-OR-01…22, [data-fetching](../../../frontend/os-receivable/data-fetching.md); design [source/26.png](../../../frontend/os-receivable/source/26.png))
- Status: **approved** 2026-12-03 (owner chat 2026-12-03: Q1 "approve แล้วเท่านั้น" (Balance counts approved receivables only) + "ใช้ค่าที่แนะนำทั้งหมด อนุมัติ" (all other Q-OR / SQ-OR defaults)); SQ-OR defaults are the decisions. One owner approval covers UI revision 1 and this SA revision 1 together ([TODO](../../../../task/todo/os-receivable.md)). No backend code or migration starts before it.
- ADR: [ADR-0063](../../../../adr/0063-os-receivable-report.md) (Accepted 2026-12-03; Revision 2 Accepted 2026-12-07).
- **SA revision 2: approved 2026-12-07** (owner chat 2026-12-07: proposal "ตามแนะนำ อนุมัติ" + the settled-in-range addition; evidence quoted in ADR-0063 Revision 2). Decisions SA-OR-18…25 below; they supersede SA-OR-07 (doc-date range), SQ-OR-02 and the "due-date range filter" exclusion of SA-OR-17.
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: [os-receivable-flow](../../../../diagram/os-receivable-flow.md) (ui-spec owned).
- Reused designs (unchanged): [inventory/receivable](../receivable/decisions.md) (Sale counters, rate rule, statuses), [inventory/aging-stock](../aging-stock/decisions.md) / [stock-card](../stock-card/decisions.md) (shared `ReportGuard`, `runReport`, strict query, numbered paging, `asOf` in Bangkok, `no-store`).
- Inspected code (2026-12-03, branch `feat/03-12-26-os-receivable` = origin/dev 12b82ed): `backend-api-inventory/prisma/migrations/20261119090000_sale`, `20261202090000_receivable`, `prisma/schema.prisma`; `src/modules/receivable/{read,amounts}.ts`; `src/modules/sale/{read,prepare,schemas}.ts`; `src/modules/reports/{guard.ts,aging-stock/*,stock-value/*}`; `src/platform/{master-api.ts,auth/principal.ts,errors.ts}`; `src/app.ts`; `backend-api-master/src/trade-document/memo-outstanding.service.ts`; `backend-api-auth/src/permission/catalog.ts`; `frontend/src/features/home/navigation.ts`; INV-20261029-004, INV-20261113-001.

## Decisions

| ID | Decision | UI question |
|---|---|---|
| SA-OR-01 | Owner `backend-api-inventory`, module `src/modules/reports/os-receivable/`, REST `/api/inventory/v1/os-receivable`, GET only, no write anywhere. No new service / container / package. | — |
| SA-OR-02 | Row = one **Sale**: `status = 'APPROVED'` (reviewed or auto-approved), live, `NOT provisional`, `grand_total − received_amount > 0`. Draft / Pending / Revision / Rejected Sales never appear. | Q-OR-19 adopted |
| SA-OR-03 | **Balance = grand_total − received_amount** (APPROVED receivables). Pending = `receivable_reserved_amount` (PENDING_APPROVAL + REVISION_REQUESTED), returned as its own value, not subtracted (SQ-OR-01). | Q-OR-05/06 adopted |
| SA-OR-04 | `SYNCING` Sales are listed with `syncPending: true`. | — |
| SA-OR-05 | Currency: sale-currency values always returned; company values with the Receivable rate rule (rate 1 if `currency_code` = company currency, else `exchange_rate`), half-up 2 dp: `amount`, `balance`, `pending` converted, `received = amount − balance`. No rate → company values `null`, excluded from totals, counted in `excludedNoRate`. Company currency from `MasterApi.companyCurrency()` (60 s copy) **before** the report transaction; failure with no copy → `503 MASTER_UNAVAILABLE`. | Q-OR-09 adopted |
| SA-OR-06 | `asOf` = `(now() AT TIME ZONE 'Asia/Bangkok')::date`; `overdueDays = asOf − due_date` (signed); `OVERDUE` when > 0 else `OPEN`. Status filter `notSettled` (default) / `overdue` / `open` / `dueIn7Days` (`overdueDays` −7…0). | Q-OR-07 adopted |
| SA-OR-07 | *(Range part superseded by SA-OR-18.)* Filters: `q` 1..100 over Sale doc no, ref, customer code / name snapshots and any line `stone_code` (`EXISTS` on `sale_line`, `sale_line_position_key`); `customerIds` ≤ 50; `from` / `to` on **doc date**, inclusive, ≤ 366 days apart. | Q-OR-02/03/11 adopted |
| SA-OR-08 | Sorts `dueDate` (default `asc`), `docNo`, `docDate` (default `desc`), `customer`, `amount`, `received`, `balance` (default `asc`); tie-break `doc_no`, `id`; company-value sorts NULLS LAST both ways. | Q-OR-13 adopted |
| SA-OR-09 | Numbered paging 1..200 × 10 / 25 / 50 (default 25). `rows` returns `{ items, total, page, pageSize, summary }`; `summary` = `asOf`, `companyCurrency`, status `counts` (status filter not applied), `totals` and `excludedNoRate` (status filter applied). **No separate summary route** (one statement / one guard slot per page load). | Q-OR-10 adopted; data-fetching `summary` call folded into `rows` |
| SA-OR-10 | Row extras for the design's second line and the expansion header: `lineCount` (`sale.line_count`), `firstStoneCode` + `extraStoneCodes` (distinct non-empty `sale_line.stone_code`), `receivableCount` — computed **only for the page rows** (≤ 50 lateral probes on `sale_line_position_key` / `receivable_line_sale_idx`). | Q-OR-21 adopted |
| SA-OR-11 | Expansion `GET /os-receivable/receivables?saleIds=` (1..25): per listed Sale its receivable lines of live receivables in APPROVED / PENDING_APPROVAL / REVISION_REQUESTED, ordered doc date, doc no, ≤ 100 per Sale (`truncated`), with company `receivedAmount` as typed, `receivedAmountDoc`, `remark`. Non-listed ids omitted (no oracle); balance-0 Sales still answered. One statement. | Q-OR-12/18 adopted |
| SA-OR-12 | Options `GET /os-receivable/options`: `companyCurrency` + customers with ≥ 1 listed Sale (latest Sale snapshot code / name), ≤ 1,000, name order. | Q-OR-02 adopted |
| SA-OR-13 | Query budget: rows = **1 statement** after `set_config` (materialized open set → counts / totals → page → page-row laterals); receivables = 1; options = 1. Open predicate in the base scan, never after grouping (INV-20261029-004). | — |
| SA-OR-14 | New partial index `sale_os_receivable_idx (doc_date DESC, id DESC) WHERE status='APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount < grand_total`; migration `20261203090000_os_receivable`; rollback drops it. | — |
| SA-OR-15 | Limits: the one shared `ReportGuard` (Stock Card, Stock Value, Aging Stock, O/S Receivable: 2 in flight together), `OS_RECEIVABLE_CODES` `{busy: "OS_RECEIVABLE_BUSY", timeout: "OS_RECEIVABLE_TIMEOUT"}`, 5 s statement timeout, JIT off, READ ONLY; `work_mem` unchanged unless PF-OR-03 shows a spill (then a transaction-local 16 MB option on `runReport`, as master's INV-20261029-004 pass). | — |
| SA-OR-16 | Permission `outstanding-receivable:VIEW` on every route; inventory `Menu` + `outstanding-receivable`; 403 code `PERMISSION_DENIED` (platform). PRINT / EXCEL are frontend gates. No auth change. | Q-OR-20 adopted |
| SA-OR-17 | **Not in revision 1:** Excel export (disabled), aging buckets, customer subtotals, a due-date range filter, O/S Payable (master, separate feature), credit notes / deposits, Sale page "received" panel, server print. | Q-OR-16 adopted |

## Owner questions

Approving SA revision 1 "with the defaults" accepts every default. All defaults equal the UI revision 1 defaults.

| ID | Question | Recommended default | Alternatives | Affects |
|---|---|---|---|---|
| SQ-OR-01 (= Q-OR-05/06) | Does money on a receivable **waiting for approval** reduce the Balance? | **No.** Balance = Amount − approved Received; Pending shown separately ("+ x pending", expansion). A Sale leaves the report when approved receipts settle it. Needs the new partial index. | Yes: Balance = Amount − Received − Pending (= Receivable picker / Sale `outstandingAmount`); reuses `sale_receivable_open_idx`, **no migration**; a fully pending Sale disappears until rejected. | BE-OR-001/003 |
| SQ-OR-02 (= Q-OR-11) | Date range filters which date? | **Doc date**, ≤ 366 days. | Due date (additive `dateField` parameter later). | BE-OR-003 |
| SQ-OR-03 (= Q-OR-18) | Which receivables in the expansion? | **Approved, Pending approval, Revision requested.** | Also Drafts (greyed, "not counted"). | BE-OR-003 |
| SQ-OR-04 (= Q-OR-09) | Foreign Sale without a rate (only if saved before a company currency existed). | Listed in sale currency, company columns empty, **excluded from totals** with a count. | Hide it; or treat rate 1. | BE-OR-003 |
| SQ-OR-05 | Status counts and totals: one call or two? | **One** (`rows` carries `summary`). | Separate `GET /summary` as the UI assumed (two report slots per page load; busier with 4 reports sharing 2 slots). | FE-OR-004 |
| SQ-OR-06 (= Q-OR-20) | Permission leaf actions. | **Unchanged** catalog (`outstanding-receivable` keeps all nine; VIEW / PRINT / EXCEL used). | Narrow to VIEW / PRINT / EXCEL like Aging Stock (auth catalog + tests). | none |

## Mapping to the owner request

| Request | Design |
|---|---|
| "Document = a Sale that still has an amount to be received" | SA-OR-02 |
| "When the balance is 0 it is not shown" | SA-OR-02/03, partial index predicate |
| "Open the Sale's details to see how many Receivables were made" | SA-OR-10 (`receivableCount`), SA-OR-11 (expansion list with links) |
| Design columns, Total row, 25 per page | api-contract `OsReceivableRow`, `summary.totals`, paging |

## Revision 2 decisions (approved 2026-12-07)

Owner intent (approved): range on **Due date** ("who do I collect from in this period"), presets, strict range (no automatic overdue inclusion), default empty, print "Due: dd/mm/yy – dd/mm/yy", and **settled Sales visible only when a range is selected and their due date is inside it**. The rows below are SA defaults inside that intent; no owner question remains.

| ID | Decision | Affects |
|---|---|---|
| SA-OR-18 | `rows` / `options` take `dueFrom` / `dueTo` (`YYYY-MM-DD`, inclusive, `sale.due_date`); `from` / `to` removed (strict → `unrecognized_keys`). Both or neither (`required` on the missing side), `dueTo` `before_from` / `range_too_long` (> 366 days). No backwards-compatible alias: the frontend is the only consumer and ships together. | BE-OR-007, FE-OR-013/014 |
| SA-OR-19 | Row set: no range → revision 1 open set (SA-OR-02) unchanged. Range → `APPROVED ∧ live ∧ NOT provisional ∧ grand_total > 0 ∧ due_date ∈ [dueFrom, dueTo]`, open **and** settled (`received_amount = grand_total`). Overdue Sales due before `dueFrom` are not added. | BE-OR-007 |
| SA-OR-20 | Row `status` gains `SETTLED` (balance 0, approved receipts only) — takes precedence over OVERDUE / OPEN; `overdueDays` still returned. Settled rows: balance 0, received = amount, pending 0 (CHECK `received + reserved ≤ grand_total`), normal `receivableCount` / `syncPending` / expansion. | BE-OR-007, FE-OR-016 |
| SA-OR-21 | Status filter `all` (**new default**) / `notSettled` / `overdue` / `open` / `dueIn7Days` / `settled` (new). `overdue` / `open` / `dueIn7Days` cover balance > 0 rows only. Without a range `all` = `notSettled` and `settled` = ∅ (revision 1 behaviour unchanged). `counts` gains `all`, `settled` (status filter not applied); totals / `excludedNoRate` honour the filter (settled rows add amount + received, 0 balance, 0 pending). | BE-OR-007, FE-OR-013/015 |
| SA-OR-22 | Sorting / paging unchanged (default due date asc; settled rows interleave by due date). | — |
| SA-OR-23 | `options` with a range: customers of open set ∪ settled Sales due in the range (superset; never drops a revision 1 customer). `receivables` route unchanged (already answers settled APPROVED Sales). | BE-OR-007, FE-OR-014 |
| SA-OR-24 | Query plan: still 1 statement per route on the shared guard, 5 s, JIT off, same codes. Range → base scan on **new** partial index `sale_os_receivable_due_idx (due_date, id) WHERE status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional` (bounded ≤ 367 days); no range → `sale_os_receivable_idx`. Options with a range = `UNION` of the two bounded scans, then `DISTINCT ON (customer_id)`. Migration `20261207090000_os_receivable_due` (+ rollback `DROP INDEX`). No other schema change. | BE-OR-006/007 |
| SA-OR-25 | Frontend (UI delta, ADR-0063 R2-D8): label `Due from → Due to`; presets This week (Mon–Sun, Asia/Bangkok), Next 7 days (today → today + 7 = `dueIn7Days` window), This month, Next month; default empty; range sent only when both ends are valid; Status default `all` labelled "Not settled" without a range / "All in range" with one, extra options "Not settled" and "Settled" only with a range, cleared range resets them; `SETTLED` pill "Received", balance "-", no due caption; URL `dueFrom` / `dueTo`; print "Due: dd/mm/yy – dd/mm/yy". **Infra / devops: none.** | FE-OR-012…017 |
