# SA decisions: inventory / aging-stock, SA revision 1

- Feature ID / SA revision / source UI: `aging-stock` / **1** / [UI revision 1](../../../frontend/aging-stock/ui-spec.md) (**pending-review**, not approved)
- Status: **pending-review**. One owner approval covers UI revision 1 and this SA revision 1 together ([TODO](../../../../task/todo/aging-stock.md)). No backend code, migration or auth change starts before it.
- ADR: [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) (Proposed).
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: [diagram/aging-stock-flow.md](../../../../diagram/aging-stock-flow.md) (ui-spec). TODO: [task/todo/aging-stock.md](../../../../task/todo/aging-stock.md) (BE-AG-*). Handoff: [aging-stock-sa](../../../../coordination/handoffs/aging-stock-sa.md).
- Reused designs (unchanged): [inventory/stock-card](../stock-card/decisions.md) (book balance, location options, search helper, guard, envelope, strict query), [inventory/stock-value](../stock-value/decisions.md) (Price list / Last sale sources, `item_key`, decimal rules), [inventory/stock-transfer-location](../stock-transfer-location/api-contract.md) and [ADR-0060 transfer](../../../../adr/0060-stock-transfer-location-document.md) (new Stock ID per transfer), [inventory/merge-split](../merge-split/decisions.md) (new Stock IDs, inherited `ref_doc_date`).
- Inspected code (2026-12-01, branch `fix/30-11-26-ui`): `backend-api-inventory/prisma/schema.prisma` (`stock`, `stock_transfer`, `stock_transfer_line`, `merge_split`, `merge_split_source`, `merge_split_result`, `stock_adjustment`), `prisma/migrations/*` and `prisma/rollback/*` (names), `src/modules/stock/{stock,transfer,convert,adjust,card,value}.ts`, `src/modules/reports/{guard.ts,stock-card/*,stock-value/*}`, `src/app.ts` (report registration, one guard); `backend-api-auth/src/permission/catalog.ts` (group `closing-stock`), `prisma/migrations/20261123100000_stock_card_grants`, `src/trpc/auth-trpc.router.ts` (menu list line 54), `test/permission/catalog.test.ts` (43 leaves / 356 cells); `frontend/src/features/home/navigation.ts` (closing-stock link). Test fixtures that insert `inventory.stock` directly: `test/phase2/own-stock.db.integration.test.ts`, `test/stock-card/{support,stock-card.db.integration,perf.db.integration}.test.ts`, `test/stock-value/stock-value.db.integration.test.ts`.

## Answers to the SA handoff SA-AG-01…10

| ID | Decision |
|---|---|
| SA-AG-01 | Own stock only: `inventory.stock` ACTIVE with book balance (`on_hand + reserved`) pcs > 0 or weight > 0; one row per Stock ID; Memo Stock out of revision 1. **As the UI default.** |
| SA-AG-02 | Row shape in [api-contract](api-contract.md#types): the UI fields plus `lot`, `loadId` (always present, so Q-AG-10 can be switched on without a contract change), `priceRef`. Two alignments with Stock Card conventions: page key `items` (not `rows`) and **flat** stone attributes (`stoneCode`, `stone`, `shape`, … as Stock Card's `StoneAttrs`, not a nested `attrs`). |
| SA-AG-03 | **Stored** `stock.aging_start_date` + `aging_start_kind`, set by the three stock writers, backfilled once ([ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) D3/D4). Transfer: `greatest(ref_doc_date, transfer doc_date)`. Merge/Split: inherit the earliest start of same-location sources, else restart on the document date. Stock Adjustment never restarts. `agingDays` computed by PostgreSQL per request (Asia/Bangkok, start day 0, ≥ 0). Derivation was costed and rejected (recursive chain walk on every call). |
| SA-AG-04 | Balance = `on_hand + reserved`. Price **per Stock ID**: `sale_price` > 0, else the Last sale of the stone (ADR-0057 D4 probe, converted to the stock's own unit), else none. `amount = round(price x basis, 2)` in SQL. The `value.ts` probe is extracted into a shared fragment (Stock Value behaviour unchanged). The pure valuation helpers in `value.ts` are card-level and are not reused for the row math; the SQL is the engine. |
| SA-AG-05 | `q` ≤ 100 over Stock ID, stone code, stone, lot, vendor name (Stock Card's `stockMatch`) **plus** `ref_doc_no`; `location` exact (case/space-insensitive, Stock Card's `locationFilter`); `from` / `to` on `ref_doc_date`, inclusive. No aging filter. **As the UI default.** |
| SA-AG-06 | Server sort keys as requested (`aging` default `desc`; `amount` nulls last both ways; tie-break `stock_id` asc); `pageSize` 10/25/50 (default 25), `page` ≤ 200; response `{ items, total, page, pageSize, asOf }`; no totals. |
| SA-AG-07 | Sibling module `reports/aging-stock`, SQL in `modules/stock/aging.ts`, the **one shared** `ReportGuard` (2 in flight across three reports), 5 s timeout, `no-store`, codes `AGING_STOCK_BUSY` / `AGING_STOCK_TIMEOUT`. New partial index `stock_aging_idx`. PF-AG-01…04 in [testing](testing.md). |
| SA-AG-08 | ADR-0056 D12's "monthly closing-balance table in the later Closing Stock module" is withdrawn as a Closing Stock commitment; it stays only as a possible Stock Card / Stock Value scale-out with its own future ADR. A refinement note is added to ADR-0056 (ADR-0061 D10). |
| SA-AG-09 | One leaf `aging-stock` (VIEW, PRINT, EXCEL) directly in section `report`, replacing group `closing-stock`; auth migration `20261201100000_aging_stock_grants` copies the union of VIEW/PRINT/EXCEL of both old leaves; router menu renamed; catalog 42 leaves / 341 cells; user-permission contract table updated. **As the UI default.** |
| SA-AG-10 | BE-AG-001…006 written into the central TODO. |

## Aging rule worked examples

| Case | Stock rows | `aging_start_date` / kind | Load date column |
|---|---|---|---|
| Load L1 doc date 2025-01-10, stock A at Vault | A | 2025-01-10 / LOAD | 2025-01-10 |
| Transfer ST1 dated 2026-11-01 moves 2 of 5 pcs of A to Showroom | A (3 pcs) unchanged; new B (2 pcs, Showroom) | A: 2025-01-10 / LOAD; B: 2026-11-01 / TRANSFER | both 2025-01-10 |
| Transfer dated **before** the Load date (backdated) | new row | `ref_doc_date` / LOAD (start never precedes the Load date) | Load date |
| Split SP1 dated 2026-11-20 of B into C (Showroom) and D (Vault) | C, D | C inherits 2026-11-01 / TRANSFER; D restarts 2026-11-20 / MERGE_SPLIT | 2025-01-10 |
| Merge MG1 of A (Vault, 2025-01-10) and D (Vault, 2026-11-20) into E at Vault | E | 2025-01-10 / LOAD (earliest same-location start) | 2025-01-10 (oldest source) |
| Merge of A (Vault) and C (Showroom) into F at Office | F | restart on the Merge date / MERGE_SPLIT | 2025-01-10 |
| Stock Adjustment +1 pc on A | A | unchanged | unchanged |
| Edit of ST1 (re-apply, ADR-0060 D9) | B → REVERSED; new B' | B' from the edited document date | unchanged |
| Load edit of an untouched row: location Vault → Safe (correction) | A | = the (new) `ref_doc_date` / LOAD | the edited date |

## Owner questions

Approving SA revision 1 "with the defaults" accepts every default.

| ID | Question | Recommended default | Alternatives | Affects |
|---|---|---|---|---|
| SQ-AG-01 | Which date restarts aging on a Stock Transfer Location? (= Q-AG-03 second half) | The transfer's **document date** (`doc_date`, what users see on the document), never earlier than the Load date. | The apply / approval time (`applied_at`, Bangkok date); differs only when approval is ON and approval is late, or the document is backdated. | BE-AG-001 |
| SQ-AG-02 | Merge/Split with mixed locations (= Q-AG-04 detail). | Result inherits the **earliest** start among sources at the **same location** as the result; restarts on the document date only when no source shares its location. | Restart when **any** source was elsewhere; or always inherit the earliest of all sources; or always restart. | BE-AG-001 |
| SQ-AG-03 | Load edit that changes the location of an untouched Load row. | **Not a restart**: it corrects the receipt; aging stays the Load date. | Treat as a move (restart on the edit date). | BE-AG-001 |
| SQ-AG-04 | Stock Adjustment that **adds** quantity to an old stock. | **Never restarts**; the added stones take the stock's existing age. | Owner may later want an adjustment-in to be a separate Stock ID (a Stock Adjustment design change, not this report). | — |
| SQ-AG-05 | Last sale price for an unpriced Stock ID. | Same source as Stock Value (gross line price x Selling Rate, latest approved Sale of the same stone), converted to the Stock ID's own unit; shown as "Last sale". | No fallback (unpriced = "—"); or cost (`unit_cost_base`) as an inventory-at-cost report (Q-AG-06 alternative). | BE-AG-002 |
| SQ-AG-06 | Grant copy for the permission rename. | Union of **VIEW / PRINT / EXCEL** of `closing-stock-primary` and `-consignment` → `aging-stock`; other actions of the old leaves are dropped (the new leaf has only these three). Old grant rows are left in place, ignored on read. | Copy only the primary leaf's grants (consignment is out of scope). | BE-AG-005 |
| SQ-AG-07 | Response naming. | Stock Card conventions: `items`, flat stone attributes; the frontend adapter (FE-AG-005) maps them. | Keep the ui-spec's `rows` and nested `attrs` (a one-off shape for this report). | FE-AG-005 |

## Mapping to the UI questions

| UI ID | SA status |
|---|---|
| Q-AG-01 | Adopted (D9). |
| Q-AG-02 | Adopted: start day 0, `agingDays ≥ 0`, server-computed; red > 365 is a display rule. |
| Q-AG-03 | Owner 2026-12-01: the Load date column shows `agingStartDate` (restart day = transfer document date, SQ-AG-01); `loadDate` (`ref_doc_date`) stays in the row for the tooltip and the date filter. Sorting that column uses the `aging` key with the direction reversed; no contract change. Q-AG-10: Load no. links via `loadId` (already in the row). |
| Q-AG-04 | Adopted with the mixed-location rule SQ-AG-02; Stock Adjustment never restarts (SQ-AG-04). |
| Q-AG-05/06 | Adopted; Price per Stock ID (SQ-AG-05). |
| Q-AG-07/08 | Adopted; search also covers Load no. |
| Q-AG-09/10/11/13 | No backend effect (no detail route, `loadId` provided, no totals, no aging filter). |
| Q-AG-12/14 | Frontend only. |
