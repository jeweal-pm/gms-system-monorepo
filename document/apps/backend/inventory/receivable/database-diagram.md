# Database diagram: receivable (SA revision 1, 2026-12-02, pending-review)

Schema `inventory`, owned by `backend-api-inventory`. Decisions: [decisions.md](decisions.md) SA-RC-02/03/05/06/07/08/20. Sale tables: [sale database diagram](../sale/database-diagram.md). Mirrors the Payable model ([payable database diagram](../../master/payable/database-diagram.md)).

```mermaid
erDiagram
  sale ||--o{ receivable_line : "sale_id (RESTRICT)"
  receivable ||--|{ receivable_line : "has (CASCADE)"
  receivable ||--|{ receivable_payment : "has (CASCADE)"
  stored_file |o--o| receivable_payment : "slip_file_id (RESTRICT, unique)"
  approval_setting ||..o{ receivable : "type 'receivable' (no FK)"
  master_customer ||..o{ receivable : "customer_id (master data, no FK)"
  master_document_numbering ||..o{ receivable : "numbering_id (master data, no FK)"

  sale {
    uuid id PK
    varchar status "APPROVED is receivable"
    boolean provisional "must be false"
    varchar sync_state "must be IDLE"
    uuid customer_id
    char3 currency_code
    numeric exchange_rate "18,6; Selling Rate; company units per 1 sale unit; null = company currency"
    numeric grand_total "18,2"
    date due_date
    numeric received_amount "NEW 18,2 DEFAULT 0; APPROVED receivables (sale currency)"
    numeric receivable_reserved_amount "NEW 18,2 DEFAULT 0; PENDING + REVISION receivables (sale currency)"
    timestamp deleted_at
  }
  receivable {
    uuid id PK
    uuid numbering_id "master numbering row; null = plain running no"
    int running_no
    varchar doc_no UK "40"
    varchar status "DRAFT|PENDING_APPROVAL|REVISION_REQUESTED|APPROVED|REJECTED"
    date doc_date
    uuid customer_id "master customer id"
    varchar customer_code_snapshot "120"
    varchar customer_name_snapshot "200"
    char3 currency_code "company currency at create"
    varchar ref "100, default ''"
    varchar document_note "500, default ''"
    numeric grand_total "18,2; CHECK > 0; company currency"
    smallint line_count "1..50"
    boolean auto_approved "default false"
    smallint revision_count "0..1"
    timestamptz submitted_at
    varchar submitted_by "64"
    varchar submitted_by_name "200"
    varchar review_action "REVISE|REJECT"
    varchar review_note "500"
    timestamptz reviewed_at
    varchar reviewed_by "64"
    varchar reviewed_by_name "200"
    timestamptz approved_at
    varchar approved_by "64"
    timestamptz deleted_at
    varchar deleted_by "64"
    int version "default 1"
    timestamptz created_at
    varchar created_by "64"
    timestamptz updated_at
    varchar updated_by "64"
  }
  receivable_line {
    uuid id PK
    uuid receivable_id FK
    smallint position "1..50"
    uuid sale_id FK
    varchar sale_doc_no_snapshot "40"
    char3 sale_currency_code
    numeric exchange_rate "18,6; CHECK > 0; 1 for company currency"
    numeric received_amount "18,2; CHECK > 0; company currency"
    numeric received_amount_doc "18,2; CHECK > 0; sale currency"
    varchar remark "250, default ''"
  }
  receivable_payment {
    uuid id PK
    uuid receivable_id FK
    smallint position "1..4"
    varchar method "BANK_TRANSFER|CASH|CARD|OTHER; unique per receivable"
    numeric amount "18,2; CHECK > 0; company currency"
    varchar bank_name "100; BANK_TRANSFER only"
    timestamptz paid_at "BANK_TRANSFER only"
    varchar note "200, default ''"
    uuid slip_file_id FK "BANK_TRANSFER only, nullable"
  }
```

## Constraints and indexes

| Object | Definition | Purpose |
|---|---|---|
| `sale_receivable_amounts_check` | `received_amount >= 0 AND receivable_reserved_amount >= 0 AND received_amount + receivable_reserved_amount <= grand_total` | Last line of defence; the service guard keeps it unreachable. A Sale with counters > 0 is "used", so its `grand_total` cannot be rewritten by a Sale edit |
| `sale_receivable_open_idx` | `(customer_id, doc_date DESC, id DESC) WHERE status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount + receivable_reserved_amount < grand_total` | Picker; a fully covered Sale leaves the index (`sync_state` filtered at query time) |
| `receivable_status_check`, `receivable_submitted_check`, `receivable_review_check`, `receivable_approved_check`, `receivable_revision_count_check`, `receivable_deleted_check` | as the `sale_*` CHECKs of migration `20261119090000_sale` | ADR-0050 status shape, soft-delete pair |
| `receivable_numbering_running_no_key` / `receivable_plain_running_no_key` | UNIQUE `(numbering_id, running_no)`; UNIQUE `(running_no) WHERE numbering_id IS NULL` | Number uniqueness (Sale pattern) |
| `receivable_doc_no_key` | UNIQUE `(doc_no)` | |
| `receivable_list_idx` | `(doc_date DESC, created_at DESC, id DESC) WHERE deleted_at IS NULL` | List keyset |
| `receivable_deleted_list_idx` | same columns `WHERE deleted_at IS NOT NULL` | Deleted view (ADR-0045) |
| `receivable_customer_idx` | `(customer_id, doc_date DESC)` | Customer filter |
| `receivable_pending_idx` | `(submitted_at, id) WHERE status = 'PENDING_APPROVAL' AND deleted_at IS NULL` | Approve Center page and capped count |
| `receivable_revision_idx` | `(id) WHERE status = 'REVISION_REQUESTED' AND deleted_at IS NULL` | Approval Setup waiting count |
| `receivable_line_sale_key` | UNIQUE `(receivable_id, sale_id)` | One line per Sale |
| `receivable_line_position_key` | UNIQUE `(receivable_id, position)` | Order |
| `receivable_line_sale_idx` | `(sale_id)` | FK, Sale "used" probe, invariant check |
| `receivable_line_amounts_check` | `exchange_rate > 0 AND received_amount > 0 AND received_amount_doc > 0` | |
| `receivable_payment_method_key` | UNIQUE `(receivable_id, method)` | Each method once |
| `receivable_payment_position_key` | UNIQUE `(receivable_id, position)` | Order |
| `receivable_payment_method_check` | method in four values; `BANK_TRANSFER` ⇔ `bank_name` (1..100 trimmed) and `paid_at` NOT NULL; `slip_file_id` only for BANK_TRANSFER; `OTHER` ⇒ `note <> ''`; `amount > 0` | Method shape |
| `receivable_payment_slip_key` | UNIQUE `(slip_file_id) WHERE slip_file_id IS NOT NULL` | A slip belongs to one payment |
| `approval_setting_type_check` | adds `'receivable'` to the inventory list; seed `('receivable', true)` | ADR-0050 D1 |

Invariants (IT-RC-B08 + read-only admin query in the backend README): per Sale, `received_amount = Σ received_amount_doc` on receivables `APPROVED AND deleted_at IS NULL`; `receivable_reserved_amount = Σ` on `PENDING_APPROVAL | REVISION_REQUESTED AND deleted_at IS NULL`.

Customer and numbering ids are master identifiers stored without a foreign key (cross-service; ADR-0052 boundary). Customer code / name are snapshots taken at save.

## Migration, backfill, rollback

- One additive migration `backend-api-inventory/prisma/migrations/20261202090000_receivable/migration.sql`: two `sale` columns (DEFAULT 0, no rewrite), CHECK (`NOT VALID` then `VALIDATE`), partial index; three tables; replace `approval_setting_type_check` (current list + `'receivable'`) and insert the row. Table privileges come from the existing default privileges of `gms_inventory_migrator` → `gms_inventory_app` (no role change).
- Prisma: models `receivable`, `receivable_line`, `receivable_payment` (snake_case, as the other inventory models); `sale.received_amount`, `sale.receivable_reserved_amount`, `sale.receivable_line[]`; `stored_file.receivable_payment[]`. CHECKs and partial indexes live in SQL.
- Rollback file `backend-api-inventory/prisma/rollback/20261202090000_receivable.down.sql`: while no receivable exists, delete the setting row, restore the CHECK, drop the three tables, the index, the CHECK and the columns. With receivables, forward-fix only (counters are business data).
- Backfill: none (no receivables; counters 0). Data size: a few thousand receivables a year, 1–3 lines and 1–2 payments typically (worst case 50 / 4); all reads keyset ≤ 50.
