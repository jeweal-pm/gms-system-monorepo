-- os-receivable SA rev 2 / ADR-0063 R2-D7 (SA-OR-24), BE-OR-006, owner approval 2026-12-07 ("ตามแนะนำ อนุมัติ" + settled-in-range addition).
-- Additive: one partial index over the approved live non-provisional Sales by due date, for the ranged O/S Receivable report (open and
-- settled Sales due in the range). No column / constraint / table change, no backfill, no data change. A plain CREATE INDEX takes a SHARE
-- lock on "sale" for the build (writes wait); if production "sale" exceeds ~500,000 rows before deploy, run it as CREATE INDEX
-- CONCURRENTLY outside a transaction instead (database-diagram.md).
-- Rollback: prisma/rollback/20261207090000_os_receivable_due.down.sql (drops only this index).
CREATE INDEX "sale_os_receivable_due_idx" ON "inventory"."sale" ("due_date", "id")
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND NOT "provisional");
