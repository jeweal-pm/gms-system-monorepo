# SA decisions: master / os-payable, SA revision 2 (revision 1 + revision 2 delta)

- Feature ID / SA revision / source UI: `os-payable` / **1** / UI revision 1 (ui-spec, written in parallel: `document/apps/frontend/os-payable/ui-spec.md`; owner: "the page is the same as O/S Receivable, only Sale documents become PU (Purchase) documents").
- Status: **approved** 2026-12-03. Approval evidence: owner request 2026-12-03 (Thai, translated): "O/S Payable — uxui write the UI spec and SA write the ADR. The page is the same as O/S Receivable, only Sale documents become PU (Purchase) documents. Frontend and backend start right after." The owner pre-authorized implementation of the written design, mirroring every accepted O/S Receivable decision (ADR-0063: SQ-OR defaults; Balance counts approved payments only) mapped to Purchase / Payable. One owner approval covers UI revision 1 and this SA revision 1 together ([TODO](../../../../task/todo/os-payable.md)).
- ADR: [ADR-0064](../../../../adr/0064-os-payable-report.md) (Accepted 2026-12-03; Revision 2 Accepted 2026-12-07).
- **SA revision 2: approved 2026-12-07** (owner chat 2026-12-07, one approval for O/S Receivable and O/S Payable: proposal "ตามแนะนำ อนุมัติ" + the settled-in-range addition; evidence quoted in ADR-0064 Revision 2). Decisions SA-OP-18…25 below supersede SA-OP-07 (doc-date range), the SQ-OR-02 adoption and the "due-date range filter" exclusion of SA-OP-17.
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: `document/diagram/os-payable-flow.md` (ui-spec owned, linked not copied).
- Mirrored design (accepted, unchanged in intent): [inventory/os-receivable](../../inventory/os-receivable/decisions.md) SA-OR-01…17, SQ-OR-01…06 and the shipped code `backend-api-inventory/src/modules/reports/os-receivable/{routes,schemas,read}.ts`, `src/modules/reports/guard.ts`.
- Reused data design (unchanged): [master/payable](../payable/decisions.md) — Purchase counters `paid_amount` / `payable_reserved_amount` (ADR-0061 D4), rate rule (D3), payable statuses (D6).
- Inspected code (2026-12-03, branch `feat/03-12-26-os-payable`, read-only): `backend-api-master/prisma/schema.prisma` (`Purchase`, `PurchaseLine`, `Payable`, `PayableLine`, `CompanyProfile`), `prisma/migrations/20261201090000_payable/migration.sql`, `src/payable/payable.service.ts` (picker rate SQL), `src/master/{router,authorization}.ts`, `src/common/{errors,persistence}.ts`, `src/database/prisma-client.ts` (pool 5), `src/trade-document/memo-outstanding.service.ts` (master report pattern, 15 s, no concurrency guard), `backend-api-auth/src/permission/catalog.ts` (leaf `outstanding-payable`), `frontend/src/features/home/navigation.ts` (slug `os-payable` → `outstanding-payable`).

## Key finding: owner service is master, not inventory

Purchase, Payable and the counters live in **`backend-api-master`, schema `partner`** (ADR-0042, ADR-0061 D1/D4). ADR-0063 rejected a master-hosted O/S Receivable because Sale lives in inventory; by the same rule (no direct reads of another service's tables — ADR-0052 owner-selected boundary note) O/S Payable must be read where Purchase lives. SA-OR-17 already recorded "O/S Payable (master, separate feature)". The design documents therefore sit under `document/apps/backend/master/os-payable/`, not `inventory/`. This narrows ADR-0052's "Account Outstanding in `backend-api-inventory`" to the receivable side; recorded in ADR-0064.

Counters: Purchase **already has** the equivalent of the Sale counters (`paid_amount` = APPROVED payables, `payable_reserved_amount` = PENDING_APPROVAL + REVISION_REQUESTED, both in the purchase currency, CHECK `paid + reserved ≤ grand_total`). No new column is needed; only one partial index (as for Sale).

## Decisions

| ID | Decision | Mirrors |
|---|---|---|
| SA-OP-01 | Owner `backend-api-master`, new read-only module `src/os-payable/` (service + schemas), tRPC router **`osPayable`** on `/api/master/trpc` (master is tRPC per ADR-0025; inventory is REST). Queries only, no write anywhere. No new service / container / package. | SA-OR-01 (transport differs) |
| SA-OP-02 | Row = one **Purchase**: `status = 'APPROVED'` (reviewed or auto-approved), `deleted_at IS NULL`, `grand_total − paid_amount > 0`. Draft / Pending / Revision / Rejected / deleted Purchases never appear. Purchase has no `provisional` flag. | SA-OR-02 |
| SA-OP-03 | **Balance = grand_total − paid_amount** (APPROVED payables only). Pending = `payable_reserved_amount` (PENDING_APPROVAL + REVISION_REQUESTED), returned as its own value, not subtracted. A Purchase leaves the report only when approved payments settle it. | SA-OR-03 / SQ-OR-01 |
| SA-OP-04 | **No `syncPending`:** Purchase has no inventory saga state (`sync_state` does not exist on `partner.purchase`); the field is dropped from the row. | SA-OR-04 (not applicable) |
| SA-OP-05 | Currency: purchase-currency values always returned; company values with the Payable rate rule (ADR-0061 D3: rate 1 when `currency_code` = company currency, else the Purchase's `exchange_rate`), half-up 2 dp: `amount`, `balance`, `pending` converted, `paid = amount − balance`. No rate → company values `null`, excluded from totals, counted in `excludedNoRate`. Company currency is read **in the same statement** from `partner.company_profile` (same schema, same service) — no master HTTP call, no cache, no `MASTER_UNAVAILABLE`. No company profile row → `companyCurrency: null` and `exchange_rate IS NULL` means rate 1. | SA-OR-05 |
| SA-OP-06 | `asOf` = `(now() AT TIME ZONE 'Asia/Bangkok')::date`; `overdueDays = asOf − due_date` (signed; `purchase.due_date` NOT NULL); `OVERDUE` when > 0 else `OPEN`. Status filter `notSettled` (default) / `overdue` / `open` / `dueIn7Days` (`overdueDays` −7…0). | SA-OR-06 |
| SA-OP-07 | *(Range part superseded by SA-OP-18.)* Filters: `q` 1..100 over Purchase doc no, ref, vendor code / name snapshots and any line `stone_code_snapshot` (`EXISTS` on `purchase_line` via `purchase_line_position_key`); `vendorIds` ≤ 50; `from` / `to` on **doc date**, inclusive, ≤ 366 days apart. | SA-OR-07 / SQ-OR-02 |
| SA-OP-08 | Sorts `dueDate` (default `asc`), `docNo`, `docDate` (default `desc`), `vendor`, `amount`, `paid`, `balance` (default `asc`); tie-break `doc_no`, `id`; company-value sorts NULLS LAST both ways. | SA-OR-08 |
| SA-OP-09 | Numbered paging 1..200 × 10 / 25 / 50 (default 25). `rows` returns `{ items, total, page, pageSize, summary }`; `summary` = `asOf`, `companyCurrency`, status `counts` (status filter not applied), `totals` and `excludedNoRate` (status filter applied). No separate summary procedure. | SA-OR-09 / SQ-OR-05 |
| SA-OP-10 | Row extras: `lineCount` (`purchase.line_count`), `firstStoneCode` + `extraStoneCodes` (distinct non-empty `purchase_line.stone_code_snapshot`), `payableCount` — computed **only for the page rows** (≤ 50 lateral probes on `purchase_line_position_key` / `payable_line_purchase_idx`). | SA-OR-10 |
| SA-OP-11 | Expansion `osPayable.payables({ purchaseIds })` (1..25): per listed Purchase its payable lines of live payables in APPROVED / PENDING_APPROVAL / REVISION_REQUESTED, ordered doc date, doc no, id, ≤ 100 per Purchase (`truncated`), with company `paidAmount` as typed, `paidAmountDoc`, `remark`. Ids that are not APPROVED live Purchases are omitted (no oracle); balance-0 Purchases still answered. One statement. | SA-OR-11 / SQ-OR-03 |
| SA-OP-12 | Options `osPayable.options()`: `companyCurrency` + vendors with ≥ 1 listed Purchase (latest Purchase snapshot code / name), ≤ 1,000, name order. | SA-OR-12 |
| SA-OP-13 | Query budget: rows = **1 statement** after the `set_config` round trip (materialized open set → counts / totals → page → page-row laterals); payables = 1; options = 1. Open predicate in the base scan, never after grouping (INV-20261029-004). | SA-OR-13 |
| SA-OP-14 | New partial index `purchase_os_payable_idx ON partner.purchase (doc_date DESC, id DESC) WHERE status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total`; master migration `20261203100000_os_payable`; rollback drops it. The existing `purchase_payable_open_idx` (vendor-leading, excludes fully reserved) cannot serve SA-OP-02. | SA-OR-14 |
| SA-OP-15 | Limits — **minimal master equivalent of the inventory report guard** (master has none today): new `src/common/report-guard.ts` in master (port of inventory `ReportGuard` + `runReport`): one process-wide instance, **2 in flight**, 250 ms wait → `503 OS_PAYABLE_BUSY` (`details.retryAfterSeconds: 2`), READ ONLY transaction, `statement_timeout` 5 s → `503 OS_PAYABLE_TIMEOUT` (`details.limitSeconds: 5`), JIT off, READ COMMITTED, transaction timeout 8 s / maxWait 2 s. `work_mem` unchanged unless PF-OP-03 shows a spill (then transaction-local 16 MB, as master's memo-outstanding). In revision 1 only O/S Payable uses it; existing master reports (memo / purchase outstanding, 15 s, uncapped) are unchanged — adopting the guard there is a separate decision. | SA-OR-15 |
| SA-OP-16 | Permission `outstanding-payable:VIEW` on every procedure (`permitted("outstanding-payable", "VIEW")`, queries → no CSRF); `MasterMenu` + `"outstanding-payable"`; `purchase:VIEW` / `payable:VIEW` do not grant it. PRINT / EXCEL are frontend gates. No auth catalog change (leaf exists, all nine actions). | SA-OR-16 / SQ-OR-06 |
| SA-OP-17 | **Not in revision 1:** Excel export (disabled), aging buckets, vendor subtotals, due-date range filter, debit notes / deposits, Purchase page "paid" panel, server print, putting existing master reports on the new guard. Not to be confused with **Purchase Outstanding** (ADR-0044, Memo Stock owed per vendor memo) — a different report and leaf. | SA-OR-17 |

## Owner questions

None open. Every SQ-OR default maps 1:1 to Purchase / Payable and is adopted under the owner's mirror instruction:

| SQ-OR | Adopted for O/S Payable |
|---|---|
| SQ-OR-01 Balance net of pending? | **No** — Balance = Amount − approved Paid; Pending shown separately (owner: "approved payments only"). |
| SQ-OR-02 Date range field | Doc date, ≤ 366 days. |
| SQ-OR-03 Expansion statuses | Approved, Pending approval, Revision requested. |
| SQ-OR-04 Foreign without rate | Listed in purchase currency, company columns empty, excluded from totals with a count. (Payable never pays such a Purchase — ADR-0061 picker excludes it — so its Paid stays 0.) |
| SQ-OR-05 One call or two | One (`rows` carries `summary`). |
| SQ-OR-06 Leaf actions | Unchanged catalog. |

Items that could not map were decided by SA without an owner question because they are technical consequences, not behaviour: SA-OP-01 (owner service / tRPC), SA-OP-04 (no saga), SA-OP-05 (no master call), SA-OP-15 (new master-local guard).

## Mapping to the owner request

| Request | Design |
|---|---|
| "Same as O/S Receivable, Sale → PU" | SA-OP-02…12 mirror SA-OR-02…12 field by field (api-contract "Mapping from O/S Receivable") |
| Purchase with balance 0 not shown | SA-OP-02/03, partial index predicate |
| Open the PU to see its Payables | SA-OP-10 (`payableCount`), SA-OP-11 (expansion with links to `payable.get` / `purchase.get`) |
| "Frontend and backend start right after" | Accepted 2026-12-03; BE-OP-001…005 in TODO order |

## Revision 2 decisions (approved 2026-12-07)

Mirror of [inventory/os-receivable](../../inventory/os-receivable/decisions.md) SA-OR-18…25 with Purchase / vendor / paid / payable names. No owner question remains.

| ID | Decision | Mirrors | Affects |
|---|---|---|---|
| SA-OP-18 | `osPayable.rows` / `osPayable.options` inputs take `dueFrom` / `dueTo` (`YYYY-MM-DD`, inclusive, `purchase.due_date`); `from` / `to` removed (`unrecognized_keys`). Both or neither (`required`), `dueTo` `before_from` / `range_too_long` (> 366 days). `options` input `{ dueFrom?, dueTo? }` strict, optional. | SA-OR-18 | BE-OP-007, FE-OP-014/015 |
| SA-OP-19 | No range → revision 1 open set. Range → `APPROVED ∧ live ∧ grand_total > 0 ∧ due_date ∈ [dueFrom, dueTo]`, open and settled (`paid_amount = grand_total`); overdue Purchases before the range not added. | SA-OR-19 | BE-OP-007 |
| SA-OP-20 | Row `status` gains `SETTLED` (precedence over OVERDUE / OPEN); settled rows: balance 0, paid = amount, pending 0, normal `payableCount` and expansion; `overdueDays` still returned. | SA-OR-20 | BE-OP-007, FE-OP-017 |
| SA-OP-21 | Status filter `all` (new default) / `notSettled` / `overdue` / `open` / `dueIn7Days` / `settled`; counts gain `all`, `settled`; totals honour the filter (`totals.paid` includes settled rows). | SA-OR-21 | BE-OP-007, FE-OP-014/016 |
| SA-OP-22 | Sorting / paging unchanged. | SA-OR-22 | — |
| SA-OP-23 | `options` with a range = vendors of open set ∪ settled Purchases due in the range; `payables` unchanged. | SA-OR-23 | BE-OP-007, FE-OP-015 |
| SA-OP-24 | 1 statement per procedure on the master `ReportGuard` (unchanged limits / codes). Range → **new** partial index `purchase_os_payable_due_idx (due_date, id) WHERE status = 'APPROVED' AND deleted_at IS NULL`; no range → `purchase_os_payable_idx`. Migration `20261207100000_os_payable_due` (+ rollback). No other schema change. | SA-OR-24 | BE-OP-006/007 |
| SA-OP-25 | Frontend as SA-OR-25; settled pill "Paid". **Infra / devops: none.** | SA-OR-25 | FE-OP-013…018 |
