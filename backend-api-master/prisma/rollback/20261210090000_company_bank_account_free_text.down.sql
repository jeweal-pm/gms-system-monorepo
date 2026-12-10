-- company-bank-accounts SA rev 2 / ADR-0067 Revision 2: rollback of migration 20261210090000_company_bank_account_free_text
-- (only together with the rev 1 application code). Rows written by rev 2 get a code back from their name: a rev 1 label
-- maps to its code, any other name becomes OTHER with the name prepended as the first details line (the rev 1 OTHER
-- bank-name rule), so the free-typed name survives and the restored CHECKs validate.
-- Afterwards remove the migration row if it is to be re-applied:
--   DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261210090000_company_bank_account_free_text';
UPDATE "partner"."company_bank_account"
SET "bank_code" = CASE lower(btrim("bank_name"))
    WHEN 'bangkok bank' THEN 'BBL'
    WHEN 'kasikornbank' THEN 'KBANK'
    WHEN 'siam commercial bank' THEN 'SCB'
    WHEN 'krungthai bank' THEN 'KTB'
    WHEN 'krungsri (bank of ayudhya)' THEN 'BAY'
    WHEN 'tmbthanachart bank' THEN 'TTB'
    WHEN 'uob thailand' THEN 'UOB'
    ELSE 'OTHER'
  END
WHERE "bank_code" IS NULL OR "bank_code" !~ '^[A-Z0-9_]{2,20}$';
UPDATE "partner"."company_bank_account"
SET "account_details" = left(btrim("bank_name") || CASE WHEN "account_details" = '' THEN '' ELSE E'\n' || "account_details" END, 1000)
WHERE "bank_code" = 'OTHER' AND lower(btrim("bank_name")) <> 'other bank'
  AND NOT starts_with(btrim("account_details"), btrim("bank_name"));
UPDATE "partner"."company_bank_account"
SET "account_details" = 'Other bank'
WHERE "bank_code" = 'OTHER' AND btrim("account_details") = '';

ALTER TABLE "partner"."company_bank_account" DROP CONSTRAINT IF EXISTS "company_bank_account_name_check";
COMMENT ON COLUMN "partner"."company_bank_account"."bank_code" IS NULL;
ALTER TABLE "partner"."company_bank_account" ALTER COLUMN "bank_code" SET NOT NULL;
ALTER TABLE "partner"."company_bank_account" ADD CONSTRAINT "company_bank_account_code_check" CHECK ("bank_code" ~ '^[A-Z0-9_]{2,20}$');
ALTER TABLE "partner"."company_bank_account" ADD CONSTRAINT "company_bank_account_other_check" CHECK ("bank_code" <> 'OTHER' OR btrim("account_details") <> '');
ALTER TABLE "partner"."company_bank_account" DROP COLUMN IF EXISTS "bank_name";
