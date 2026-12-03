-- Rollback of 20261203090000_os_receivable (os-receivable ADR-0063 D6): drops the O/S Receivable partial index only; no data effect.
-- The report still answers without it (slower base scan). Run manually as gms_inventory_migrator, then remove the migration row:
-- DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261203090000_os_receivable';
DROP INDEX IF EXISTS "inventory"."sale_os_receivable_idx";
