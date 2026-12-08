# Sequence: Daybook filters, counts and sort (SA revision 1)

Main user flow: `document/diagram/daybook-filters-flow.md` (ui-spec, pending). There is no gateway: Nginx routes straight to the owning service.

## Master document (example: Purchase)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Daybook (DocumentDaybook)
  participant NG as Nginx
  participant M as backend-api-master (tRPC)
  participant DB as PostgreSQL schema partner

  UI->>NG: purchase.daybookCounts {from, to, partyId?}
  NG->>M: /api/master/trpc
  M->>M: permitted("purchase","VIEW")
  alt no grant
    M-->>UI: PERMISSION_DENIED
  else granted
    M->>M: validate (range ≤ 366 d)
    alt invalid
      M-->>UI: VALIDATION_ERROR fieldErrors
    else valid
      M->>DB: SELECT status, count(*) … WHERE deleted_at IS NULL AND doc_date BETWEEN … [AND vendor_id] GROUP BY status
      DB-->>M: ≤ 5 rows
      M-->>UI: {counts (zero-filled), total}
    end
  end

  UI->>NG: purchase.list {from, to, partyId?, statuses?, sort, limit 50, cursor?}
  NG->>M: /api/master/trpc
  M->>M: permitted("purchase","VIEW"), validate (statuses/status conflict, cursor direction = sort)
  M->>DB: findMany keyset (doc_date, created_at, id) DESC|ASC LIMIT 51 + existing count(*)
  DB-->>M: rows
  M-->>UI: {items, nextCursor (o:"a" when oldest), total}
  UI->>UI: chip toggle / sort change → new query key → page 1 (counts unchanged)
  UI->>UI: Print → table from loaded rows (no request)
```

## Inventory document (example: Sale)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Daybook
  participant NG as Nginx
  participant I as backend-api-inventory (Hono)
  participant DB as PostgreSQL schema inventory

  UI->>NG: GET /api/inventory/v1/sale/daybook-counts?from&to[&customerId]
  NG->>I: forward (session cookie)
  I->>I: requireGrant(sale, VIEW) then parse query
  alt 403 / 400
    I-->>UI: PERMISSION_DENIED / VALIDATION_ERROR
  else ok
    I->>DB: SELECT status, count(*) FROM inventory.sale WHERE deleted_at IS NULL AND NOT provisional AND doc_date BETWEEN … GROUP BY status
    DB-->>I: ≤ 5 rows
    I-->>UI: 200 {counts, total}
  end
  UI->>NG: GET /api/inventory/v1/sale?from&to&customerId&statuses=A,B&sort=oldest&limit=50[&cursor]
  NG->>I: forward
  I->>I: requireGrant → parse → helper filters + keyset
  I->>DB: one SELECT … ORDER BY doc_date ASC, created_at ASC, id ASC LIMIT 51
  DB-->>I: rows
  I-->>UI: 200 {items, nextCursor}
```

## Invalidation

Save, delete, restore, submit, approve, revise and reject (and notification hints) invalidate the document's list key root. The counts key sits under the same root, so both refetch together, as the list does today.
