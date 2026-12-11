-- company-bank-accounts SA rev 1 / ADR-0067: rollback of migration 20261208100000_receivable_bank_account. bank_name
-- snapshots remain readable after rollback. Afterwards remove the migration row if it is to be re-applied:
--   DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261208100000_receivable_bank_account';
ALTER TABLE "inventory"."receivable_payment" DROP CONSTRAINT IF EXISTS "receivable_payment_bank_account_check";
ALTER TABLE "inventory"."receivable_payment" DROP COLUMN IF EXISTS "bank_account_details", DROP COLUMN IF EXISTS "bank_account_id";
