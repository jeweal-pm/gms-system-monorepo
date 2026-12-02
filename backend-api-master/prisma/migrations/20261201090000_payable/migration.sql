-- payable SA revision 2 / ADR-0061 (owner 2026-12-01): Payable pays approved Purchases.
-- Expand only: two purchase counters (DEFAULT 0, no rewrite) + CHECK + partial index; three new tables; approval type payable.
-- Backfill: none (no payable exists; counters 0).
-- Rollback while no payable exists: DELETE the payable approval_setting row, restore the 8-type CHECK, DROP the three
-- tables, purchase_payable_open_idx, purchase_payable_amounts_check and the two columns. With payables: forward-fix only.

-- 1. Purchase counters (purchase currency, SA-PA-03)
ALTER TABLE "partner"."purchase"
  ADD COLUMN "paid_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  ADD COLUMN "payable_reserved_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;
ALTER TABLE "partner"."purchase" ADD CONSTRAINT "purchase_payable_amounts_check"
  CHECK ("paid_amount" >= 0 AND "payable_reserved_amount" >= 0 AND "paid_amount" + "payable_reserved_amount" <= "grand_total") NOT VALID;
ALTER TABLE "partner"."purchase" VALIDATE CONSTRAINT "purchase_payable_amounts_check";
CREATE INDEX "purchase_payable_open_idx" ON "partner"."purchase"("vendor_id", "doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND "paid_amount" + "payable_reserved_amount" < "grand_total");

-- 2. payable (header, ADR-0050 status model)
CREATE TABLE "partner"."payable" (
  "id" UUID NOT NULL,
  "numbering_id" UUID,
  "running_no" INTEGER NOT NULL,
  "doc_no" VARCHAR(40) NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "doc_date" DATE NOT NULL,
  "vendor_id" UUID NOT NULL,
  "vendor_code_snapshot" VARCHAR(120) NOT NULL,
  "vendor_name_snapshot" VARCHAR(200) NOT NULL,
  "currency_code" CHAR(3) NOT NULL,
  "ref" VARCHAR(100) NOT NULL DEFAULT '',
  "document_note" VARCHAR(500) NOT NULL DEFAULT '',
  "grand_total" DECIMAL(18,2) NOT NULL,
  "line_count" SMALLINT NOT NULL,
  "auto_approved" BOOLEAN NOT NULL DEFAULT false,
  "revision_count" SMALLINT NOT NULL DEFAULT 0,
  "submitted_at" TIMESTAMP(3),
  "submitted_by" VARCHAR(64),
  "submitted_by_name" VARCHAR(200),
  "review_action" VARCHAR(10),
  "review_note" VARCHAR(500),
  "reviewed_at" TIMESTAMP(3),
  "reviewed_by" VARCHAR(64),
  "reviewed_by_name" VARCHAR(200),
  "approved_at" TIMESTAMP(3),
  "approved_by" VARCHAR(64),
  "deleted_at" TIMESTAMP(3),
  "deleted_by" VARCHAR(64),
  "version" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_by" VARCHAR(64) NOT NULL,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_by" VARCHAR(64) NOT NULL,
  CONSTRAINT "payable_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payable_numbering_id_fkey" FOREIGN KEY ("numbering_id") REFERENCES "partner"."document_numbering"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payable_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "partner"."vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payable_running_no_check" CHECK ("running_no" >= 1),
  CONSTRAINT "payable_grand_total_check" CHECK ("grand_total" > 0),
  CONSTRAINT "payable_line_count_check" CHECK ("line_count" BETWEEN 1 AND 50),
  CONSTRAINT "payable_status_check" CHECK ("status" IN ('DRAFT', 'PENDING_APPROVAL', 'REVISION_REQUESTED', 'APPROVED', 'REJECTED')),
  CONSTRAINT "payable_approved_check" CHECK ((("status" = 'APPROVED') = ("approved_at" IS NOT NULL)) AND (("approved_at" IS NULL) = ("approved_by" IS NULL))),
  CONSTRAINT "payable_submitted_check" CHECK ((("submitted_at" IS NULL) = ("submitted_by" IS NULL))
    AND ("submitted_at" IS NOT NULL OR "submitted_by_name" IS NULL)
    AND ("deleted_at" IS NOT NULL OR "auto_approved" OR (("status" = 'DRAFT') = ("submitted_at" IS NULL)))),
  CONSTRAINT "payable_auto_approved_check" CHECK (NOT "auto_approved" OR ("status" = 'APPROVED' AND "submitted_at" IS NULL AND "review_action" IS NULL)),
  CONSTRAINT "payable_revision_count_check" CHECK ("revision_count" BETWEEN 0 AND 1 AND ("status" <> 'REVISION_REQUESTED' OR "revision_count" = 1)),
  CONSTRAINT "payable_review_check" CHECK (("review_action" IS NULL AND "review_note" IS NULL AND "reviewed_at" IS NULL AND "reviewed_by" IS NULL AND "reviewed_by_name" IS NULL)
    OR ("review_action" IS NOT NULL AND "review_action" IN ('REJECT', 'REVISE') AND "review_note" IS NOT NULL AND char_length(btrim("review_note")) BETWEEN 1 AND 500 AND "reviewed_at" IS NOT NULL AND "reviewed_by" IS NOT NULL)),
  CONSTRAINT "payable_review_status_check" CHECK (("status" <> 'REJECTED' OR "review_action" IS NOT DISTINCT FROM 'REJECT')
    AND ("status" <> 'REVISION_REQUESTED' OR "review_action" IS NOT DISTINCT FROM 'REVISE')
    AND ("review_action" IS DISTINCT FROM 'REJECT' OR "status" = 'REJECTED')),
  CONSTRAINT "payable_deleted_check" CHECK (("deleted_at" IS NULL AND "deleted_by" IS NULL)
    OR ("deleted_at" IS NOT NULL AND "deleted_by" IS NOT NULL
      AND ("status" IN ('DRAFT', 'REVISION_REQUESTED') OR ("status" = 'APPROVED' AND "auto_approved"))))
);
CREATE UNIQUE INDEX "payable_doc_no_key" ON "partner"."payable"("doc_no");
CREATE UNIQUE INDEX "payable_numbering_running_no_key" ON "partner"."payable"("numbering_id", "running_no");
CREATE UNIQUE INDEX "payable_plain_running_no_key" ON "partner"."payable"("running_no") WHERE "numbering_id" IS NULL;
CREATE INDEX "payable_list_idx" ON "partner"."payable"("doc_date" DESC, "created_at" DESC, "id" DESC);
CREATE INDEX "payable_vendor_idx" ON "partner"."payable"("vendor_id", "doc_date" DESC);
CREATE INDEX "payable_deleted_list_idx" ON "partner"."payable"("doc_date" DESC, "created_at" DESC, "id" DESC) WHERE ("deleted_at" IS NOT NULL);
CREATE INDEX "payable_pending_idx" ON "partner"."payable"("submitted_at" ASC, "id" ASC) WHERE ("status" = 'PENDING_APPROVAL' AND "deleted_at" IS NULL);
CREATE INDEX "payable_revision_idx" ON "partner"."payable"("id") WHERE ("status" = 'REVISION_REQUESTED' AND "deleted_at" IS NULL);

-- 3. payable_line (at most 50, one per purchase)
CREATE TABLE "partner"."payable_line" (
  "id" UUID NOT NULL,
  "payable_id" UUID NOT NULL,
  "position" SMALLINT NOT NULL,
  "purchase_id" UUID NOT NULL,
  "purchase_doc_no_snapshot" VARCHAR(40) NOT NULL,
  "purchase_currency_code" CHAR(3) NOT NULL,
  "exchange_rate" DECIMAL(18,6) NOT NULL,
  "paid_amount" DECIMAL(18,2) NOT NULL,
  "paid_amount_doc" DECIMAL(18,2) NOT NULL,
  "remark" VARCHAR(250) NOT NULL DEFAULT '',
  CONSTRAINT "payable_line_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payable_line_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "partner"."payable"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payable_line_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "partner"."purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payable_line_position_check" CHECK ("position" BETWEEN 1 AND 50),
  CONSTRAINT "payable_line_amounts_check" CHECK ("exchange_rate" > 0 AND "paid_amount" > 0 AND "paid_amount_doc" > 0)
);
CREATE UNIQUE INDEX "payable_line_purchase_key" ON "partner"."payable_line"("payable_id", "purchase_id");
CREATE UNIQUE INDEX "payable_line_position_key" ON "partner"."payable_line"("payable_id", "position");
CREATE INDEX "payable_line_purchase_idx" ON "partner"."payable_line"("purchase_id");

-- 4. payable_payment (at most 4, one per method)
CREATE TABLE "partner"."payable_payment" (
  "id" UUID NOT NULL,
  "payable_id" UUID NOT NULL,
  "position" SMALLINT NOT NULL,
  "method" VARCHAR(20) NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "bank_name" VARCHAR(100),
  "paid_at" TIMESTAMPTZ(3),
  "note" VARCHAR(200) NOT NULL DEFAULT '',
  "slip_file_id" UUID,
  CONSTRAINT "payable_payment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payable_payment_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "partner"."payable"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "payable_payment_slip_file_id_fkey" FOREIGN KEY ("slip_file_id") REFERENCES "partner"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payable_payment_position_check" CHECK ("position" BETWEEN 1 AND 4),
  CONSTRAINT "payable_payment_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "payable_payment_method_check" CHECK ("method" IN ('BANK_TRANSFER', 'CASH', 'CARD', 'OTHER')
    AND (("method" = 'BANK_TRANSFER') = ("bank_name" IS NOT NULL AND char_length(btrim("bank_name")) BETWEEN 1 AND 100 AND "paid_at" IS NOT NULL))
    AND ("method" = 'BANK_TRANSFER' OR ("bank_name" IS NULL AND "paid_at" IS NULL AND "slip_file_id" IS NULL))
    AND ("method" <> 'OTHER' OR btrim("note") <> ''))
);
CREATE UNIQUE INDEX "payable_payment_method_key" ON "partner"."payable_payment"("payable_id", "method");
CREATE UNIQUE INDEX "payable_payment_position_key" ON "partner"."payable_payment"("payable_id", "position");
CREATE UNIQUE INDEX "payable_payment_slip_key" ON "partner"."payable_payment"("slip_file_id") WHERE "slip_file_id" IS NOT NULL;

-- 5. Approval type payable (ADR-0061 D6, amends ADR-0050 D1): seeded ON
ALTER TABLE "partner"."approval_setting" DROP CONSTRAINT "approval_setting_type_check";
ALTER TABLE "partner"."approval_setting" ADD CONSTRAINT "approval_setting_type_check" CHECK ("type" IN ('quotation', 'reserve', 'memo-receive', 'memo-return', 'memo-out', 'memo-out-return', 'purchase-order', 'purchase', 'payable'));
INSERT INTO "partner"."approval_setting" ("type", "require_approval", "updated_at") VALUES ('payable', true, now()) ON CONFLICT ("type") DO NOTHING;
