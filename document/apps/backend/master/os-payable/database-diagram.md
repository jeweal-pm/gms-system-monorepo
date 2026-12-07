# Database diagram: master / os-payable

- SA revision 1 (approved 2026-12-03); ADR-0064 D6, SA-OP-14.
- Schema owner: `backend-api-master` (schema `partner`). The report reads; it never writes. No new column: the counters already exist (ADR-0061 D4, migration `20261201090000_payable`).

## Affected model (existing, unchanged columns)

```mermaid
erDiagram
  COMPANY_PROFILE ||..o{ PURCHASE : "currency_code = company currency (rate 1)"
  PURCHASE ||--|{ PURCHASE_LINE : "has (CASCADE)"
  PURCHASE ||--o{ PAYABLE_LINE : "paid by (purchase_id, RESTRICT)"
  PAYABLE ||--|{ PAYABLE_LINE : "has (CASCADE)"

  COMPANY_PROFILE {
    smallint id PK "single row, id = 1"
    char currency_code
  }
  PURCHASE {
    uuid id PK
    varchar doc_no UK
    date doc_date
    date due_date "NOT NULL"
    varchar status "APPROVED listed"
    timestamp deleted_at "NOT NULL = excluded"
    uuid vendor_id FK
    varchar vendor_code_snapshot
    varchar vendor_name_snapshot
    varchar ref
    char currency_code
    numeric exchange_rate "18,6; NULL = company currency"
    numeric grand_total "18,2"
    numeric paid_amount "18,2 APPROVED payables (purchase ccy)"
    numeric payable_reserved_amount "18,2 PENDING + REVISION"
    smallint line_count
  }
  PURCHASE_LINE {
    uuid id PK
    uuid purchase_id FK
    smallint position
    varchar stone_code_snapshot "'' when none"
  }
  PAYABLE {
    uuid id PK
    varchar doc_no UK
    date doc_date
    varchar status
    timestamp deleted_at
  }
  PAYABLE_LINE {
    uuid id PK
    uuid payable_id FK
    uuid purchase_id FK
    numeric exchange_rate
    numeric paid_amount "company, typed"
    numeric paid_amount_doc "purchase currency"
    varchar remark
  }
```

CHECK in force: `purchase_payable_amounts_check` (`paid ≥ 0`, `reserved ≥ 0`, `paid + reserved ≤ grand_total`) — so `balance_doc = grand_total − paid_amount ≥ reserved ≥ 0`.

## Indexes

| Index | Status | Use |
|---|---|---|
| `purchase_os_payable_idx` ON `purchase (doc_date DESC, id DESC)` WHERE `status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total` | **new** | rows / options base scan (open set only) |
| `purchase_vendor_idx (vendor_id, doc_date DESC)` | existing | `vendorIds` filter (planner choice, BitmapAnd with the new index) |
| `purchase_payable_open_idx (vendor_id, doc_date DESC, id DESC) WHERE … paid + reserved < grand_total` | existing, not used | Payable picker; excludes fully reserved Purchases, so it cannot serve SA-OP-02 |
| `payable_line_purchase_idx (purchase_id)` + `payable_pkey` | existing | `payableCount` lateral (page rows) and `payables` expansion |
| `purchase_line_position_key (purchase_id, position)` | existing | stone-code `EXISTS` for `q` and the first / extra stone-code lateral |
| `company_profile_pkey` | existing | 1-row currency subselect |

No index for `due_date` / amount sorts: they sort the materialized open set in memory (≤ 20,000 rows estimated; verified by PF-OP-03).

## Migration, backfill, rollback

- `backend-api-master/prisma/migrations/20261203100000_os_payable/migration.sql`:

```sql
-- os-payable SA rev 1 / ADR-0064 D6: open-Purchase partial index for the O/S Payable report. No backfill.
CREATE INDEX "purchase_os_payable_idx" ON "partner"."purchase" ("doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND "paid_amount" < "grand_total");
```

- `schema.prisma` (preview `partialIndexes`, repository convention): on `Purchase`, `@@index([docDate(sort: Desc), id(sort: Desc)], where: raw("<predicate as PostgreSQL prints it>"), map: "purchase_os_payable_idx")`, so `prisma migrate diff` shows no difference for it.
- Backfill: none. Rollback `backend-api-master/prisma/rollback/20261203100000_os_payable.down.sql`: `DROP INDEX IF EXISTS "partner"."purchase_os_payable_idx";` (no data effect).
- Lock: plain `CREATE INDEX` inside the migration transaction takes a `SHARE` lock on `purchase` for the build (writes wait). Purchase is small today; PF-OP-04 records the build time on the seed. If production `purchase` exceeds ~500,000 rows before deploy, run it as `CREATE INDEX CONCURRENTLY` outside a transaction instead (no contract change).

## Revision 2 (approved 2026-12-07; ADR-0064 R2-D7, SA-OP-24)

No column, constraint or table change. One additive partial index:

| Index | Status | Use |
|---|---|---|
| `purchase_os_payable_due_idx` ON `purchase (due_date, id)` WHERE `status = 'APPROVED' AND deleted_at IS NULL` | **new (rev 2)** | `rows` / `options` base scan when `dueFrom` / `dueTo` are given (≤ 367 days; open and settled Purchases) |
| `purchase_os_payable_idx` | existing (rev 1) | unchanged; base scan without a range |

Settled = `paid_amount = grand_total` (CHECK `paid + reserved ≤ grand_total` ⇒ pending 0); `grand_total > 0` evaluated on the qualified rows.

- `backend-api-master/prisma/migrations/20261207100000_os_payable_due/migration.sql`:

```sql
-- os-payable SA rev 2 / ADR-0064 R2-D7: due-date index over approved live Purchases for the ranged O/S Payable report. No backfill.
CREATE INDEX "purchase_os_payable_due_idx" ON "partner"."purchase" ("due_date", "id")
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL);
```

- `schema.prisma`: `@@index([dueDate, id], where: raw("<predicate as PostgreSQL prints it>"), map: "purchase_os_payable_due_idx")` on `Purchase` (`prisma migrate diff` empty).
- Rollback `backend-api-master/prisma/rollback/20261207100000_os_payable_due.down.sql`: `DROP INDEX IF EXISTS "partner"."purchase_os_payable_due_idx";`.
- Lock / size: as rev 1 (short `SHARE` lock; `CONCURRENTLY` above ~500,000 rows); PF-OP-08 records the build time.
