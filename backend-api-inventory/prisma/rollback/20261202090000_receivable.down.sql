-- Rollback of 20261202090000_receivable (receivable SA rev 1 database-diagram.md "Migration, backfill, rollback"). Run
-- manually as gms_inventory_migrator, only while no receivable exists (the Sale counters are business data once one
-- exists: forward-fix only). stored_file rows and bytes under files/receivable-slip/ are never removed (ADR-0030).
-- Afterwards remove the migration row: DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261202090000_receivable';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "inventory"."receivable") THEN
    RAISE EXCEPTION 'receivable documents exist: rollback is forward-fix only';
  END IF;
END $$;

DELETE FROM "inventory"."approval_setting" WHERE "type" = 'receivable';
ALTER TABLE "inventory"."approval_setting" DROP CONSTRAINT "approval_setting_type_check";
ALTER TABLE "inventory"."approval_setting" ADD CONSTRAINT "approval_setting_type_check"
  CHECK ("type" IN ('load-to-stock', 'merge-split', 'stock-transfer-location', 'sale', 'stock-adjustment'));
DROP TABLE "inventory"."receivable_payment";
DROP TABLE "inventory"."receivable_line";
DROP TABLE "inventory"."receivable";
DROP INDEX "inventory"."sale_receivable_open_idx";
ALTER TABLE "inventory"."sale" DROP CONSTRAINT "sale_receivable_amounts_check";
ALTER TABLE "inventory"."sale" DROP COLUMN "receivable_reserved_amount", DROP COLUMN "received_amount";
