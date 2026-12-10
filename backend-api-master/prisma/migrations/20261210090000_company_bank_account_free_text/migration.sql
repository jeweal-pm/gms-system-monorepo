-- company-bank-accounts SA rev 2 / ADR-0067 Revision 2 (owner 2026-12-10): the bank becomes a free-typed name.
-- Additive: + bank_name (backfilled from the rev 1 code label), the two code CHECKs dropped, bank_code kept NULLABLE and
-- unused for one release (dropped by a later migration). Rollback: prisma/rollback/20261210090000_company_bank_account_free_text.down.sql.
ALTER TABLE "partner"."company_bank_account" ADD COLUMN "bank_name" VARCHAR(100) NOT NULL DEFAULT '';

-- Backfill (≤ 20 active rows per company plus soft-deleted ones): the rev 1 label, for OTHER the first non-empty line of
-- the details (the rev 1 bank-name rule), the raw code as the last resort, so every row satisfies the new CHECK.
UPDATE "partner"."company_bank_account" AS a
SET "bank_name" = left(COALESCE(
  CASE a."bank_code"
    WHEN 'BBL' THEN 'Bangkok Bank'
    WHEN 'KBANK' THEN 'Kasikornbank'
    WHEN 'SCB' THEN 'Siam Commercial Bank'
    WHEN 'KTB' THEN 'Krungthai Bank'
    WHEN 'BAY' THEN 'Krungsri (Bank of Ayudhya)'
    WHEN 'TTB' THEN 'TMBThanachart Bank'
    WHEN 'UOB' THEN 'UOB Thailand'
    WHEN 'OTHER' THEN COALESCE(
      (SELECT btrim(t.line) FROM regexp_split_to_table(a."account_details", E'\n') WITH ORDINALITY AS t(line, n)
        WHERE btrim(t.line) <> '' ORDER BY t.n LIMIT 1),
      'Other bank')
  END,
  NULLIF(btrim(a."bank_code"), ''),
  'Bank'), 100)
WHERE a."bank_name" = '';

ALTER TABLE "partner"."company_bank_account"
  DROP CONSTRAINT IF EXISTS "company_bank_account_code_check",
  DROP CONSTRAINT IF EXISTS "company_bank_account_other_check",
  ALTER COLUMN "bank_code" DROP NOT NULL;
COMMENT ON COLUMN "partner"."company_bank_account"."bank_code" IS
  'DEPRECATED (company-bank-accounts SA rev 2, 2026-12-10): rev 1 fixed bank code, no longer read or written (NULL on new rows, cleared on update); kept one release for rollback, then dropped.';

ALTER TABLE "partner"."company_bank_account" ADD CONSTRAINT "company_bank_account_name_check" CHECK (btrim("bank_name") <> '') NOT VALID;
ALTER TABLE "partner"."company_bank_account" VALIDATE CONSTRAINT "company_bank_account_name_check";
