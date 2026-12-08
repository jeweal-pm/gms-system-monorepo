-- os-payable SA rev 2 / ADR-0064 R2-D7 (SA-OP-24): due-date index over approved live Purchases (open and settled) for the
-- O/S Payable report with a Due from / Due to range. No backfill. The revision 1 index purchase_os_payable_idx is unchanged.
-- Rollback: prisma/rollback/20261207100000_os_payable_due.down.sql (drops only this index; no data effect).
CREATE INDEX "purchase_os_payable_due_idx" ON "partner"."purchase" ("due_date", "id")
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL);
