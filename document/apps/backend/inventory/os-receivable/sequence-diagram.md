# Sequence diagram: inventory / os-receivable

- SA revision 1 (approved 2026-12-03); ADR-0063. Main user flow: [os-receivable-flow](../../../../diagram/os-receivable-flow.md) (ui-spec owned, linked not copied).

## List with status counts and totals

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser (O/S Receivable page)
  participant NG as Nginx
  participant INV as backend-api-inventory (reports/os-receivable)
  participant M as backend-api-master (/internal/v1/inventory/reference)
  participant PG as PostgreSQL (schema inventory)

  UI->>NG: GET /api/inventory/v1/os-receivable/rows?status=notSettled&page=1&pageSize=25
  NG->>INV: proxy (access cookie)
  INV->>INV: authenticate, requireGrant(outstanding-receivable, VIEW)
  alt no grant
    INV-->>UI: 403 PERMISSION_DENIED
  end
  INV->>INV: strict Zod query
  alt invalid
    INV-->>UI: 422 VALIDATION_ERROR
  end
  INV->>INV: master.companyCurrency() (60 s copy)
  opt copy expired
    INV->>M: GET /reference (service token, 5 s)
    alt master down
      M--xINV: error / timeout
      INV-->>UI: 503 MASTER_UNAVAILABLE
    end
    M-->>INV: { companyCurrency, ... }
  end
  INV->>INV: ReportGuard.acquire (shared by 4 reports, 2 in flight)
  alt full for 250 ms
    INV-->>UI: 503 OS_RECEIVABLE_BUSY (Retry-After 2)
  end
  INV->>PG: BEGIN; set_config(statement_timeout 5s, read_only, jit off)
  INV->>PG: 1 statement: open set (sale_os_receivable_idx) → counts / totals → page → page-row laterals
  alt > 5 s
    PG--xINV: 57014
    INV-->>UI: 503 OS_RECEIVABLE_TIMEOUT
  end
  PG-->>INV: summary + page rows
  INV->>PG: COMMIT
  INV-->>UI: 200 { items, total, page, pageSize, summary } (no-store)
```

## Expand rows (receivables made)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant NG as Nginx
  participant INV as backend-api-inventory
  participant PG as PostgreSQL (inventory)

  UI->>NG: GET /api/inventory/v1/os-receivable/receivables?saleIds=a,b,c (≤ 25 open rows)
  NG->>INV: proxy
  INV->>INV: requireGrant(outstanding-receivable, VIEW); strict query (422 on bad ids)
  INV->>INV: guard ; runReport
  INV->>PG: 1 statement: listed Sales among ids ⋈ LATERAL receivable lines (live; APPROVED / PENDING / REVISION; ≤ 101 each)
  PG-->>INV: rows
  INV-->>UI: 200 { items: [{ saleId, receivables[≤100], truncated }] } (non-listed ids omitted)
  UI->>NG: (link) GET /api/inventory/v1/receivable/{id} or /sale/{id} — existing APIs, their own VIEW checks
```
