# Database: export-print (SA revision 1, pending-review)

**No database change.** No table, column, index, constraint, migration, backfill or rollback file.
All reads use existing primary keys and per-document line indexes; EXPLAIN on the seed confirms
index use (testing PF-EP-02).

## Affected existing model (read only)

```mermaid
erDiagram
  document_setup ||--o{ document_numbering : "rows (not read)"
  quotation ||--o{ quotation_line : "quotation_id, position"
  memo_out ||--o{ memo_out_line : "memo_out_id, position"
  payable ||--o{ payable_line : "payable_id, position"
  sale ||--o{ sale_line : "sale_id"
  load_to_stock ||--o{ load_to_stock_row : "load_to_stock_id"
  merge_split ||--o{ merge_split_source : "merge_split_id"
  merge_split ||--o{ merge_split_result : "merge_split_id"
  stock_adjustment ||--o{ stock_adjustment_line : "stock_adjustment_id"
  stock_transfer ||--o{ stock_transfer_line : "stock_transfer_id"
  receivable ||--o{ receivable_line : "receivable_id"

  company_profile {
    smallint id PK "= 1, single row"
    varchar name
    varchar tax_id
    varchar address
    varchar phone_e164
    varchar email
    text bank_details
    bool show_bank_details_on_invoice
    varchar logo_storage_key "bytes in storage company-profile/logo"
  }
  document_setup {
    varchar transaction_key PK
    varchar name
    varchar declaration "<= 2000, printed in footer"
  }
  quotation {
    uuid id PK
    varchar doc_no
    date doc_date
    varchar status
    varchar customer_name_snapshot
    char currency_code
    decimal grand_total
    timestamp created_at
    varchar submitted_by_name "snapshot, nullable"
    timestamp deleted_at
  }
```

The diagram shows representative documents; the other master documents (reserve, memo out return,
memo receive, memo return, purchase order, purchase) follow the quotation pattern
(`<doc>` + `<doc>_line` with `(<doc>_id, position)`), and every one of the 15 headers carries
`submitted_by_name` (master 9, inventory 6). Report exports read the same views/tables as their page
reads (purchase / memo outstanding, O/S payable in master; stock, stock movement, receivable in
inventory) with no new access path.

## Ownership

| Schema | Owner | Read by this feature |
|---|---|---|
| master `partner` | backend-api-master | company_profile, document_setup, 9 document headers + lines, outstanding report sources |
| inventory schema | backend-api-inventory | 6 document headers + lines/rows, stock / movement / receivable report sources |

No cross-schema read is added.
