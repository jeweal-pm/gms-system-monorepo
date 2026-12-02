-- receivable SA revision 1 / ADR-0062 (approved by the owner 2026-12-02 with all SQ-RC defaults), BE-RC-002.
-- Expand only, schema "inventory" (inventory/receivable database-diagram.md):
--   1. sale gains received_amount (APPROVED receivables) and receivable_reserved_amount (PENDING_APPROVAL +
--      REVISION_REQUESTED receivables), both in the sale currency, DEFAULT 0 (no table rewrite), CHECK added NOT VALID
--      then validated, and the picker's partial index.
--   2. receivable / receivable_line / receivable_payment (Payable model, ADR-0061 mirrored). Customer and numbering ids are
--      master identifiers without a foreign key (ADR-0052 boundary). Slips reference inventory.stored_file.
--   3. approval_setting accepts the type 'receivable' (seeded ON).
-- Backfill: none (no receivable exists; existing Sales get counters 0). Privileges come from the default privileges of the
-- migrator role. Rollback: prisma/rollback/20261202090000_receivable.down.sql (refuses once a receivable exists).

-- 1. Sale counters (SA-RC-03)
ALTER TABLE "inventory"."sale"
  ADD COLUMN "received_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "receivable_reserved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "inventory"."sale" ADD CONSTRAINT "sale_receivable_amounts_check"
  CHECK ("received_amount" >= 0 AND "receivable_reserved_amount" >= 0 AND "received_amount" + "receivable_reserved_amount" <= "grand_total") NOT VALID;
ALTER TABLE "inventory"."sale" VALIDATE CONSTRAINT "sale_receivable_amounts_check";
CREATE INDEX "sale_receivable_open_idx" ON "inventory"."sale" ("customer_id", "doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND NOT "provisional" AND "received_amount" + "receivable_reserved_amount" < "grand_total");

-- 2. receivable (header, ADR-0050 status model)
CREATE TABLE "inventory"."receivable" (
  "id" UUID NOT NULL,
  "numbering_id" UUID,
  "running_no" INTEGER NOT NULL,
  "doc_no" VARCHAR(40) NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "doc_date" DATE NOT NULL,
  "customer_id" UUID NOT NULL,
  "customer_code_snapshot" VARCHAR(120) NOT NULL,
  "customer_name_snapshot" VARCHAR(200) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "ref" VARCHAR(100) NOT NULL DEFAULT '',
  "document_note" VARCHAR(500) NOT NULL DEFAULT '',
  "grand_total" DECIMAL(18,2) NOT NULL,
  "line_count" SMALLINT NOT NULL,
  "auto_approved" BOOLEAN NOT NULL DEFAULT false,
  "revision_count" SMALLINT NOT NULL DEFAULT 0,
  "submitted_at" TIMESTAMPTZ(3),
  "submitted_by" VARCHAR(64),
  "submitted_by_name" VARCHAR(200),
  "review_action" VARCHAR(10),
  "review_note" VARCHAR(500),
  "reviewed_at" TIMESTAMPTZ(3),
  "reviewed_by" VARCHAR(64),
  "reviewed_by_name" VARCHAR(200),
  "approved_at" TIMESTAMPTZ(3),
  "approved_by" VARCHAR(64),
  "deleted_at" TIMESTAMPTZ(3),
  "deleted_by" VARCHAR(64),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" VARCHAR(64) NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by" VARCHAR(64) NOT NULL,
  CONSTRAINT "receivable_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receivable_running_no_check" CHECK ("running_no" >= 1),
  CONSTRAINT "receivable_grand_total_check" CHECK ("grand_total" > 0),
  CONSTRAINT "receivable_line_count_check" CHECK ("line_count" BETWEEN 1 AND 50),
  CONSTRAINT "receivable_version_check" CHECK ("version" >= 1),
  CONSTRAINT "receivable_status_check" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED')),
  CONSTRAINT "receivable_approved_check" CHECK ((("status" = 'APPROVED') = ("approved_at" IS NOT NULL)) AND (("approved_at" IS NULL) = ("approved_by" IS NULL))),
  CONSTRAINT "receivable_submitted_check" CHECK ((("submitted_at" IS NULL) = ("submitted_by" IS NULL))
    AND ("submitted_at" IS NOT NULL OR "submitted_by_name" IS NULL)
    AND ("deleted_at" IS NOT NULL OR "auto_approved" OR (("status" = 'DRAFT') = ("submitted_at" IS NULL)))),
  CONSTRAINT "receivable_auto_approved_check" CHECK (NOT "auto_approved" OR ("status" = 'APPROVED' AND "submitted_at" IS NULL AND "review_action" IS NULL)),
  CONSTRAINT "receivable_revision_count_check" CHECK ("revision_count" BETWEEN 0 AND 1 AND ("status" <> 'REVISION_REQUESTED' OR "revision_count" = 1)),
  CONSTRAINT "receivable_review_check" CHECK (("review_action" IS NULL AND "review_note" IS NULL AND "reviewed_at" IS NULL AND "reviewed_by" IS NULL AND "reviewed_by_name" IS NULL)
    OR ("review_action" IN ('REJECT', 'REVISE') AND "review_note" IS NOT NULL AND char_length(btrim("review_note")) BETWEEN 1 AND 500 AND "reviewed_at" IS NOT NULL AND "reviewed_by" IS NOT NULL)),
  CONSTRAINT "receivable_review_status_check" CHECK (("status" <> 'REJECTED' OR "review_action" IS NOT DISTINCT FROM 'REJECT')
    AND ("status" <> 'REVISION_REQUESTED' OR "review_action" IS NOT DISTINCT FROM 'REVISE')
    AND ("review_action" IS DISTINCT FROM 'REJECT' OR "status" = 'REJECTED')),
  CONSTRAINT "receivable_deleted_check" CHECK (("deleted_at" IS NULL AND "deleted_by" IS NULL)
    OR ("deleted_at" IS NOT NULL AND "deleted_by" IS NOT NULL
      AND ("status" IN ('DRAFT', 'REVISION_REQUESTED') OR ("status" = 'APPROVED' AND "auto_approved"))))
);
CREATE UNIQUE INDEX "receivable_doc_no_key" ON "inventory"."receivable" ("doc_no");
CREATE UNIQUE INDEX "receivable_numbering_running_no_key" ON "inventory"."receivable" ("numbering_id", "running_no");
CREATE UNIQUE INDEX "receivable_plain_running_no_key" ON "inventory"."receivable" ("running_no") WHERE "numbering_id" IS NULL;
CREATE INDEX "receivable_list_idx" ON "inventory"."receivable" ("doc_date" DESC, "created_at" DESC, "id" DESC) WHERE "deleted_at" IS NULL;
CREATE INDEX "receivable_deleted_list_idx" ON "inventory"."receivable" ("doc_date" DESC, "created_at" DESC, "id" DESC) WHERE "deleted_at" IS NOT NULL;
CREATE INDEX "receivable_customer_idx" ON "inventory"."receivable" ("customer_id", "doc_date" DESC);
CREATE INDEX "receivable_pending_idx" ON "inventory"."receivable" ("submitted_at", "id") WHERE "status" = 'PENDING_APPROVAL' AND "deleted_at" IS NULL;
CREATE INDEX "receivable_revision_idx" ON "inventory"."receivable" ("id") WHERE "status" = 'REVISION_REQUESTED' AND "deleted_at" IS NULL;

-- 3. receivable_line (at most 50, one per Sale)
CREATE TABLE "inventory"."receivable_line" (
  "id" UUID NOT NULL,
  "receivable_id" UUID NOT NULL,
  "position" SMALLINT NOT NULL,
  "sale_id" UUID NOT NULL,
  "sale_doc_no_snapshot" VARCHAR(40) NOT NULL,
  "sale_currency_code" CHAR(3) NOT NULL,
  "exchange_rate" DECIMAL(18,6) NOT NULL,
  "received_amount" DECIMAL(18,2) NOT NULL,
  "received_amount_doc" DECIMAL(18,2) NOT NULL,
  "remark" VARCHAR(250) NOT NULL DEFAULT '',
  CONSTRAINT "receivable_line_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receivable_line_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "inventory"."receivable"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "receivable_line_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "inventory"."sale"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "receivable_line_position_check" CHECK ("position" BETWEEN 1 AND 50),
  CONSTRAINT "receivable_line_amounts_check" CHECK ("exchange_rate" > 0 AND "received_amount" > 0 AND "received_amount_doc" > 0)
);
CREATE UNIQUE INDEX "receivable_line_sale_key" ON "inventory"."receivable_line" ("receivable_id", "sale_id");
CREATE UNIQUE INDEX "receivable_line_position_key" ON "inventory"."receivable_line" ("receivable_id", "position");
CREATE INDEX "receivable_line_sale_idx" ON "inventory"."receivable_line" ("sale_id");

-- 4. receivable_payment (at most 4, one per method)
CREATE TABLE "inventory"."receivable_payment" (
  "id" UUID NOT NULL,
  "receivable_id" UUID NOT NULL,
  "position" SMALLINT NOT NULL,
  "method" VARCHAR(20) NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "bank_name" VARCHAR(100),
  "paid_at" TIMESTAMPTZ(3),
  "note" VARCHAR(200) NOT NULL DEFAULT '',
  "slip_file_id" UUID,
  CONSTRAINT "receivable_payment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "receivable_payment_receivable_id_fkey" FOREIGN KEY ("receivable_id") REFERENCES "inventory"."receivable"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "receivable_payment_slip_file_id_fkey" FOREIGN KEY ("slip_file_id") REFERENCES "inventory"."stored_file"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "receivable_payment_position_check" CHECK ("position" BETWEEN 1 AND 4),
  CONSTRAINT "receivable_payment_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "receivable_payment_method_check" CHECK ("method" IN ('BANK_TRANSFER', 'CASH', 'CARD', 'OTHER')
    AND (("method" = 'BANK_TRANSFER') = ("bank_name" IS NOT NULL AND char_length(btrim("bank_name")) BETWEEN 1 AND 100 AND "paid_at" IS NOT NULL))
    AND ("method" = 'BANK_TRANSFER' OR ("bank_name" IS NULL AND "paid_at" IS NULL AND "slip_file_id" IS NULL))
    AND ("method" <> 'OTHER' OR btrim("note") <> ''))
);
CREATE UNIQUE INDEX "receivable_payment_method_key" ON "inventory"."receivable_payment" ("receivable_id", "method");
CREATE UNIQUE INDEX "receivable_payment_position_key" ON "inventory"."receivable_payment" ("receivable_id", "position");
CREATE UNIQUE INDEX "receivable_payment_slip_key" ON "inventory"."receivable_payment" ("slip_file_id") WHERE "slip_file_id" IS NOT NULL;

-- 5. Approval type receivable (ADR-0062 D6, amends ADR-0050 D1): seeded ON
ALTER TABLE "inventory"."approval_setting" DROP CONSTRAINT "approval_setting_type_check";
ALTER TABLE "inventory"."approval_setting" ADD CONSTRAINT "approval_setting_type_check"
  CHECK ("type" IN ('load-to-stock', 'merge-split', 'stock-transfer-location', 'sale', 'stock-adjustment', 'receivable'));
INSERT INTO "inventory"."approval_setting" ("type", "require_approval") VALUES ('receivable', true) ON CONFLICT ("type") DO NOTHING;
