-- Rollback of 20261208090000_own_lot_key_guard (lot-based-stock Revision 2): the migration only checks data (no schema change), so
-- there is nothing to undo. Roll back inventory 20261208090000_own_lot_key_without_price first (its own rule applies). To re-apply:
-- DELETE FROM "partner"."_prisma_migrations" WHERE migration_name = '20261208090000_own_lot_key_guard';
SELECT 1;
