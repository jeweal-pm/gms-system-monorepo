# INV-20261221-001 — Stock Value: a minus Stock Adjustment gives cost back to Profit/Loss

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-21 (pass 1; sec-auditor and security-auditor CLEAR on the same source revision)
- Owner: sa → backend (inventory)
- Priority: owner selected 2026-12-21 ("เริ่มเรื่อง Stock Adjustment ปรับลดไม่คืนต้นทุนก่อน")
- Auditor / mode / run ID: manual test (parent), clean demo dataset on local dev, 2026-12-19
- Date and audit scope: 2026-12-19, Report › Stock Value, cumulative Profit/Loss (SA rev 3)
- Source commit: dev 1ef28ae
- Related ticket / root-cause fingerprint: stock-value rev 3 D-R3-1 table row "Stock Adjustment `ADJUST` / reversal"
- Category: not-applicable (business rule / report formula)
- Verdict: confirmed (works as rev 3 specified; the rule contradicts the owner's break-even concept)

## Evidence and impact

- Affected files: `backend-api-inventory/src/modules/stock/value.ts` (`currentPlCtes` `pdoc`, and the `withPl` cost sum in `entriesSql` / RANGE `dated`); `adjust.ts` writes `cost_delta_base = Δqty × unit_cost_base` (negative on a minus adjustment).
- Observed: lot F-ADJUST bought 10 ct at 1,000/ct (P/L −10,000). AJ-1 physical count 9 (1 ct lost). P/L became −9,000: the lost stone "returned" 1,000 of cost.
- Owner concept (2026-12-21): P/L shows when the card reaches break-even and the profit after it. Money spent on the purchase is not recovered by losing a stone; after a loss more must be sold to break even.
- Impact: P/L and the list total overstate recovery by the cost of every lost stone; a found stone (plus adjustment) wrongly adds cost.

## Proposed work

- SA: [stock-value decisions — SA revision 5](../../apps/backend/inventory/stock-value/decisions.md#sa-revision-5-approved-stock-adjustment-is-pl-neutral-inv-20261221-001); ADR-0057 Revision 5 note.
- Backend (inventory): exclude `ADJUST` / `ADJUST_REVERSAL` cost from the P/L cost side only. `cost_delta_base` itself, `stock.cost_amount_base` and every other report are unchanged.
- No schema, contract, frontend, infra or dependency change.
- Acceptance: AJ-1 row P/L delta 0.00; F-ADJUST P/L stays −10,000; list card = detail Total = header; plus adjustment also 0.00; other kinds byte-identical.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: "อนุมัติ revision 5"
- Approval date: 2026-12-21
- Separate approved SA bundle/revision, if required: stock-value SA revision 5 (approved 2026-12-21)

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

- Selected work ID / root-cause fingerprint: BE-SV-501…503
- Corrective pass limit: 3 (initial fix included)
- Ledger: pass 1 (2026-12-21): `PL_NEUTRAL_KINDS` in card-kinds.ts; P/L cost CASE in card.ts `mv` (withPl) and value.ts `pdoc`; pure `plCost`. UT-SV-R5-01 and IT-SV-R5-01/02 pass; stock-value, stock-card and stock-adjustment DB suites 143 passed on disposable PG; inventory typecheck and lint clean. Unrelated: sale / receivable DB files fail with HTTP 500 on the disposable DB with and without this change (environment, not this cause).
