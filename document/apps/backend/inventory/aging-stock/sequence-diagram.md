# Sequence diagrams: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Main user flow (not duplicated here): [diagram/aging-stock-flow.md](../../../../diagram/aging-stock-flow.md)
- No gateway: Nginx routes `/api/inventory/` straight to `backend-api-inventory`.

## List page

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser (Aging Stock page)
  participant NG as Nginx
  participant INV as backend-api-inventory (reports/aging-stock)
  participant AZ as auth views (current_authorization)
  participant PG as PostgreSQL schema inventory
  UI->>NG: GET /api/inventory/v1/aging-stock/rows?q&location&from&to&sort&dir&page&pageSize (access cookie)
  NG->>INV: proxy
  INV->>AZ: live principal + license (platform middleware)
  alt unauthenticated / license denied
    INV-->>UI: 401 UNAUTHENTICATED / 403 LICENSE_DENIED
  else authorization unavailable
    INV-->>UI: 503 AUTH_UNAVAILABLE (fail closed)
  end
  INV->>INV: requireGrant(aging-stock:VIEW)
  alt no grant
    INV-->>UI: 403 PERMISSION_DENIED {required:"aging-stock:VIEW"}
  end
  INV->>INV: strict Zod parse
  alt invalid query
    INV-->>UI: 422 VALIDATION_ERROR
  end
  INV->>INV: shared ReportGuard.acquire (max 2 across 3 reports)
  alt guard full after 250 ms
    INV-->>UI: 503 AGING_STOCK_BUSY, Retry-After 2
  end
  INV->>PG: BEGIN READ ONLY; set_config(statement_timeout 5 s)
  INV->>PG: one SELECT: filter stock (stock_aging_idx), count, order, page, Last sale probe (sale_line_item_key_idx), agingDays, amount
  alt statement timeout (57014)
    PG-->>INV: query_canceled
    INV-->>UI: 503 AGING_STOCK_TIMEOUT
  else ok
    PG-->>INV: total, asOf, ≤ 50 rows
    INV->>PG: COMMIT
    INV-->>UI: 200 {items, total, page, pageSize, asOf}, Cache-Control no-store
  end
  INV->>INV: guard release
```

`GET /aging-stock/options` follows the same path with Stock Card's location query (one SELECT, ≤ 500 names).

## Aging start written by the stock writers

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser (Transfer / Merge/Split / Load page)
  participant NG as Nginx
  participant INV as backend-api-inventory (document module)
  participant ST as stock component (stock.ts / transfer.ts / convert.ts)
  participant PG as PostgreSQL schema inventory
  UI->>NG: Save (approval OFF) / Approve
  NG->>INV: proxy
  INV->>ST: apply(document, context incl. doc_date)
  ST->>PG: BEGIN; lock sources FOR UPDATE ORDER BY id
  alt Load apply / Load edit
    ST->>PG: INSERT/UPDATE stock ... aging_start_date = ref_doc_date, kind LOAD
  else Stock Transfer Location
    ST->>PG: INSERT new stock ... aging_start_date = greatest(ref_doc_date, transfer doc_date), kind TRANSFER|LOAD
  else Merge/Split
    ST->>PG: INSERT result stocks ... aging_start_date = earliest same-location source start, else greatest(ref_doc_date, doc_date), kind inherited|MERGE_SPLIT|LOAD
  end
  alt NOT NULL / CHECK violation (programming error)
    PG-->>ST: error
    ST->>PG: ROLLBACK
    INV-->>UI: 500 INTERNAL_ERROR (nothing written)
  else ok
    ST->>PG: ledger rows, document status; COMMIT
    INV-->>UI: 200 document
  end
  Note over ST,PG: Stock Adjustment, holds, Memo Out/Return and Sale never write the aging columns.
```

Reversal (edit/delete after effect) marks created rows `REVERSED`; they leave the report; sources keep their stored start.
