# SA decisions: inventory / sale, SA revision 1

- Feature ID / SA revision / source UI: `sale` / **1** / [UI revision 1](../../../frontend/sale/ui-spec.md) (approved 2026-11-18) with the defaults of Q-SL-01…16
- Status: **approved** 2026-11-18 — owner "อนุมัติทั้งสอง" in chat, 2026-11-18 (UI rev 1 + SA rev 1 / ADR-0054; Q-SL-01…16 and SQ-SL-01…04 take their defaults; Sale in backend-api-inventory).
- Approval evidence: none. Owner request 2026-11-17 ("sa uxui เขียน adr และ ui spec หน้า sale …") authorizes design only.
- ADR: [ADR-0054](../../../../adr/0054-sale-document.md) (Accepted), SA questions SQ-SL-01…04 there.
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: [diagram/sale-flow.md](../../../../diagram/sale-flow.md). TODO: [task/todo/sale.md](../../../../task/todo/sale.md) (BE-SL-*, INF-SL-001, DO-SL-001). Handoff answered: [sale-sa](../../../../coordination/handoffs/sale-sa.md) SA-SL-01…12.
- Reused designs: [inventory/load-to-stock SA rev 1](../load-to-stock/decisions.md) (saga, numbering, approval, notifications, photos — approved 2026-11-17), [master/reserve](../../master/reserve/decisions.md), [master/purchase](../../master/purchase/decisions.md) (Sold group), [master/memo-out-return](../../master/memo-out-return/decisions.md) (picking lines of another approved document, same customer + currency).
- Inspected code (2026-11-18): `backend-api-inventory/{prisma/schema.prisma, src/app.ts, src/platform/sync/saga.ts, src/platform/master-api.ts, src/platform/approval/settings.ts}`, `backend-api-master/{prisma/schema.prisma (MemoStock, Reserve, ReserveLine, ReserveCharge), src/trade-document/{memo-stock.service.ts, customer-stock-document.ts, reserve.service.ts, source-lock.ts, memo-receive.service.ts}, src/inventory-internal/*, src/approval-setting/approval-types.ts, src/master/{authorization.ts, router.ts}}`, `docker/nginx/gms-dev.conf`, `backend-api-auth/src/permission/catalog.ts`.

## Answers to the handoff (SA-SL-01…12)

| ID | Decision |
|---|---|
| SA-SL-01 | **Placement: `backend-api-inventory`, module `src/modules/sale/`** (ADR-0054 D1). ADR-0052 D1 is followed, not amended. Master alternative costed in ADR-0054 and offered as SQ-SL-01. Cost comparison below. |
| SA-SL-02 | Tables `inventory.sale`, `sale_line`, `sale_charge`, `sale_line_photo`, `sale_sync_op` ([database-diagram](database-diagram.md)); REST `GET /sale/options`, `/sale/next-number`, `/sale`, `/sale/{id}` ([api-contract](api-contract.md)). Master: `MasterMenu` `sale`; `currency.options` and `memoStock.list` accept `sale:VIEW`. Document Setup key `sale` via the internal numbering call; "used" marking through `external_used_at` (existing). Auth leaf `sale` exists (no catalog change). |
| SA-SL-03 | Lines `RESERVE` (names `reserveLineId`) or `STOCK` (names `memoStockId`); unique per reference per document; pcs or weight > 0, each ≤ cap (open for RESERVE, pending for STOCK, plus this sale's own applied quantity on an auto-approved edit); Sale Price > 0; item fields copied from master at Save; field-addressed errors `lines.N.pcs|weightCt` `exceeds_open` / `exceeds_pending`, `SALE_REFERENCE_INVALID` with `lines.N.reference`. |
| SA-SL-04 | `reserve_line.sold_pcs/sold_weight_ct`; picker = open lines (`memo_stock_id IS NOT NULL AND (sold_pcs < pcs OR sold_weight_ct < weight_ct)`) of APPROVED, not-deleted Reserves of the customer in the currency, oldest Reserve first, keyset ≤ 50, search + Reserve date range, partial indexes. Consumption at apply: Reserve line sold += q, Memo Stock reserved → sold. Reserve stays APPROVED; detail shows sold per line (SQ-SL-04); Reserve becomes "used". Memo Out holds are never consumed. |
| SA-SL-05 | Memo Stock `pending → sold` with the `takeFromMemoStock` lock/guard family (new `sold` bucket). Effects confirmed: Purchase Sold group (`sold − purchased`), Memo Outstanding › Vendor Sold column (and Reserve column drops for From Reserve), Purchase Outstanding unchanged until purchased, Memo Outstanding › Customer unaffected. |
| SA-SL-06 | Own stock = phase 2 with prerequisites (ADR-0054 D11): stock/available read, Sale UI rev 2, SA rev 2; local `on_hand → sold` in tx0, price from Load Sale Price ÷ Selling Rate. FE-SL-012 / BE phase 2 stay blocked. |
| SA-SL-07 | ADR-0050 flow, approval type `sale` in `inventory.approval_setting` (default ON); stock moves only when applied; short → `409 SALE_SOURCE_SHORT` with line fields, nothing changes; edit-until-used for auto-approved sales (SQ-SL-02); Restore → DRAFT (SQ-SL-03); notifications per ADR-0049 in the inventory feed. |
| SA-SL-08 | Inventory Approve Center registers `sale` (summary count, pending list with party = customer, qty, value; preview = `GET /sale/{id}`). Frontend registry entry: `lineTable` = Sale item table, party customer, per-line source caption. |
| SA-SL-09 | Own line photos: `sale_line_photo` + `inventory.stored_file`, scope `files/sale/` via `@gms/storage`, permanent retention, nginx location (INF-SL-001). |
| SA-SL-10 | REST contract with `SALE_*` codes, CSRF on every mutation, all bounds ([api-contract](api-contract.md), [error-handling](error-handling.md)). |
| SA-SL-11 | [sequence-diagram](sequence-diagram.md) (save, approve with both sources, short, concurrent approvals, auto-approved save/edit/delete, unknown outcome, picker) and [database-diagram](database-diagram.md). |
| SA-SL-12 | Out of scope confirmed, no reserved columns: Receivable/payment (Account Outstanding module will read `sale` locally later), Sale Person (a later nullable column is cheap to add then), print/invoice, sale from Memo Out (a third source value later), reversal of approval-ON sales. `sale_line.source` CHECK is widened by those later revisions. |

## Placement cost comparison (SA-SL-01)

| Aspect | Inventory (chosen) | Master (alternative) |
|---|---|---|
| Owner boundary | as selected (ADR-0052 D1, Q-LS-36) | amends ADR-0052 D1 |
| Phase-1 stock moves | 1 idempotent master call per apply + local saga (driver exists) | 1 local transaction |
| Document engine | new Hono module: totals, party snapshot, approval, soft delete, photos (Load to Stock patterns; totals ported with parity tests) | reuses `CustomerStockDocument` |
| Phase 2 own stock | local `on_hand → sold` | master → inventory hold saga (D15 phase 2b API) |
| Sale Report / Account Outstanding (inventory) | local reads | cross-service reads of Sale data |
| Capacity | +≤ 2 internal calls per Save, 1 per apply; no new limits | none |
| Delivery effort | larger (≈ Load to Stock module size) | smaller |

## Divergences from reused designs

- Load to Stock has no Restore (Q-LS-33); Sale offers Restore → DRAFT (ADR-0045 default, SQ-SL-03).
- Load to Stock "used" = stock moved out of on-hand; Sale "used" = release would push Memo Stock `sold` below `purchased`.
- Reserve "used" changes from "never" to "any line sold" (ADR-0050 D4 amendment).
- The saga table is per document type (`sale_sync_op`), the driver is shared (generalised, Load to Stock behaviour unchanged).

## Approval

Covers ADR-0054, this bundle and the BE-SL/INF-SL/DO-SL rows. Record the owner's exact words in the TODO (`sa-approved-*`) and set ADR-0054 to Accepted only after that.

## SA revision 2 (pending-review): From Memo Out (2026-12-18)

- Feature ID / SA revision / source UI: `sale` / **2** / UI revision 2 (From Memo Out, pending-review, [ui-spec](../../../frontend/sale/ui-spec.md), Q-SL-17…23 with their defaults). Revision 1 (and `sale-own-stock` rev 1) stay approved; rev 2 changes only what is listed here.
- Status: **pending-review**. Approval evidence: none. The owner request of 2026-12-18 and the answers of the same day (same customer, own + memo stock; Memo Out counted as on hand; valued at cost) define the scope; they are not approval of this bundle.
- ADR: [ADR-0069](../../../../adr/0069-sale-from-memo-out.md) (Proposed). TODO: BE-SL-201…210 in [task/todo/sale.md](../../../../task/todo/sale.md#backend-items-sa-revision-2-from-memo-out-pending-review). Covered sections: this one, [api-contract rev 2](api-contract.md#sa-revision-2-from-memo-out-pending-review), [database-diagram rev 2](database-diagram.md#sa-revision-2-delta-from-memo-out-pending-review), [sequence-diagram rev 2](sequence-diagram.md#sa-revision-2-from-memo-out-pending-review), [testing rev 2](testing.md#sa-revision-2-from-memo-out-pending-review), [stock-card rev 3 delta](../stock-card/decisions.md#revision-3-delta-memo-out-like-reserve-sale-from-memo-out-2026-12-18-pending-review), [stock-value rev 4 delta](../stock-value/decisions.md#sa-revision-4-delta-memo-out-counted-at-cost-sale-from-memo-out-2026-12-18-pending-review).
- Inspected code (2026-12-18, branch `feat/18-12-26-language`): master `prisma/schema.prisma` (MemoOut, MemoOutLine, MemoOutLineAlloc, MemoOutReturnLine(Alloc), MemoStock, SaleConsumption(Line)), `src/trade-document/{memo-out.service.ts, memo-out-return.service.ts, memo-outstanding.service.ts}`, `src/inventory-internal/{sale-consumption.ts, sale-consumption-own.ts, sale-reads.ts}`; inventory `prisma/schema.prisma` (sale_line, sale_line_alloc), `src/modules/sale/{service.ts, own-stock.ts, schemas.ts}`, `src/modules/stock/{holds.ts, card.ts, card-kinds.ts, value.ts}`.

### Reuse map

| Need | Reused unchanged | Changed (delta) |
|---|---|---|
| Picker | `ReserveLineRef` shape, keyset/exclude/search rules, `sale:VIEW` | new read `sale/memo-out-lines` (inventory proxy + master search) |
| Save / prepare | `POST /sale/prepare` (party, caps, copy of stone fields) | `memoOutLineIds` input, `memoOutLines` output |
| Apply | idempotent consumption PUT, saga (`sale_sync_op`), revision + hash, lock order | `MEMO_OUT` lines, Memo Out header/line locks, sold columns |
| Own stock | ADR-0058 tx1 settle step, `sale_line_alloc`, `SALE_OUT` kinds | branch `memo_out → sold` (no hold change) |
| Flow | ADR-0050 apply / edit-until-used / Restore → DRAFT | none |
| Reports | Stock Card `soldFromReserve` pattern, Stock Value P/L rev 3 | Memo Out kinds held; book stock + `memo_out`; out part at cost |

### Decisions (SA-SL-13…15 of the UI handoff)

| ID | Decision |
|---|---|
| SA-SL-13 | `GET /sale/memo-out-lines?customerId&currency&q&from&to&exclude&cursor&limit` → master `POST /internal/v1/inventory/sale/memo-out-lines/search`. Rows: approved, not-deleted Memo Outs of the customer in the currency; lines naming stock with `qty − returned − sold > 0`; oldest Memo Out first, then position; ≤ 50; one page query on `memo_out_sale_pick_idx` + the recreated `memo_out_line_open_idx`. Own and Memo stock. No cost, vendor or Memo Stock price in the row; the Memo Out line's price is returned (it is the customer's own document price, the prefill of Q-SL-19). |
| SA-SL-14 | Consumption as ADR-0069 D2/D3: master `memo_out_line.sold += q` (and allocation rows oldest seq first), Memo Stock `reserved → sold`; own stock via allocation rows → inventory tx1 `memo_out → sold`, `SALE_OUT`, no on-hand deduction. Outstanding = qty − returned − sold everywhere (Memo Out Return picker/caps/settle, Memo Outstanding › Customer, `memoOut.get`). Memo Out with sold lines = used (`MEMO_OUT_IN_USE`). Reversal exact on edit/delete of an auto-approved Sale and on master refusal. |
| SA-SL-15 | Stock Card: Memo Out like Reserve (OUT, sold part moves to the Sale row). Stock Value: Memo Out counted in Balance, valued at `unit_cost_base`; P/L realised at the Sale. Details in the stock-card / stock-value deltas. |

### Business rules

- Line: `source = MEMO_OUT`, `memoOutLineId` required; `reserveLineId`, `memoStockId`, `lotKey` must be absent (`lines.N.reference invalid`); duplicate Memo Out line → `lines.N.reference duplicate`. Pcs or weight > 0; each ≤ cap = outstanding (+ this Sale's own applied quantity on an edit); Sale Price > 0.
- Prepare status per Memo Out line: `OPEN` (usable), `CLOSED` (outstanding 0), `UNAVAILABLE` (not approved, deleted, other customer, other currency, manual line). CLOSED / UNAVAILABLE at Save → `422 SALE_REFERENCE_INVALID` on `lines.N.reference`; caps exceeded → `422` field error `exceeds_outstanding`.
- At apply, master re-checks everything under locks; refusal → `409 SALE_SOURCE_SHORT` (line errors `exceeds_outstanding`), `422 SALE_REFERENCE_INVALID`, or `409 SALE_IN_USE` exactly as the existing sources; nothing changes.
- A Sale may mix all four sources; the same Stock ID may appear on a Memo Out row and another row (Q-SL-21), each source checks its own bucket.
- Unsold remainder stays on the Memo Out (Q-SL-22); it can be sold later or returned.
- Memo Out edit/delete (auto-approved) after any sale → `409 MEMO_OUT_IN_USE` with `usedBy`; a Memo Out Return that would exceed `qty − returned − sold` → its existing `exceeds_outstanding`.

### Owner questions (SA; defaults apply on approval)

| ID | Question | Recommended default | Alternatives |
|---|---|---|---|
| SQ-SL-05 | Stock Value detail: show a row for Memo Out / Memo Out Return? | **No row** (like Reserve): balance does not change, the Sale row is the OUT; list/header show `memoOut*` figures | Informational row with quantity but no balance change |
| SQ-SL-06 | Stock Value Amount of a card with no price (no Price list, no Last sale) but stones out on memo | **Amount stays "No price"** unless the whole balance is out on memo (then Amount = memo-out cost); `memoOutCost` is always returned | Always show memo-out cost as Amount |
| SQ-SL-07 | Apply the user's location scope (ADR-0068) to From Memo Out own-stock lines? | **No** (as From Reserve: the stone is already committed to that customer) | Scope by the stock's location |
| SQ-SL-08 | Stock with `unit_cost_base = 0` out on memo | Valued **0.00**, counted in `noCostCards` | Fall back to card price |
| SQ-SL-09 | Memo Outstanding › Customer: where does the sold part show? | **Fill the existing Sold column** (today hard-coded 0 in `memo-outstanding.service.ts` "until Sale exists") with the quantity sold From Memo Out; Outstanding = Memo − Return − Sold. No new column (owner remark 2026-12-18: the report already has Sold) | — |
| SQ-SL-10 | Edit of an auto-approved Memo Out after a partial sale | **Refused** (used), as Reserve | Allow edits to unsold lines only |
| SQ-SL-11 | Stock Card date of the sold part | **Moved off the Memo Out row at every date** (Reserve rule of 2026-12-11) | Show it on the Memo Out row until the Sale date |

### Divergences from rev 1 / ADR-0058

- SA-SL-04 "Memo Out holds are never consumed" no longer holds for `MEMO_OUT` lines; `RESERVE` / `STOCK` lines still never touch a Memo Out's quantity.
- ADR-0058 D5 tx1 settle treated every `OWN_STOCK` allocation row as From Reserve (`reserved → sold` + hold shrink). It now branches on the Sale line source: `MEMO_OUT` rows move `memo_out → sold` and leave holds alone (BE-SL-205).
