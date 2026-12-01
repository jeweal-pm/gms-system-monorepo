# Handoff: aging-stock -> SA

- Feature ID / UI revision: `aging-stock` / UI 1 (**pending-review**, draft; not approved)
- SA revision / source UI revision: **1 (pending-review, 2026-12-01)** / 1 — bundle [inventory/aging-stock](../../apps/backend/inventory/aging-stock/decisions.md), [ADR-0061](../../adr/0061-aging-stock-report-and-stored-aging-start.md) (Proposed), BE-AG-001…006 in the [TODO](../../task/todo/aging-stock.md); SQ-AG-01…07 with defaults
- From role/scope: ui-spec (documents only)
- To role/scope / parent integration owner: SA; parent serializes shared files
- Exact TODO IDs and source documents: FE-AG-003/004/006/007/009 (contract), BE-AG rows to be written by SA in [todo/aging-stock.md](../../task/todo/aging-stock.md); [ui-spec](../../apps/frontend/aging-stock/ui-spec.md), [open-questions](../../apps/frontend/aging-stock/open-questions.md) Q-AG-01…14, [data-fetching](../../apps/frontend/aging-stock/data-fetching.md), [flow](../../diagram/aging-stock-flow.md)
- Approval status: none. SA may research now; dependent backend code waits for owner approval of UI 1 and of the SA bundle.
- Required contract / diagrams / ADRs: API contract, sequence + database diagrams, ADR (new report module or an amendment of ADR-0056/0057), auth catalog change
- Dependency ledger: no new package proposed
- Allowed paths: `document/apps/backend/inventory/aging-stock/**`, `document/adr/**` (new ADR), the BE section of the central TODO; no application code
- Integration-owned changes: `backend-api-inventory/src/app.ts`, `backend-api-inventory/prisma/**` (only if a migration is needed), `backend-api-auth/src/permission/catalog.ts`, `auth-trpc.router.ts`, `backend-api-auth/prisma/migrations/**`, `frontend/src/features/home/navigation.ts`, `document/task/index.md`. **Do not touch** the uncommitted `backend-api-auth/src/trpc/auth-trpc.csrf.ts` and its test.
- Infra / devops: none expected (no container, image, network, storage, secret or workflow change)
- Resource budget: 4 GB RAM / 2 vCPU total; server-paged, bounded, shared `ReportGuard` concurrency cap with Stock Card / Stock Value
- Resume action: SA bundle -> owner review -> backend -> frontend FE-AG-005 adapter

## Requests

| ID | Request | UI default |
|---|---|---|
| SA-AG-01 | **Scope:** which stock rows. | Own stock `inventory.stock` ACTIVE with balance > 0; one row per Stock ID; Memo Stock (consignment) out of rev 1 (Q-AG-05). |
| SA-AG-02 | **Per-row data:** `stockUuid`, `stockId`, `loadDate` (= `ref_doc_date`, original Load date, kept by transfers), `loadNo` (= `ref_doc_no`), optional `loadId`, `account` (vendor name), `stoneCode` + attributes, `location`, `agingStartDate`, `agingRestarted`, `agingDays`, `balancePcs`, `balanceWeightCt`, `priceUnit`, `price`, `priceSource`, `amount`. Shape in [data-fetching](../../apps/frontend/aging-stock/data-fetching.md). | as listed |
| SA-AG-03 | **Aging rule (owner):** when the stock's location changes (Stock Transfer Location) the aging count restarts **from that day**. UI meaning: `agingStartDate` = later of Load date and the last location-change date; `agingDays` = today (Asia/Bangkok) − start, start day 0, computed at request time (no stored counter). Since every transfer creates a new Stock ID with `transferred_from_uuid` (ADR-0060 D3), the start can be derived from the creating transfer's `doc_date`; follow the chain only if a later transfer of the same stock could keep the ID (it cannot today). Decide Merge/Split (Q-AG-04: inherit, restart only if location changed) and confirm Stock Adjustment never restarts. If derivation is too costly, propose a stored `aging_start_date` column (generated/maintained at apply) with backfill. | Q-AG-02/03/04 defaults |
| SA-AG-04 | **Balance, Price, Amount:** Balance = `on_hand + reserved` (Stock Card rule); Price per Stock ID = `sale_price` > 0 else Last sale of the stone (Stock Value rule) else none; Amount = balance weight (per ct) or pcs (per pc) x price, exact decimal in SQL; reuse `modules/stock/value.ts` helpers. | Q-AG-05/06 |
| SA-AG-05 | **Filters:** `q` (Stock ID, stone code/attributes, Load no., vendor, lot; <= 100), `location` (single, Location master name), `from`/`to` on Load date inclusive. No aging filter in rev 1 (Q-AG-13). | Q-AG-07/08 |
| SA-AG-06 | **Sort and paging:** server-side; keys `aging` (default desc), `stockId`, `loadDate`, `loadNo`, `account`, `stoneCode`, `balancePcs`, `balanceWeightCt`, `amount` (nulls last); tie-break `stockId`; pageSize 10 / 25 / 50, page <= 200; response `{rows,total,page,pageSize,asOf}`. No Total row (Q-AG-11). | as listed |
| SA-AG-07 | **Placement:** sibling module `reports/aging-stock` in `backend-api-inventory` (ADR-0056 D1 pattern), read-only, shared `ReportGuard`, 5 s timeout, `no-store`, error codes `AGING_STOCK_*`. State index needs (e.g. ACTIVE stock by `ref_doc_date`) and PF targets. | — |
| SA-AG-08 | **ADR-0056 D12** mentions a monthly closing-balance table "in the later Closing Stock module"; that menu is now Aging Stock. Record whether the remark is withdrawn or kept for a future report. | — |
| SA-AG-09 | **Permissions / menu (Q-AG-01):** replace catalog group `closing-stock` (`closing-stock-primary`, `-consignment`) by leaf `aging-stock` (VIEW, PRINT, EXCEL); idempotent grant migration copying the union of the old leaves' actions; rename the `auth-trpc.router.ts` menu entries; update the user-permission API contract and catalog count tests. | Q-AG-01 default |
| SA-AG-10 | **Backend TODO:** write BE-AG rows (migration if any, read SQL, module + registration, auth catalog + grant migration, tests + measurements, reviews) into the central TODO. | — |
