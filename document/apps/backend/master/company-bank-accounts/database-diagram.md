# Database: company-bank-accounts (SA revision 1; revision 2 owner 2026-12-10: free-text bank name)

Owners: `backend-api-master` → schema `partner` (migrations in `partner._prisma_migrations`);
`backend-api-inventory` → schema `inventory`. No cross-schema FK or read. `company_profile`
columns are **unchanged** (owner decision 2026-12-08, SA-CBA-09).

```mermaid
erDiagram
  COMPANY_PROFILE ||--o{ COMPANY_BANK_ACCOUNT : "has (id = 1)"
  COMPANY_BANK_ACCOUNT ||--o{ PAYABLE_PAYMENT : "selected by (FK, RESTRICT)"
  COMPANY_BANK_ACCOUNT ||..o{ RECEIVABLE_PAYMENT : "id + snapshot only (other service, no FK)"

  COMPANY_PROFILE {
    smallint id PK "= 1 (unchanged table)"
    text bank_details "unchanged"
    boolean show_bank_details_on_invoice "unchanged"
    int version "optimistic; +1 on list change"
  }
  COMPANY_BANK_ACCOUNT {
    uuid id PK "uuidV7 (app)"
    smallint company_profile_id FK "DEFAULT 1, CHECK = 1"
    smallint position "1..20"
    varchar20 bank_code "rev 2: NULL, DEPRECATED, unused (drop next release)"
    varchar100 bank_name "rev 2: free text, CHECK btrim <> ''"
    varchar1000 account_details "DEFAULT ''"
    boolean show_on_invoice "DEFAULT false"
    timestamp3 created_at
    varchar64 created_by
    timestamp3 updated_at
    varchar64 updated_by
    timestamp3 deleted_at "NULL = active"
    varchar64 deleted_by
  }
  PAYABLE_PAYMENT {
    uuid id PK
    varchar20 method
    varchar100 bank_name "snapshot of account bank_name, or legacy text"
    uuid bank_account_id FK "NEW, NULL"
    varchar1000 bank_account_details "NEW snapshot, NULL"
  }
  RECEIVABLE_PAYMENT {
    uuid id PK
    varchar20 method
    varchar100 bank_name "snapshot of account bank_name, or legacy text"
    uuid bank_account_id "NEW, NULL, no FK"
    varchar1000 bank_account_details "NEW snapshot, NULL"
  }
```

## Master migration `20261208090000_company_bank_account`

```sql
-- company-bank-accounts SA rev 1 / ADR-0067. Expand only, no backfill.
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
```

Notes: the 20-active limit, active-position ordering and code membership are enforced by the
service under the `company_profile` row lock (`FOR UPDATE`), not by a unique index (positions are
rewritten in one save; table ≤ 20 active rows). No index on `payable_payment.bank_account_id`:
accounts are never hard-deleted, so the FK never scans it. The existing `payable_payment_method_check`
(BANK_TRANSFER ⇔ `bank_name` 1–100 + `paid_at`) is unchanged and still holds (snapshot fills `bank_name`).

Rollback `backend-api-master/prisma/rollback/20261208090000_company_bank_account.down.sql`:

```sql
-- Safe while no payable_payment references an account; afterwards forward-fix only.
-- bank_name snapshots remain readable after rollback.
ALTER TABLE "partner"."payable_payment" DROP CONSTRAINT IF EXISTS "payable_payment_bank_account_check";
ALTER TABLE "partner"."payable_payment" DROP CONSTRAINT IF EXISTS "payable_payment_bank_account_id_fkey";
ALTER TABLE "partner"."payable_payment" DROP COLUMN IF EXISTS "bank_account_details", DROP COLUMN IF EXISTS "bank_account_id";
DROP TABLE IF EXISTS "partner"."company_bank_account";
-- DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261208090000_company_bank_account';
```

## Inventory migration `20261208100000_receivable_bank_account`

```sql
-- company-bank-accounts SA rev 1 / ADR-0067. Expand only; id is a reference into master (no FK).
ALTER TABLE "inventory"."receivable_payment"
  ADD COLUMN "bank_account_id" UUID,
  ADD COLUMN "bank_account_details" VARCHAR(1000);
ALTER TABLE "inventory"."receivable_payment" ADD CONSTRAINT "receivable_payment_bank_account_check"
  CHECK (("bank_account_id" IS NULL) = ("bank_account_details" IS NULL)
     AND ("method" = 'BANK_TRANSFER' OR "bank_account_id" IS NULL)) NOT VALID;
ALTER TABLE "inventory"."receivable_payment" VALIDATE CONSTRAINT "receivable_payment_bank_account_check";
```

Rollback `backend-api-inventory/prisma/rollback/20261208100000_receivable_bank_account.down.sql`:

```sql
ALTER TABLE "inventory"."receivable_payment" DROP CONSTRAINT IF EXISTS "receivable_payment_bank_account_check";
ALTER TABLE "inventory"."receivable_payment" DROP COLUMN IF EXISTS "bank_account_details", DROP COLUMN IF EXISTS "bank_account_id";
-- DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261208100000_receivable_bank_account';
```

## Master migration `20261210090000_company_bank_account_free_text` (revision 2, additive)

File: `backend-api-master/prisma/migrations/20261210090000_company_bank_account_free_text/migration.sql`. The applied
rev 1 migration is not edited.

1. `ADD COLUMN "bank_name" VARCHAR(100) NOT NULL DEFAULT ''`.
2. Backfill rows with `bank_name = ''`: the rev 1 label of `bank_code` (BBL, KBANK, SCB, KTB, BAY, TTB, UOB); for
   `OTHER` the first non-empty details line, trimmed (fallback "Other bank"); otherwise the raw code; cut to 100.
3. `DROP CONSTRAINT company_bank_account_code_check`, `company_bank_account_other_check`;
   `ALTER COLUMN bank_code DROP NOT NULL` + column comment (deprecated; NULL on insert, cleared on update by the app).
4. `ADD CONSTRAINT company_bank_account_name_check CHECK (btrim(bank_name) <> '') NOT VALID` → `VALIDATE`.

Rollback `backend-api-master/prisma/rollback/20261210090000_company_bank_account_free_text.down.sql` (only with the
rev 1 code): name → code (case-insensitive rev 1 label, else `OTHER` with the name prepended as the first details line;
empty `OTHER` details → "Other bank"), restore `bank_code NOT NULL` and both rev 1 CHECKs, drop `name_check` and
`bank_name`, then `DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261210090000_company_bank_account_free_text'`
if it is to be re-applied. Both directions are exercised in IT-CBA-B09 (inside a rolled-back transaction).

## Prisma

Master: model `CompanyBankAccount` (rev 2: `bankName String @default("") @db.VarChar(100)`, `bankCode String?` deprecated; `@@map("company_bank_account")`, `@@schema("partner")`,
relation to `CompanyProfile`), `PayablePayment.bankAccountId/bankAccountDetails` + relation.
Inventory: `ReceivablePayment.bank_account_id/bank_account_details` (scalar only). CHECKs live in SQL.

## Data size

≤ 20 active rows + soft-deleted history (owner edits only, expected < 200 rows); payment columns
≤ 1 KB per BANK_TRANSFER payment. Negligible for the 4 GB host.
