# Database: Daybook filters (SA revision 1)

**No schema change, no migration, no backfill, no rollback file** (SA-DBK-14). The diagram shows the existing header columns and indexes that the new filters, sort and counts use. Schema owners stay the same: `partner` (backend-api-master) and `inventory` (backend-api-inventory).

```mermaid
erDiagram
  PARTNER_DOC_HEADER {
    uuid id PK
    varchar doc_no "unique; issued at create"
    date doc_date "period filter + sort key 1"
    timestamptz created_at "sort key 2 (stands for doc no within a date)"
    varchar status "DRAFT|PENDING_APPROVAL|REVISION_REQUESTED|APPROVED|REJECTED (+CANCELLED quotation)"
    uuid customer_id_or_vendor_id "party filter"
    varchar party_name_snapshot "print"
    char currency_code "print"
    decimal grand_total "print"
    timestamptz deleted_at "NULL = active (Daybook)"
  }
  INVENTORY_DOC_HEADER {
    uuid id PK
    varchar doc_no
    date doc_date
    timestamptz created_at "absent from stock_adjustment keyset"
    varchar status
    uuid customer_id_or_vendor_id "sale, receivable, load_to_stock only"
    boolean provisional "sale, load_to_stock: excluded"
    char currency_code
    decimal grand_total_or_total_cost_base "load_to_stock: total_cost_base"
    timestamptz deleted_at
  }
```

`PARTNER_DOC_HEADER` stands for `quotation`, `reserve`, `memo_out`, `memo_out_return`, `memo_receive`, `memo_return`, `purchase_order`, `purchase`, `payable`. `INVENTORY_DOC_HEADER` stands for `sale`, `receivable`, `load_to_stock`, `merge_split`, `stock_adjustment`, `stock_transfer`.

## Indexes used (existing)

| Table | List / sort / counts index | Party index | Notes |
|---|---|---|---|
| quotation | `quotation_list_idx (doc_date DESC, created_at DESC, id DESC)`; `quotation_status_list_idx (status, …)` | `quotation_customer_idx (customer_id, doc_date DESC)` | |
| memo_out, memo_out_return, reserve | `<t>_list_idx` | `<t>_customer_idx` | |
| memo_receive, memo_return, purchase_order, purchase, payable | `<t>_list_idx` | `<t>_vendor_idx` | |
| sale | `sale_list_idx … WHERE deleted_at IS NULL AND NOT provisional` | `sale_customer_idx (customer_id, doc_date DESC)` | |
| receivable | `receivable_list_idx … WHERE deleted_at IS NULL` | `receivable_customer_idx` | |
| load_to_stock | `load_to_stock_list_idx … WHERE deleted_at IS NULL AND NOT provisional` | `load_to_stock_vendor_idx (vendor_id, doc_date DESC)` | |
| merge_split | `merge_split_list_idx … WHERE deleted_at IS NULL` | — | no party |
| stock_adjustment | `stock_adjustment_list_idx (doc_date DESC, id DESC) WHERE deleted_at IS NULL` | — | keyset `(doc_date, id)` |
| stock_transfer | `stock_transfer_daybook_idx … WHERE deleted_at IS NULL` | — | no party |

PostgreSQL scans a B-tree backwards for `ASC` order on all columns, so `sort = oldest` uses the same indexes. A status-first index for every table is **not** added: the period bound (≤ 366 days) keeps the filter scan small, and quotation keeps its existing status index. If the PF-DBK measurements show otherwise, a follow-up ADR may add `(status, doc_date DESC, …)` partial indexes.

## Data rules

- Counts and lists exclude `deleted_at IS NOT NULL` (Daybook), `provisional = true` (sale, load_to_stock) and `CANCELLED` (quotation).
- `doc_date` is a `date`; `from`/`to` are inclusive calendar dates, with no time-zone conversion.
