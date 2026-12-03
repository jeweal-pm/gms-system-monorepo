-- os-payable SA rev 1 / ADR-0064 D6 (SA-OP-14): open-Purchase partial index for the O/S Payable report. No backfill.
-- Rollback: prisma/rollback/20261203100000_os_payable.down.sql (drops only this index; no data effect).
CREATE INDEX "purchase_os_payable_idx" ON "partner"."purchase" ("doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND "paid_amount" < "grand_total");
