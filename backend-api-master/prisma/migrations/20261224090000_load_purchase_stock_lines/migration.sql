-- load-to-stock SA revision 3 / ADR-0052 Amendment 3 D24-D26 (owner 2026-12-24 "อนุมัติ revision 3"), INV-20261224-001,
-- BE-LS-R3-01. Purchase STOCK lines (Memo Stock items bought into the Purchase) load like MANUAL / PURCHASE_ORDER lines:
-- only the IN_STOCK part (sum of purchase_line_alloc part = 'IN_STOCK') is loadable; SOLD-only lines never.
-- Additive, no backfill, no data change: existing approved STOCK lines have loaded_* = 0 and become loadable at once.
--   1. purchase_line_loaded_check keeps 0 <= loaded <= qty but no longer forces loaded = 0 on STOCK lines; a SOLD-group
--      STOCK line still can never be loaded. The exact IN_STOCK bound is enforced by the allocation PUT under the line lock.
--   2. purchase_line_loadable_idx is recreated to include STOCK lines that are not SOLD-group.
-- Rollback: prisma/rollback/20261224090000_load_purchase_stock_lines.down.sql (refuses while a STOCK line has loaded_* > 0).

ALTER TABLE "partner"."purchase_line" DROP CONSTRAINT "purchase_line_loaded_check";
ALTER TABLE "partner"."purchase_line" ADD CONSTRAINT "purchase_line_loaded_check" CHECK (
  "loaded_pcs" >= 0 AND "loaded_pcs" <= "pcs"
  AND "loaded_weight_ct" >= 0 AND "loaded_weight_ct" <= "weight_ct"
  AND ("source" <> 'STOCK' OR "memo_group" IS DISTINCT FROM 'SOLD' OR ("loaded_pcs" = 0 AND "loaded_weight_ct" = 0))
);

DROP INDEX "partner"."purchase_line_loadable_idx";
CREATE INDEX "purchase_line_loadable_idx" ON "partner"."purchase_line" ("purchase_id", "position")
  WHERE "pcs" > "loaded_pcs" AND ("source" <> 'STOCK' OR "memo_group" IS DISTINCT FROM 'SOLD');
