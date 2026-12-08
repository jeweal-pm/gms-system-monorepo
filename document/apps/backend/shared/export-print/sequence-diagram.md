# Sequence diagrams: export-print (SA revision 1, pending-review)

Main user flow: [document/diagram/export-print-flow.md](../../../../diagram/export-print-flow.md) (ui-spec).
No gateway: Nginx routes straight to the domain services.

## A. Document print (V1) and Daybook Detail (V3)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Browser (modal, lazy chunks)
  participant N as Nginx
  participant M as backend-api-master
  participant I as backend-api-inventory
  participant DB as PostgreSQL

  U->>FE: Print (PRINT grant shown)
  par libraries
    FE->>FE: import("pdfmake/build/pdfmake"), fetch /fonts/ibm-plex-sans-thai/*.woff
  and context
    FE->>N: GET /api/master/trpc/printContext.get?target=quotation
    N->>M: forward (cookie)
    M->>M: session + quotation:PRINT
    alt no PRINT
      M-->>FE: FORBIDDEN PERMISSION_DENIED
    else ok
      M->>DB: company_profile by id; document_setup by key
      M-->>FE: { company, document }
    end
    FE->>N: GET /api/v1/company-profile/logo?v=..&for=quotation
    N->>M: forward
    M-->>FE: image (or 404 = no logo)
  end
  alt V1 single document
    FE->>FE: use loaded <doc>.get (no request)
  else V3 Daybook Detail (≤ 100 ids)
    FE->>N: GET /api/inventory/v1/sale/print-detail?ids=a,b,c (or master <doc>.printDetail)
    N->>I: forward
    I->>I: sale:VIEW and sale:PRINT, then validate ids
    I->>DB: headers WHERE id = ANY(ids) AND deleted_at IS NULL
    I->>DB: lines WHERE sale_id = ANY(found) ORDER BY sale_id, position LIMIT 2001
    alt > 2000 lines
      I-->>FE: 422 PRINT_TOO_LARGE {limit 2000}
    else
      I-->>FE: { documents, missingIds, lineCount }
    end
  end
  FE->>FE: view-model → HTML preview + debounced page count
  U->>FE: Print / Save as PDF
  FE->>FE: pdfmake getBlob → object URL → hidden iframe print()
  alt iframe print blocked
    FE->>FE: open in new tab, else offer Download PDF
  end
```

## B. Report "All rows that match" (PDF or Excel)

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Browser
  participant N as Nginx
  participant M as backend-api-master
  participant DB as PostgreSQL

  U->>FE: Print (ROWS = All that match) or Excel
  FE->>FE: known total from the page read ≤ cap? (PDF 1,000 / Excel 5,000)
  alt over cap
    FE-->>U: "Too many rows. Narrow the filters" (no request)
  else within cap
    FE->>N: purchaseOutstanding.export({ filters, sort, limit })
    N->>M: forward
    M->>M: purchase-outstanding:VIEW and (PRINT or EXCEL)
    M->>DB: existing report query, page 1, page size limit+1 (+ existing count)
    M->>DB: existing items query for returned memo ids LIMIT 5001
    alt > 5000 items
      M-->>FE: 422 EXPORT_TOO_LARGE
    else
      M-->>FE: { rows, total, truncated, items }
    end
    alt Excel
      FE->>FE: import("write-excel-file/browser") → toFile("purchase-outstanding-yyyymmdd.xlsx")
    else PDF
      FE->>FE: pdfmake → iframe print
    end
  end
```

Inventory report exports follow diagram B with `backend-api-inventory` and `GET .../export`.
