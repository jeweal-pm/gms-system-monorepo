# Database diagram: payable (SA revision 2, 2026-12-01, APPROVED)

Schema `partner`, owned by `backend-api-master`. Decisions: [decisions.md](decisions.md) SA-PA-02/03/05/06/07/08/20. Purchase tables: [purchase database diagram](../purchase/database-diagram.md).

```mermaid
erDiagram
  vendor ||--o{ payable : "is paid (RESTRICT)"
  document_numbering |o--o{ payable : "numbering_id (RESTRICT)"
  payable ||--|{ payable_line : "has (CASCADE)"
  payable ||--|{ payable_payment : "has (CASCADE)"
  purchase ||--o{ payable_line : "purchase_id (RESTRICT)"
  stored_files |o--o| payable_payment : "slip_file_id (RESTRICT, unique)"
  approval_setting ||..o{ payable : "type 'payable' (no FK)"

  purchase {
    uuid id PK
    varchar status "APPROVED is payable"
    uuid vendor_id FK
    char3 currency_code
    numeric exchange_rate "18,6; company units per 1 purchase unit; null = company currency"
    numeric grand_total "18,2"
    numeric paid_amount "NEW 18,2 DEFAULT 0; APPROVED payables (doc currency)"
    numeric payable_reserved_amount "NEW 18,2 DEFAULT 0; PENDING + REVISION payables (doc currency)"
    timestamp deleted_at
  }
  payable {
    uuid id PK
    uuid numbering_id FK "null = plain running no"
    int running_no
    varchar doc_no UK "40"
    varchar status "DRAFT|PENDING_APPROVAL|REVISION_REQUESTED|APPROVED|REJECTED"
    date doc_date
    uuid vendor_id FK
    varchar vendor_code_snapshot "120"
    varchar vendor_name_snapshot "200"
    char3 currency_code "company currency at create"
    varchar ref "100, default ''"
    varchar document_note "500, default ''"
    numeric grand_total "18,2; CHECK > 0; company currency"
    smallint line_count "1..50"
    boolean auto_approved "default false"
    smallint revision_count "0..1"
    timestamp submitted_at
    varchar submitted_by "64"
    varchar submitted_by_name "200"
    varchar review_action "REVISE|REJECT"
    varchar review_note "500"
    timestamp reviewed_at
    varchar reviewed_by "64"
    varchar reviewed_by_name "200"
    timestamp approved_at
    varchar approved_by "64"
    timestamp deleted_at
    varchar deleted_by
    int version "default 1"
    timestamp created_at
    varchar created_by
    timestamp updated_at
    varchar updated_by
  }
  payable_line {
    uuid id PK
    uuid payable_id FK
    smallint position "1..50"
    uuid purchase_id FK
    varchar purchase_doc_no_snapshot "40"
    char3 purchase_currency_code
    numeric exchange_rate "18,6; CHECK > 0; 1 for company currency"
    numeric paid_amount "18,2; CHECK > 0; company currency"
    numeric paid_amount_doc "18,2; CHECK > 0; purchase currency"
    varchar remark "250, default ''"
  }
  payable_payment {
    uuid id PK
    uuid payable_id FK
    smallint position "1..4"
    varchar method "BANK_TRANSFER|CASH|CARD|OTHER; unique per payable"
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
| `purchase_payable_amounts_check` | `paid_amount >= 0 AND payable_reserved_amount >= 0 AND paid_amount + payable_reserved_amount <= grand_total` | Last line of defence; the service guard keeps it unreachable |
| `purchase_payable_open_idx` | `(vendor_id, doc_date DESC, id DESC) WHERE status = 'APPROVED' AND deleted_at IS NULL AND paid_amount + payable_reserved_amount < grand_total` | Outstanding picker; a fully covered PU leaves the index |
| `payable_status_check` | status in the five values | ADR-0050 D2 |
| `payable_submitted_check`, `payable_review_check`, `payable_approved_check`, `payable_revision_count_check` | as the `purchase_*` checks of migrations `20261107090000` / `20261110090000` (submitted set iff sent; review five all-null or all-set; approved set iff APPROVED; 0..1) | Status shape |
| `payable_numbering_running_no_key` / `payable_plain_running_no_key` | as `purchase` | Number uniqueness |
| `payable_list_idx` | `(doc_date DESC, created_at DESC, id DESC)` | List keyset |
| `payable_vendor_idx` | `(vendor_id, doc_date DESC)` | Vendor filter |
| `payable_deleted_list_idx` | `(doc_date DESC, created_at DESC, id DESC) WHERE deleted_at IS NOT NULL` | Deleted view (ADR-0045 D12) |
| `payable_pending_idx` | `(submitted_at, id) WHERE status = 'PENDING_APPROVAL' AND deleted_at IS NULL` | Approve Center page / capped counts |
| `payable_revision_idx` | `(id) WHERE status = 'REVISION_REQUESTED' AND deleted_at IS NULL` | Approval Setup waiting count |
| `payable_deleted_check` | `(deleted_at IS NULL) = (deleted_by IS NULL)` | Soft-delete pair |
| `payable_line_purchase_key` | UNIQUE `(payable_id, purchase_id)` | One line per purchase |
| `payable_line_position_key` | UNIQUE `(payable_id, position)` | Order |
| `payable_line_purchase_idx` | `(purchase_id)` | FK, Purchase "used" probe, invariant check |
| `payable_payment_method_key` | UNIQUE `(payable_id, method)` | Each method once |
| `payable_payment_position_key` | UNIQUE `(payable_id, position)` | Order |
| `payable_payment_method_check` | method in the four values; `BANK_TRANSFER` ⇔ `bank_name` (1..100 after trim) and `paid_at` NOT NULL; `slip_file_id` only for BANK_TRANSFER; `OTHER` ⇒ `note <> ''` | Method shape |
| `payable_payment_slip_key` | UNIQUE `(slip_file_id)` WHERE NOT NULL | A slip belongs to one payment |
| `approval_setting_type_check` | adds `'payable'`; seed row `('payable', true)` | ADR-0050 D1 |

Invariants (IT-PA-B08 + admin query): per purchase, `paid_amount = Σ paid_amount_doc` of lines on payables `APPROVED AND deleted_at IS NULL`; `payable_reserved_amount = Σ paid_amount_doc` on payables `PENDING_APPROVAL | REVISION_REQUESTED AND deleted_at IS NULL`.

Future (additive, not in this revision): `company_bank_account` table and nullable `payable_payment.bank_account_id` FK; an editable line rate needs no schema change.

## Migration, backfill, rollback

- One additive migration `20261201090000_payable`: add the two `purchase` columns (DEFAULT 0, no table rewrite on PostgreSQL ≥ 11), the CHECK (`NOT VALID` then `VALIDATE`), the partial index; create the three tables; replace `approval_setting_type_check` and insert the `payable` row. Backfill: none (no payables exist; counters 0).
- Prisma: models `Payable`, `PayableLine`, `PayablePayment`; `Purchase.paidAmount`, `Purchase.payableReservedAmount`, `Purchase.payableLines`; `DocumentNumbering.payables`; `StoredFile.payableSlips`; `Vendor.payables`. CHECKs and partial indexes in SQL.
- Rollback while no payable exists: delete the `payable` setting row, restore the 8-type CHECK, drop the three tables, the index, the CHECK and the columns. With payables, rollback is forward-fix only (counters are business data).
- Data size: a few thousand payables a year, normally 1–3 lines and 1–2 payments (worst case 50 / 4). All reads are keyset pages ≤ 50.
