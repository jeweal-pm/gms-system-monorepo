-- Rollback of 20261221090000_stock_hold_unit_price (stock-value SA rev 6). Deploy the previous inventory image first (it never reads the
-- column). Then:
--   DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261221090000_stock_hold_unit_price';
ALTER TABLE "inventory"."stock_hold" DROP CONSTRAINT "stock_hold_unit_price_check";
ALTER TABLE "inventory"."stock_hold" DROP COLUMN "unit_price_base";
