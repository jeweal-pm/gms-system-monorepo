-- Rollback of 20261218090000_sale_from_memo_out (sale SA rev 2 / ADR-0069): refuses once a Sale took anything From Memo Out
-- (forward-fix only afterwards). Roll back inventory 20261218090000_sale_from_memo_out first. Then:
--   DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261218090000_sale_from_memo_out';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM "partner"."memo_out_line" WHERE "sold_pcs" > 0 OR "sold_weight_ct" > 0)
    OR EXISTS (SELECT 1 FROM "partner"."sale_consumption_line" WHERE "source" = 'MEMO_OUT')
    OR EXISTS (SELECT 1 FROM "partner"."sale_consumption_own_line" WHERE "memo_out_line_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'sale_from_memo_out rollback refused: Sales took stock From Memo Out';
  END IF;
END $$;
DROP INDEX "partner"."sale_consumption_own_line_memo_out_line_idx";
ALTER TABLE "partner"."sale_consumption_own_line" DROP CONSTRAINT "sale_consumption_own_line_source_check";
ALTER TABLE "partner"."sale_consumption_own_line" DROP CONSTRAINT "sale_consumption_own_line_memo_out_line_fkey";
ALTER TABLE "partner"."sale_consumption_own_line" DROP COLUMN "memo_out_line_id";
ALTER TABLE "partner"."sale_consumption_own_line" ALTER COLUMN "reserve_line_id" SET NOT NULL;
DROP INDEX "partner"."sale_consumption_line_memo_out_line_idx";
ALTER TABLE "partner"."sale_consumption_line" DROP CONSTRAINT "sale_consumption_line_source_check";
ALTER TABLE "partner"."sale_consumption_line" ADD CONSTRAINT "sale_consumption_line_source_check" CHECK (
  ("source" = 'RESERVE' AND "reserve_line_id" IS NOT NULL) OR ("source" = 'STOCK' AND "reserve_line_id" IS NULL));
ALTER TABLE "partner"."sale_consumption_line" DROP CONSTRAINT "sale_consumption_line_memo_out_line_fkey";
ALTER TABLE "partner"."sale_consumption_line" DROP COLUMN "memo_out_line_id";
DROP INDEX "partner"."memo_out_sale_pick_idx";
DROP INDEX "partner"."memo_out_line_open_idx";
CREATE INDEX "memo_out_line_open_idx" ON "partner"."memo_out_line" ("memo_out_id")
  WHERE ("memo_stock_id" IS NOT NULL OR "own_stock_id" IS NOT NULL OR "lot_key" IS NOT NULL) AND ("returned_pcs" < "pcs" OR "returned_weight_ct" < "weight_ct");
ALTER TABLE "partner"."memo_out_line_alloc" DROP CONSTRAINT "memo_out_line_alloc_sold_check";
ALTER TABLE "partner"."memo_out_line_alloc" DROP COLUMN "sold_pcs", DROP COLUMN "sold_weight_ct";
ALTER TABLE "partner"."memo_out_line" DROP CONSTRAINT "memo_out_line_sold_check";
ALTER TABLE "partner"."memo_out_line" DROP COLUMN "sold_pcs", DROP COLUMN "sold_weight_ct";
