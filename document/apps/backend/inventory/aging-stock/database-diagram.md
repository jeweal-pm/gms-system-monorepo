# Database diagram: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Schema owner: `backend-api-inventory` (`inventory`). Auth grants: `backend-api-auth` (`auth`), see [authorization](authorization.md).
- ADR: [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) D3/D4/D8.

## Entities (existing, with the proposed columns marked NEW)

```mermaid
erDiagram
  stock {
    uuid id PK
    varchar stock_id UK
    uuid load_id
    varchar status "ACTIVE | REVERSED"
    varchar location
    varchar lot
    varchar price_unit "PER_CT | PER_PCS"
    int on_hand_pcs
    numeric on_hand_weight_ct
    int reserved_pcs
    numeric reserved_weight_ct
    numeric sale_price
    varchar vendor_name_snapshot
    date ref_doc_date "original Load date"
    varchar ref_doc_no "Load no."
    varchar item_key "generated (ADR-0057)"
    uuid transferred_from_uuid FK
    date aging_start_date "NEW, NOT NULL, >= ref_doc_date"
    varchar aging_start_kind "NEW, LOAD | TRANSFER | MERGE_SPLIT"
  }
  stock_transfer {
    uuid id PK
    date doc_date "restart day"
    timestamptz applied_at
  }
  stock_transfer_line {
    uuid id PK
    uuid transfer_id FK
    uuid from_stock_uuid FK
    uuid new_stock_uuid FK
    varchar to_location
  }
  merge_split {
    uuid id PK
    varchar mode "SPLIT | MERGE"
    date doc_date "restart day"
    timestamptz applied_at
  }
  merge_split_source {
    uuid id PK
    uuid merge_split_id FK
    uuid stock_uuid FK
  }
  merge_split_result {
    uuid id PK
    uuid merge_split_id FK
    uuid source_id FK "Split only"
    uuid stock_uuid FK "created stock"
    varchar location
  }
  sale_line {
    uuid id PK
    uuid sale_id FK
    varchar item_key "indexed (ADR-0057)"
    numeric unit_price
  }
  sale {
    uuid id PK
    varchar status
    date doc_date
    numeric exchange_rate
  }
  stock_transfer ||--o{ stock_transfer_line : has
  stock_transfer_line }o--|| stock : "from"
  stock_transfer_line |o--o| stock : "creates"
  merge_split ||--o{ merge_split_source : has
  merge_split ||--o{ merge_split_result : has
  merge_split_source }o--|| stock : "consumes"
  merge_split_result |o--o| stock : "creates"
  sale ||--o{ sale_line : has
  sale_line }o..o{ stock : "same item_key (Last sale)"
```

## Migration `20261201100000_aging_stock` (inventory, additive)

```sql
ALTER TABLE "inventory"."stock" ADD COLUMN "aging_start_date" date, ADD COLUMN "aging_start_kind" varchar(12);

-- 1. every row: the Load date
UPDATE "inventory"."stock" SET "aging_start_date" = "ref_doc_date", "aging_start_kind" = 'LOAD';

-- 2. rows created by a transfer (independent of the source)
UPDATE "inventory"."stock" s
SET "aging_start_date" = greatest(s."ref_doc_date", t."doc_date"),
    "aging_start_kind" = CASE WHEN t."doc_date" > s."ref_doc_date" THEN 'TRANSFER' ELSE 'LOAD' END
FROM "inventory"."stock_transfer_line" l JOIN "inventory"."stock_transfer" t ON t."id" = l."transfer_id"
WHERE l."new_stock_uuid" = s."id";

-- 3. Merge/Split results in apply order (a result can be a source only of a later document)
DO $$ DECLARE d record; BEGIN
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
      ORDER BY src."aging_start_date", src."stock_id" LIMIT 1
    ) inh ON true
    WHERE r."merge_split_id" = d."id" AND r."stock_uuid" = s."id";
  END LOOP;
END $$;
-- Note: results of a reversed-and-re-applied document point to the latest stock_uuid; earlier result stocks are REVERSED
-- and keep step-1 values (never listed).

ALTER TABLE "inventory"."stock"
  ALTER COLUMN "aging_start_date" SET NOT NULL,
  ALTER COLUMN "aging_start_kind" SET NOT NULL,
  ADD CONSTRAINT "stock_aging_start_kind_check" CHECK ("aging_start_kind" IN ('LOAD', 'TRANSFER', 'MERGE_SPLIT')),
  ADD CONSTRAINT "stock_aging_start_date_check" CHECK ("aging_start_date" >= "ref_doc_date");

CREATE INDEX "stock_aging_idx" ON "inventory"."stock" ("aging_start_date", "stock_id")
  WHERE "status" = 'ACTIVE' AND ("on_hand_pcs" + "reserved_pcs" > 0 OR "on_hand_weight_ct" + "reserved_weight_ct" > 0);
```

- The Merge/Split source location used by the backfill is the source row's current `location`, which Merge/Split never changes (ADR-0060 merge/split D10); a Load-edit correction of a source after the Merge/Split is impossible because a consumed source is "used".
- Locking: one transaction; `stock` is small (≤ 50,000 rows assumed); a full-table UPDATE rewrites it once (as the `card_key` / `item_key` migrations did). Run in the one-off migrate job (`gms_inventory_migrator`) with the service stopped or idle, like previous inventory migrations.
- Prisma: `schema.prisma` gains `aging_start_date DateTime @db.Date` and `aging_start_kind String @db.VarChar(12)` with doc comments and `@@index([aging_start_date, stock_id], map: "stock_aging_idx", where: raw(...))` (`partialIndexes` preview already on).
- Roles: the inventory app role already has SELECT / INSERT / UPDATE on `stock`; no grant change.

## Rollback `prisma/rollback/20261201100000_aging_stock.down.sql`

```sql
DROP INDEX IF EXISTS "inventory"."stock_aging_idx";
ALTER TABLE "inventory"."stock" DROP CONSTRAINT IF EXISTS "stock_aging_start_date_check",
  DROP CONSTRAINT IF EXISTS "stock_aging_start_kind_check",
  DROP COLUMN IF EXISTS "aging_start_kind", DROP COLUMN IF EXISTS "aging_start_date";
```

Rollback requires the writer code of the previous release (writers that set the columns fail once they are dropped). Nothing else reads the columns.

## Auth schema (no structural change)

`auth."UserPermission"` gets rows for `menu_key = 'aging-stock'` from migration `20261201100000_aging_stock_grants` ([authorization](authorization.md#grant-migration)). No table, column or view change; `auth.current_authorization` is unchanged.
