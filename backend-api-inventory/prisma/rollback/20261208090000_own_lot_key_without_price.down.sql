-- Rollback of 20261208090000_own_lot_key_without_price (lot-based-stock Revision 2): restores the 2026-11-21 key ('OS' || id for
-- every stock). Run manually as gms_inventory_migrator AFTER the previous release's code is back, and ONLY while no Sale line
-- stores an `OL` key (a merged-group line would lose its group); otherwise forward-fix only. Afterwards remove the row:
-- DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261208090000_own_lot_key_without_price';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "inventory"."sale_line" WHERE "lot_key" LIKE 'OL%') THEN
    RAISE EXCEPTION 'rollback own_lot_key_without_price: sale lines store OL keys; forward-fix only';
  END IF;
END $$;

DROP INDEX IF EXISTS "inventory"."stock_lot_open_idx";
ALTER TABLE "inventory"."stock" DROP COLUMN "lot_key";
ALTER TABLE "inventory"."stock" ADD COLUMN "lot_key" VARCHAR(40) GENERATED ALWAYS AS ('OS' || "id"::text) STORED;
CREATE INDEX "stock_lot_open_idx" ON "inventory"."stock" ("lot_key", "ref_doc_date", "stock_id")
  WHERE "status" = 'ACTIVE' AND ("on_hand_pcs" > 0 OR "on_hand_weight_ct" > 0);
