-- Rollback of 20261224090000_load_purchase_stock_lines (load-to-stock SA revision 3, database-diagram.md part D).
-- Run manually as the schema owner, only after every Load to Stock that loaded a Purchase STOCK line was deleted through
-- the API (which returns the Purchase remaining); it refuses while any STOCK line has loaded_* > 0.
-- Afterwards remove the migration row: DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261224090000_load_purchase_stock_lines';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "partner"."purchase_line" WHERE "source" = 'STOCK' AND ("loaded_pcs" > 0 OR "loaded_weight_ct" > 0)) THEN
    RAISE EXCEPTION 'a Purchase STOCK line is loaded: release the applied loads through the API first';
  END IF;
END $$;

DROP INDEX "partner"."purchase_line_loadable_idx";
CREATE INDEX "purchase_line_loadable_idx" ON "partner"."purchase_line" ("purchase_id", "position")
  WHERE "source" <> 'STOCK' AND "pcs" > "loaded_pcs";

ALTER TABLE "partner"."purchase_line" DROP CONSTRAINT "purchase_line_loaded_check";
ALTER TABLE "partner"."purchase_line" ADD CONSTRAINT "purchase_line_loaded_check" CHECK (
  "loaded_pcs" >= 0 AND "loaded_pcs" <= "pcs"
  AND "loaded_weight_ct" >= 0 AND "loaded_weight_ct" <= "weight_ct"
  AND ("source" <> 'STOCK' OR ("loaded_pcs" = 0 AND "loaded_weight_ct" = 0))
);
