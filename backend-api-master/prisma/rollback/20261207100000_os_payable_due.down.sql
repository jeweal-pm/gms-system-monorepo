-- os-payable SA rev 2 / ADR-0064 R2-D7: rollback of migration 20261207100000_os_payable_due. Drops only the ranged report index
-- (no data effect). Afterwards remove the row from partner._prisma_migrations if the migration is to be re-applied:
--   DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261207100000_os_payable_due';
DROP INDEX IF EXISTS "partner"."purchase_os_payable_due_idx";
