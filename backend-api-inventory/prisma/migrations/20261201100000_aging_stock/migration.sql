-- aging-stock SA rev 1 / ADR-0061 D3/D4/D8, BE-AG-001, owner approval 2026-12-01.
-- Additive: two columns on "stock" (the day aging counts from and why), backfilled once in apply order, then NOT NULL + CHECKs,
-- and the partial index of the Aging Stock list. Writers (stock.ts / transfer.ts / convert.ts) set both columns from now on.
-- Rollback: prisma/rollback/20261201100000_aging_stock.down.sql (needs the writer code of the previous release).

ALTER TABLE "inventory"."stock" ADD COLUMN "aging_start_date" date, ADD COLUMN "aging_start_kind" varchar(12);

-- 1. every row: the Load date
UPDATE "inventory"."stock" SET "aging_start_date" = "ref_doc_date", "aging_start_kind" = 'LOAD';

-- 2. rows created by a transfer (independent of the source): the transfer document date, never before the Load date
UPDATE "inventory"."stock" s
SET "aging_start_date" = greatest(s."ref_doc_date", t."doc_date"),
    "aging_start_kind" = CASE WHEN t."doc_date" > s."ref_doc_date" THEN 'TRANSFER' ELSE 'LOAD' END
FROM "inventory"."stock_transfer_line" l JOIN "inventory"."stock_transfer" t ON t."id" = l."transfer_id"
WHERE l."new_stock_uuid" = s."id";

-- 3. Merge/Split results in apply order (a result can be a source only of a later document): inherit the earliest start of the
--    sources at the result's location, else restart on the document date.
DO $$
DECLARE d record;
BEGIN
  FOR d IN SELECT "id", "mode", "doc_date" FROM "inventory"."merge_split" WHERE "applied_at" IS NOT NULL ORDER BY "applied_at", "id" LOOP
    UPDATE "inventory"."stock" s SET
      "aging_start_date" = COALESCE(inh."aging_start_date", greatest(s."ref_doc_date", d."doc_date")),
      "aging_start_kind" = COALESCE(inh."aging_start_kind", CASE WHEN d."doc_date" > s."ref_doc_date" THEN 'MERGE_SPLIT' ELSE 'LOAD' END)
    FROM "inventory"."merge_split_result" r
    LEFT JOIN LATERAL (
      SELECT src."aging_start_date", src."aging_start_kind"
      FROM "inventory"."merge_split_source" ms JOIN "inventory"."stock" src ON src."id" = ms."stock_uuid"
      WHERE ms."merge_split_id" = d."id" AND (d."mode" = 'MERGE' OR ms."id" = r."source_id")
        AND upper(btrim(src."location")) = upper(btrim(r."location"))
      ORDER BY src."aging_start_date", src."stock_id"
      LIMIT 1
    ) inh ON true
    WHERE r."merge_split_id" = d."id" AND r."stock_uuid" = s."id";
  END LOOP;
END $$;
-- Results of a reversed-and-re-applied document point to the latest stock_uuid; earlier result stocks are REVERSED and keep the
-- step-1 values (never listed).

ALTER TABLE "inventory"."stock"
  ALTER COLUMN "aging_start_date" SET NOT NULL,
  ALTER COLUMN "aging_start_kind" SET NOT NULL,
  ADD CONSTRAINT "stock_aging_start_kind_check" CHECK ("aging_start_kind" IN ('LOAD', 'TRANSFER', 'MERGE_SPLIT')),
  ADD CONSTRAINT "stock_aging_start_date_check" CHECK ("aging_start_date" >= "ref_doc_date");

CREATE INDEX "stock_aging_idx" ON "inventory"."stock" ("aging_start_date", "stock_id")
  WHERE "status" = 'ACTIVE' AND ("on_hand_pcs" + "reserved_pcs" > 0 OR "on_hand_weight_ct" + "reserved_weight_ct" > 0);
