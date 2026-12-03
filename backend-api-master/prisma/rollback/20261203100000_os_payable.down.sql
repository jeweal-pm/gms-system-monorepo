-- os-payable SA rev 1 / ADR-0064 D6: rollback of migration 20261203100000_os_payable. Drops only the report index (no data
-- effect). Afterwards remove the row from partner._prisma_migrations if the migration is to be re-applied:
--   DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261203100000_os_payable';
DROP INDEX IF EXISTS "partner"."purchase_os_payable_idx";
