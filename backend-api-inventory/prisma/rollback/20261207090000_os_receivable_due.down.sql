-- Rollback of 20261207090000_os_receivable_due (os-receivable ADR-0063 R2-D7): drops the O/S Receivable due-date partial index only; no
-- data effect. The ranged report still answers without it (slower base scan; contract unchanged). Run manually as gms_inventory_migrator,
-- then remove the migration row:
-- DELETE FROM "inventory"."_prisma_migrations" WHERE migration_name = '20261207090000_os_receivable_due';
DROP INDEX IF EXISTS "inventory"."sale_os_receivable_due_idx";
