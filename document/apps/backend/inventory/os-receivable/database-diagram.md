# Database diagram: inventory / os-receivable

- SA revision 1 (approved 2026-12-03); ADR-0063 D6, SA-OR-14.
- Schema owner: `backend-api-inventory` (schema `inventory`). The report reads; it never writes.

## Affected model (existing, unchanged columns)

```mermaid
erDiagram
  SALE ||--|{ SALE_LINE : "has (CASCADE)"
  SALE ||--o{ RECEIVABLE_LINE : "settled by (sale_id, RESTRICT)"
  RECEIVABLE ||--|{ RECEIVABLE_LINE : "has (CASCADE)"

  SALE {
    uuid id PK
    varchar doc_no UK
    date doc_date
    date due_date "NOT NULL"
    varchar status "APPROVED listed"
    boolean provisional "true = excluded"
    varchar sync_state "SYNCING = syncPending"
    timestamptz deleted_at "NOT NULL = excluded"
    uuid customer_id "master id, no FK"
    varchar customer_code_snapshot
    varchar customer_name_snapshot
    varchar ref
    char currency_code
    numeric exchange_rate "18,6; NULL = company currency"
    numeric grand_total "18,2"
    numeric received_amount "18,2 APPROVED receivables"
    numeric receivable_reserved_amount "18,2 PENDING + REVISION"
    smallint line_count
  }
  SALE_LINE {
    uuid id PK
    uuid sale_id FK
    smallint position
    varchar stone_code "'' when none"
  }
  RECEIVABLE {
    uuid id PK
    varchar doc_no UK
    date doc_date
    varchar status
    timestamptz deleted_at
  }
  RECEIVABLE_LINE {
    uuid id PK
    uuid receivable_id FK
    uuid sale_id FK
    numeric exchange_rate
    numeric received_amount "company, typed"
    numeric received_amount_doc "sale currency"
    varchar remark
  }
```

CHECK in force: `sale_receivable_amounts_check` (`0 ≤ received`, `0 ≤ reserved`, `received + reserved ≤ grand_total`) — so `balance_doc = grand_total − received_amount ≥ reserved ≥ 0`.

## Indexes

| Index | Status | Use |
|---|---|---|
| `sale_os_receivable_idx` ON `sale (doc_date DESC, id DESC)` WHERE `status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount < grand_total` | **new** | rows / options base scan (open set only; default sort order) |
| `sale_customer_idx (customer_id, doc_date DESC)` | existing | `customerIds` filter (planner choice) |
| `sale_receivable_open_idx` | existing, not used | its predicate also excludes fully reserved Sales (SQ-OR-01 alternative would use it instead and drop the new index) |
| `receivable_line_sale_idx (sale_id)` + `receivable_pkey` | existing | `receivableCount` lateral (page rows) and `receivables` expansion |
| `sale_line_position_key (sale_id, position)` | existing | stone-code `EXISTS` for `q` and the first / extra stone-code lateral (page rows) |

No index for `due_date` / amount sorts: they sort the materialized open set in memory (≤ 20,000 rows estimated; 4 MB `work_mem` verified by PF-OR-03).

## Migration, backfill, rollback

- `prisma/migrations/20261203090000_os_receivable/migration.sql`:

```sql
-- os-receivable SA rev 1 / ADR-0063 D6: open-Sale partial index for the O/S Receivable report. No backfill.
CREATE INDEX "sale_os_receivable_idx" ON "inventory"."sale" ("doc_date" DESC, "id" DESC)
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND NOT "provisional" AND "received_amount" < "grand_total");
```

- `schema.prisma` (preview `partialIndexes`, the repository convention): on `sale`, `@@index([doc_date(sort: Desc), id(sort: Desc)], map: "sale_os_receivable_idx", where: raw("<predicate as PostgreSQL prints it>"))`, so `prisma migrate diff` stays empty.
- Backfill: none. Rollback `prisma/rollback/20261203090000_os_receivable.down.sql`: `DROP INDEX IF EXISTS "inventory"."sale_os_receivable_idx";` (no data effect).
- Lock: plain `CREATE INDEX` inside the migration transaction takes a `SHARE` lock on `sale` for the build (writes wait). Sale is small today; PF-OR-04 records the build time on the seed. If production `sale` exceeds ~500,000 rows before deploy, infra/backend run it as `CREATE INDEX CONCURRENTLY` outside a transaction instead (no contract change).

## Revision 2 (approved 2026-12-07; ADR-0063 R2-D7, SA-OR-24)

No column, constraint or table change. One additive partial index for the due-date range (open + settled Sales):

| Index | Status | Use |
|---|---|---|
| `sale_os_receivable_due_idx` ON `sale (due_date, id)` WHERE `status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional` | **new (rev 2)** | `rows` / `options` base scan when `dueFrom` / `dueTo` are given (range scan ≤ 367 days; open and settled Sales) |
| `sale_os_receivable_idx` | existing (rev 1) | unchanged; base scan when no range is given |

`grand_total > 0` and the open / settled split are evaluated on the index-qualified rows (not in the index predicate), so one index serves `all` / `notSettled` / `settled`. The settled condition `received_amount = grand_total` relies on the existing `sale_receivable_amounts_check` (`received + reserved ≤ grand_total`), which also makes a settled row's reserved (pending) 0.

- `prisma/migrations/20261207090000_os_receivable_due/migration.sql`:

```sql
-- os-receivable SA rev 2 / ADR-0063 R2-D7: due-date index over approved live Sales for the ranged O/S Receivable report. No backfill.
CREATE INDEX "sale_os_receivable_due_idx" ON "inventory"."sale" ("due_date", "id")
  WHERE ("status" = 'APPROVED' AND "deleted_at" IS NULL AND NOT "provisional");
```

- `schema.prisma`: `@@index([due_date, id], map: "sale_os_receivable_due_idx", where: raw("<predicate as PostgreSQL prints it>"))` on `sale`, so `prisma migrate diff` stays empty.
- Rollback `prisma/rollback/20261207090000_os_receivable_due.down.sql`: `DROP INDEX IF EXISTS "inventory"."sale_os_receivable_due_idx";` (no data effect; the ranged query then falls back to a slower plan, contract unchanged).
- Lock / size: plain `CREATE INDEX` in the migration transaction (short `SHARE` lock, as rev 1); one entry per approved live Sale (≈ 10 MB at 200,000 Sales). Same `CONCURRENTLY` fallback rule as rev 1 above ~500,000 Sales. PF-OR-08 records the build time.
