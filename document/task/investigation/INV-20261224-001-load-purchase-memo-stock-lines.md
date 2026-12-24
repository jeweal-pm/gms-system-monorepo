# INV-20261224-001 — Purchase lines bought from Memo Stock can never be loaded to stock

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-24 (pass 1; SA revision 3 approved by owner "อนุมัติ revision 3 เริ่มแก้โค้ดได้เลย"; BE-LS-R3-01/02 and FE-LS-R3-01 done; sec-auditor and security-auditor CLEAR on the same source revision)
- Owner: SA (design) → backend (master + inventory) → frontend
- Priority: owner selected 2026-12-24 ("ให้โหลดรายการจาก Memo Stock ได้ ใช้ Stock ID เดิม")
- Auditor / mode / run ID: owner manual test, local dev, 2026-12-24
- Date and scope: 2026-12-24, Purchase (Memo Stock button) → Inventory › Load to Stock › Add From Purchase
- Source commit: f0ab13f (branch test/23-12-26-manual-test)
- Category: design gap (functional; stock disappears)
- Verdict: confirmed (dev DB + design documents)

## Evidence and impact

- PU-5 (APPROVED) has one line `source = STOCK`, `memo_group = IN_STOCK`, 10 pcs / 10.000 ct, `loaded_pcs = 0`. It is not listed in Add From Purchase; PU-4 (two MANUAL lines) is.
- By design since Load to Stock phase 1 (commit ffbe3646, 2026-11-17):
  - ADR-0052 D3: STOCK lines always have loaded = 0.
  - Migration `20261117090000_load_to_stock_allocation`: CHECK `purchase_line_loaded_check` forbids loaded > 0 on STOCK lines; `purchase_line_loadable_idx` excludes `source = 'STOCK'`.
  - Purchase SA-PU-18 / D4 deferred own stock for bought Memo Stock stones and was never picked up.
- Impact: approving a Purchase of an IN_STOCK Memo Stock line takes the quantity out of Memo Stock pending (SA-PU-05), but nothing puts it into our stock. The stones vanish from Stock Card, Stock Value, Sale and every From Stock picker.

## Owner decision (2026-12-24)

- Direction: **Load to Stock may load Purchase STOCK lines** (option 1), like MANUAL / PO lines.
- **Keep the Memo Stock item's Stock ID** (the one issued by Memo Receive) instead of issuing a new one.

## Open points for the SA revision

- Only `IN_STOCK` (and the in-stock part of `MERGED`) should be loadable; `SOLD` quantity has already left to a customer.
- Stock ID reuse vs. modes: None keeps the ID; Split (several rows from one line) and Merge (several lines into one row) cannot all keep one ID — SA to propose a rule.
- Stock ID uniqueness across `memo_stock` and `inventory.stock` / `partner.load_stock_id`; never reused.
- Existing approved STOCK lines (PU-5 and any others) become loadable after the change; no data rewrite expected.
- Interaction with lot-based allocation (ADR-0055) for STOCK lines that name a lot.

## Remediation ledger

- Pass 1 (2026-12-24): master migration `20261224090000_load_purchase_stock_lines` (applied to dev after a backup), picker/batch/allocation cap = IN_STOCK part, inventory type `source`, picker chip "From Memo Stock". Tests: master 1181 passed, inventory 530 passed, frontend load-to-stock + i18n 132 passed. Dev DB check: PU-5 (STOCK, IN_STOCK) now matches the loadable filter with 10 pcs. Auditors CLEAR (advisory: a SOLD line with IN_STOCK alloc rows would fail closed at the DB CHECK; not reachable today).
