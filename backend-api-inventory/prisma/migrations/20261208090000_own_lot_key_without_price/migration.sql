-- lot-based-stock Revision 2 (ADR-0055 R2, SA-LOT-R2-01/03/04, owner approval 2026-12-08): own stock merges by lot again.
-- `stock.lot_key` = 'OL' || md5(every item detail EXCEPT price: lot, vendor, currency, stone code, stone, shape, size, colour,
-- clarity, cutting, quality, cer type, location, price unit, item note). unit_cost_base / stock_price / sale_price are not in
-- the key (Q-LOT-21). A row with an empty lot merges like any other (Q-LOT-20); a row with a certificate number stays a group
-- of one ('OS' || id). Memo Stock is unchanged (owner 2026-12-08).
-- Stored line keys are NOT rewritten (Q-LOT-24): an `OS…` key on a Sale line resolves to the stock's current group at
-- save / apply (SA-LOT-R2-08). Allocations, holds, ledgers and stock_adjustment_line.lot_key are per Stock ID / snapshots.
-- PostgreSQL 16-compatible: DROP / ADD the STORED generated column (no SET EXPRESSION) and recreate its index.
-- Rollback: ../../rollback/20261208090000_own_lot_key_without_price.down.sql, only while no line stores a new `OL` key.
DO $$
BEGIN
  -- Guard: an `OL` key stored before this change would silently change meaning (none can exist since 2026-11-21).
  IF EXISTS (SELECT 1 FROM "inventory"."sale_line" WHERE "lot_key" LIKE 'OL%') THEN
    RAISE EXCEPTION 'own_lot_key_without_price: sale lines store OL keys; re-key them first';
  END IF;
END $$;

DROP INDEX "inventory"."stock_lot_open_idx";
ALTER TABLE "inventory"."stock" DROP COLUMN "lot_key";
ALTER TABLE "inventory"."stock" ADD COLUMN "lot_key" VARCHAR(40) GENERATED ALWAYS AS (
  CASE WHEN btrim("cer_no") <> '' THEN 'OS' || "id"::text
  ELSE 'OL' || md5(upper(btrim("lot")) || chr(31) || "vendor_id"::text || chr(31) || "currency_code" || chr(31) || "stone_code"
    || chr(31) || "stone" || chr(31) || "shape" || chr(31) || "size" || chr(31) || "color" || chr(31) || "clarity" || chr(31) || "cutting"
    || chr(31) || "quality" || chr(31) || "cer_type" || chr(31) || "location" || chr(31) || "price_unit" || chr(31) || "item_note") END) STORED;
CREATE INDEX "stock_lot_open_idx" ON "inventory"."stock" ("lot_key", "ref_doc_date", "stock_id")
  WHERE "status" = 'ACTIVE' AND ("on_hand_pcs" > 0 OR "on_hand_weight_ct" > 0);
