-- Rollback of 20261201100000_aging_stock (aging-stock ADR-0061 D4): drops the index, the two CHECKs and the two columns. Run manually
-- as gms_inventory_migrator AFTER the previous release's writer code is back (writers that set the columns fail once they are
-- dropped). Nothing else reads these columns. Afterwards remove the migration row:
-- DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261201100000_aging_stock';
DROP INDEX IF EXISTS "inventory"."stock_aging_idx";
ALTER TABLE "inventory"."stock"
  DROP CONSTRAINT IF EXISTS "stock_aging_start_date_check",
  DROP CONSTRAINT IF EXISTS "stock_aging_start_kind_check",
  DROP COLUMN IF EXISTS "aging_start_kind",
  DROP COLUMN IF EXISTS "aging_start_date";
