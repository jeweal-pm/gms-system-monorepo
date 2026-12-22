-- Rollback of 20261218090000_sale_from_memo_out (sale SA rev 2 / ADR-0069): refuses once a Sale line was taken From Memo Out (the
-- ledger is append-only; forward-fix only afterwards). Roll back before master 20261218090000_sale_from_memo_out. Then:
--   DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261218090000_sale_from_memo_out';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "inventory"."sale_line" WHERE "source" = 'MEMO_OUT') THEN RAISE EXCEPTION 'sale_from_memo_out rollback refused: MEMO_OUT sale lines exist'; END IF;
END $$;
DROP INDEX "inventory"."sale_line_memo_out_line_key";
ALTER TABLE "inventory"."sale_line" DROP CONSTRAINT "sale_line_stock_ref_check";
ALTER TABLE "inventory"."sale_line" ADD CONSTRAINT "sale_line_stock_ref_check" CHECK (
  ("memo_stock_id" IS NOT NULL AND "lot_key" IS NULL AND "stock_count" IS NULL)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NOT NULL AND "lot_key" LIKE 'M%' AND "source" = 'STOCK' AND "stock_count" IS NOT NULL AND "stock_count" >= 1)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NOT NULL AND "lot_key" LIKE 'O%' AND "source" = 'OWN_STOCK' AND "stock_count" IS NOT NULL AND "stock_count" >= 1 AND "load_id" IS NOT NULL)
  OR ("memo_stock_id" IS NULL AND "lot_key" IS NULL AND "source" = 'RESERVE'));
ALTER TABLE "inventory"."sale_line" DROP CONSTRAINT "sale_line_source_check";
ALTER TABLE "inventory"."sale_line" ADD CONSTRAINT "sale_line_source_check" CHECK (
  ("source" = 'RESERVE' AND "reserve_line_id" IS NOT NULL AND "reserve_id" IS NOT NULL)
  OR ("source" = 'STOCK' AND "reserve_line_id" IS NULL AND "reserve_id" IS NULL)
  OR ("source" = 'OWN_STOCK' AND "reserve_line_id" IS NULL AND "reserve_id" IS NULL));
ALTER TABLE "inventory"."sale_line" DROP COLUMN "memo_out_line_id", DROP COLUMN "memo_out_id", DROP COLUMN "memo_out_doc_no", DROP COLUMN "memo_out_net_unit_price";
