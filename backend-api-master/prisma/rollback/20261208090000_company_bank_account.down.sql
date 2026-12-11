-- company-bank-accounts SA rev 1 / ADR-0067: rollback of migration 20261208090000_company_bank_account.
-- Safe while no payable_payment references an account, afterwards forward-fix only.
-- bank_name snapshots remain readable after rollback. Afterwards remove the migration row if it is to be re-applied:
--   DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261208090000_company_bank_account';
ALTER TABLE "partner"."payable_payment" DROP CONSTRAINT IF EXISTS "payable_payment_bank_account_check";
ALTER TABLE "partner"."payable_payment" DROP CONSTRAINT IF EXISTS "payable_payment_bank_account_id_fkey";
ALTER TABLE "partner"."payable_payment" DROP COLUMN IF EXISTS "bank_account_details", DROP COLUMN IF EXISTS "bank_account_id";
DROP TABLE IF EXISTS "partner"."company_bank_account";
