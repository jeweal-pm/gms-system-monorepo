-- os-receivable SA rev 1 / ADR-0063 D6 (SA-OR-14), BE-OR-001, owner approval 2026-12-03 (Q1: Balance counts APPROVED receivables only).
-- Additive: one partial index over the open Sales of the O/S Receivable report (APPROVED, live, not provisional, balance > 0). No backfill,
-- no data change. A plain CREATE INDEX takes a SHARE lock on "sale" for the build (writes wait); if production "sale" exceeds ~500,000 rows
-- before deploy, run it as CREATE INDEX CONCURRENTLY outside a transaction instead (database-diagram.md).
-- Rollback: prisma/rollback/20261203090000_os_receivable.down.sql (drops only this index).
CREATE INDEX "sale_os_receivable_idx" ON "inventory"."sale" ("doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND NOT "provisional" AND "received_amount" < "grand_total");
