-- company-bank-accounts SA rev 1 / ADR-0067 (SA-CBA-07/10). Expand only; bank_account_id is a reference into master
-- (partner.company_bank_account) without a FK (other service, ADR-0027). No backfill.
-- Rollback: prisma/rollback/20261208100000_receivable_bank_account.down.sql.
ALTER TABLE "inventory"."receivable_payment"
  ADD COLUMN "bank_account_id" UUID,
  ADD COLUMN "bank_account_details" VARCHAR(1000);
ALTER TABLE "inventory"."receivable_payment" ADD CONSTRAINT "receivable_payment_bank_account_check"
  CHECK (("bank_account_id" IS NULL) = ("bank_account_details" IS NULL)
     AND ("method" = 'BANK_TRANSFER' OR "bank_account_id" IS NULL)) NOT VALID;
ALTER TABLE "inventory"."receivable_payment" VALIDATE CONSTRAINT "receivable_payment_bank_account_check";
