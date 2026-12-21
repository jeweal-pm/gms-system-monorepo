-- stock-value SA rev 6 D-R6-3 (BE-SV-601): the Reserve's own unit price per held stock, company currency, per the stock's price_unit.
-- Additive only: a NULL column (no rewrite, no default), a CHECK >= 0 and no index (read through stock_hold_stock_idx). Master sends it
-- in the hold request of a `reserve` (outside the request hash); NULL = not sent yet (Stock Value falls back to the card price).
-- Rollback: prisma/rollback/20261221090000_stock_hold_unit_price.down.sql (no data depends on it; Stock Value falls back to the card price).
ALTER TABLE "inventory"."stock_hold" ADD COLUMN "unit_price_base" DECIMAL(18,4);
ALTER TABLE "inventory"."stock_hold" ADD CONSTRAINT "stock_hold_unit_price_check" CHECK ("unit_price_base" IS NULL OR "unit_price_base" >= 0);
-- Grants: unchanged (table-level DML of the app role covers the new column).
