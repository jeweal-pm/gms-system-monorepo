-- company-bank-accounts SA rev 1 / ADR-0067 (SA-CBA-01/02/07/10). Expand only, no backfill.
-- Rollback: prisma/rollback/20261208090000_company_bank_account.down.sql (safe while no payable_payment references an account).
CREATE TABLE "partner"."company_bank_account" (
  "id" UUID NOT NULL,
  "company_profile_id" SMALLINT NOT NULL DEFAULT 1,
  "position" SMALLINT NOT NULL,
  "bank_code" VARCHAR(20) NOT NULL,
  "account_details" VARCHAR(1000) NOT NULL DEFAULT '',
  "show_on_invoice" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" VARCHAR(64) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by" VARCHAR(64) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  "deleted_by" VARCHAR(64),
  CONSTRAINT "company_bank_account_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "company_bank_account_profile_fkey" FOREIGN KEY ("company_profile_id")
    REFERENCES "partner"."company_profile"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "company_bank_account_profile_check" CHECK ("company_profile_id" = 1),
  CONSTRAINT "company_bank_account_position_check" CHECK ("position" BETWEEN 1 AND 20),
  CONSTRAINT "company_bank_account_code_check" CHECK ("bank_code" ~ '^[A-Z0-9_]{2,20}$'),
  CONSTRAINT "company_bank_account_other_check" CHECK ("bank_code" <> 'OTHER' OR btrim("account_details") <> ''),
  CONSTRAINT "company_bank_account_deleted_check" CHECK (("deleted_at" IS NULL) = ("deleted_by" IS NULL))
);
CREATE INDEX "company_bank_account_active_idx" ON "partner"."company_bank_account"("company_profile_id", "position", "id")
  WHERE "deleted_at" IS NULL;

ALTER TABLE "partner"."payable_payment"
  ADD COLUMN "bank_account_id" UUID,
  ADD COLUMN "bank_account_details" VARCHAR(1000);
ALTER TABLE "partner"."payable_payment" ADD CONSTRAINT "payable_payment_bank_account_id_fkey"
  FOREIGN KEY ("bank_account_id") REFERENCES "partner"."company_bank_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner"."payable_payment" ADD CONSTRAINT "payable_payment_bank_account_check"
  CHECK (("bank_account_id" IS NULL) = ("bank_account_details" IS NULL)
     AND ("method" = 'BANK_TRANSFER' OR "bank_account_id" IS NULL)) NOT VALID;
ALTER TABLE "partner"."payable_payment" VALIDATE CONSTRAINT "payable_payment_bank_account_check";
