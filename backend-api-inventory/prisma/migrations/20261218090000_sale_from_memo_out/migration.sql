-- sale SA rev 2 / ADR-0069 D1/D8 (BE-SL-205): Sale From Memo Out. Additive only; no existing row is rewritten.
--   sale_line: a fourth source MEMO_OUT naming the Memo Out line (master, no cross-service FK), its Memo Out (Stock Card attribution of
--   the sold part, ADR-0069 D5), the Memo Out number (caption "from MO-xx") and the Memo Out line's net unit price (prefill reference).
--   stock_movement: no kind change (SALE_OUT / SALE_OUT_REVERSAL reused; the own-stock move is memo_out -> sold).
-- Rollback: prisma/rollback/20261218090000_sale_from_memo_out.down.sql (refuses once a MEMO_OUT line exists).
ALTER TABLE "inventory"."sale_line"
  ADD COLUMN "memo_out_line_id" UUID,
  ADD COLUMN "memo_out_id" UUID,
  ADD COLUMN "memo_out_doc_no" VARCHAR(40),
  ADD COLUMN "memo_out_net_unit_price" DECIMAL(18,4);
ALTER TABLE "inventory"."sale_line" DROP CONSTRAINT "sale_line_source_check";
ALTER TABLE "inventory"."sale_line" ADD CONSTRAINT "sale_line_source_check" CHECK (
  ("source" = 'RESERVE' AND "reserve_line_id" IS NOT NULL AND "reserve_id" IS NOT NULL AND "memo_out_line_id" IS NULL)
  OR ("source" = 'STOCK' AND "reserve_line_id" IS NULL AND "reserve_id" IS NULL AND "memo_out_line_id" IS NULL)
  OR ("source" = 'OWN_STOCK' AND "reserve_line_id" IS NULL AND "reserve_id" IS NULL AND "memo_out_line_id" IS NULL)
  OR ("source" = 'MEMO_OUT' AND "memo_out_line_id" IS NOT NULL AND "memo_out_id" IS NOT NULL AND "reserve_line_id" IS NULL AND "reserve_id" IS NULL
      AND "memo_stock_id" IS NULL AND "lot_key" IS NULL));
ALTER TABLE "inventory"."sale_line" DROP CONSTRAINT "sale_line_stock_ref_check";
ALTER TABLE "inventory"."sale_line" ADD CONSTRAINT "sale_line_stock_ref_check" CHECK (
  ("memo_stock_id" IS NOT NULL AND "lot_key" IS NULL AND "stock_count" IS NULL)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NOT NULL AND "lot_key" LIKE 'M%' AND "source" = 'STOCK' AND "stock_count" IS NOT NULL AND "stock_count" >= 1)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NOT NULL AND "lot_key" LIKE 'O%' AND "source" = 'OWN_STOCK' AND "stock_count" IS NOT NULL AND "stock_count" >= 1 AND "load_id" IS NOT NULL)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NULL AND "source" IN ('RESERVE', 'MEMO_OUT')));
CREATE UNIQUE INDEX "sale_line_memo_out_line_key" ON "inventory"."sale_line" ("sale_id", "memo_out_line_id") WHERE "memo_out_line_id" IS NOT NULL;
-- Grants: unchanged (table-level DML of the app role covers the new columns).
