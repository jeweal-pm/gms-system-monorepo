-- sale SA rev 2 / ADR-0069 D2/D8 (BE-SL-201): Sale From Memo Out. Additive only; no existing row is rewritten (constant defaults).
--   1. memo_out_line / memo_out_line_alloc: the quantity applied Sales took From Memo Out (sold_*); outstanding = qty − returned − sold.
--   2. memo_out_line_open_idx recreated with the new outstanding predicate; memo_out_sale_pick_idx for the Sale picker.
--   3. sale_consumption_line: a third source MEMO_OUT naming the Memo Out line (Memo Stock lines of a Memo Out).
--   4. sale_consumption_own_line: an own-stock row names either a Reserve line or a Memo Out line.
-- Rollback: prisma/rollback/20261218090000_sale_from_memo_out.down.sql (refuses once a Sale took anything From Memo Out).

-- 1. Sold quantity on the Memo Out line and its allocation rows.
ALTER TABLE "partner"."memo_out_line" ADD COLUMN "sold_pcs" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "sold_weight_ct" DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE "partner"."memo_out_line" ADD CONSTRAINT "memo_out_line_sold_check" CHECK (
  "sold_pcs" >= 0 AND "sold_weight_ct" >= 0 AND "returned_pcs" + "sold_pcs" <= "pcs" AND "returned_weight_ct" + "sold_weight_ct" <= "weight_ct");
ALTER TABLE "partner"."memo_out_line_alloc" ADD COLUMN "sold_pcs" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "sold_weight_ct" DECIMAL(12,3) NOT NULL DEFAULT 0;
ALTER TABLE "partner"."memo_out_line_alloc" ADD CONSTRAINT "memo_out_line_alloc_sold_check" CHECK (
  "sold_pcs" >= 0 AND "sold_weight_ct" >= 0 AND "settled_pcs" + "sold_pcs" <= "pcs" AND "settled_weight_ct" + "sold_weight_ct" <= "weight_ct");

-- 2. Open lines (Memo Out Return picker, Memo Outstanding › Customer, Sale picker) exclude what was sold.
DROP INDEX "partner"."memo_out_line_open_idx";
CREATE INDEX "memo_out_line_open_idx" ON "partner"."memo_out_line" ("memo_out_id")
  WHERE ("memo_stock_id" IS NOT NULL OR "own_stock_id" IS NOT NULL OR "lot_key" IS NOT NULL)
    AND ("returned_pcs" + "sold_pcs" < "pcs" OR "returned_weight_ct" + "sold_weight_ct" < "weight_ct");
CREATE INDEX "memo_out_sale_pick_idx" ON "partner"."memo_out" ("customer_id", "currency_code", "doc_date", "id")
  WHERE "status" = 'APPROVED' AND "deleted_at" IS NULL;

-- 3. Consumption lines of Memo Stock taken From Memo Out.
ALTER TABLE "partner"."sale_consumption_line" ADD COLUMN "memo_out_line_id" UUID;
ALTER TABLE "partner"."sale_consumption_line" ADD CONSTRAINT "sale_consumption_line_memo_out_line_fkey"
  FOREIGN KEY ("memo_out_line_id") REFERENCES "partner"."memo_out_line" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner"."sale_consumption_line" DROP CONSTRAINT "sale_consumption_line_source_check";
ALTER TABLE "partner"."sale_consumption_line" ADD CONSTRAINT "sale_consumption_line_source_check" CHECK (
  ("source" = 'RESERVE' AND "reserve_line_id" IS NOT NULL AND "memo_out_line_id" IS NULL)
  OR ("source" = 'MEMO_OUT' AND "memo_out_line_id" IS NOT NULL AND "reserve_line_id" IS NULL)
  OR ("source" = 'STOCK' AND "reserve_line_id" IS NULL AND "memo_out_line_id" IS NULL));
CREATE INDEX "sale_consumption_line_memo_out_line_idx" ON "partner"."sale_consumption_line" ("memo_out_line_id") WHERE "memo_out_line_id" IS NOT NULL;

-- 4. Own-stock settlements of Memo Out lines.
ALTER TABLE "partner"."sale_consumption_own_line" ALTER COLUMN "reserve_line_id" DROP NOT NULL;
ALTER TABLE "partner"."sale_consumption_own_line" ADD COLUMN "memo_out_line_id" UUID;
ALTER TABLE "partner"."sale_consumption_own_line" ADD CONSTRAINT "sale_consumption_own_line_memo_out_line_fkey"
  FOREIGN KEY ("memo_out_line_id") REFERENCES "partner"."memo_out_line" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partner"."sale_consumption_own_line" ADD CONSTRAINT "sale_consumption_own_line_source_check" CHECK (("reserve_line_id" IS NULL) <> ("memo_out_line_id" IS NULL));
CREATE INDEX "sale_consumption_own_line_memo_out_line_idx" ON "partner"."sale_consumption_own_line" ("memo_out_line_id") WHERE "memo_out_line_id" IS NOT NULL;
-- Grants: unchanged (table-level DML of the app role covers the new columns).
