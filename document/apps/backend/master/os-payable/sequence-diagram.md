# Sequence diagram: master / os-payable

- SA revision 1 (approved 2026-12-03); ADR-0064. Main user flow: `document/diagram/os-payable-flow.md` (ui-spec owned, linked not copied).

## List with status counts and totals

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser (O/S Payable page)
  participant NG as Nginx
  participant M as backend-api-master (tRPC osPayable)
  participant PG as PostgreSQL (schema partner)

  UI->>NG: GET /api/master/trpc/osPayable.rows?input={status:"notSettled",page:1,pageSize:25}
  NG->>M: proxy (access cookie)
  M->>M: authenticate; requireMasterGrant(outstanding-payable, VIEW)
  alt no session / no grant / license
    M-->>UI: 401 UNAUTHENTICATED / 403 PERMISSION_DENIED | LICENSE_REQUIRED
  end
  M->>M: withFieldErrors(strict Zod input)
  alt invalid
    M-->>UI: 400 VALIDATION_ERROR fieldErrors[{path, code}]
  end
  M->>M: masterReportGuard.acquire (O/S Payable, 2 in flight)
  alt full for 250 ms
    M-->>UI: 503 OS_PAYABLE_BUSY details.retryAfterSeconds=2
  end
  M->>PG: BEGIN; set_config(statement_timeout 5s, read_only, jit off)
  M->>PG: 1 statement: company currency + open set (purchase_os_payable_idx) → counts / totals → page → page-row laterals
  alt > 5 s
    PG--xM: 57014
    M-->>UI: 503 OS_PAYABLE_TIMEOUT details.limitSeconds=5
  end
  PG-->>M: summary + page rows
  M->>PG: COMMIT
  M-->>UI: 200 { items, total, page, pageSize, summary }
```

## Expand rows (payables made)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant NG as Nginx
  participant M as backend-api-master
  participant PG as PostgreSQL (partner)

  UI->>NG: GET /api/master/trpc/osPayable.payables?input={purchaseIds:[a,b,c]} (≤ 25 open rows)
  NG->>M: proxy
  M->>M: requireMasterGrant(outstanding-payable, VIEW); strict input (400 on bad ids)
  M->>M: guard ; runReport
  M->>PG: 1 statement: APPROVED live Purchases among ids ⋈ LATERAL payable lines (live; APPROVED / PENDING / REVISION; ≤ 101 each)
  PG-->>M: rows
  M-->>UI: 200 { items: [{ purchaseId, payables[≤100], truncated }] } (non-listed ids omitted)
  UI->>NG: (link) purchase.get / payable.get — existing procedures, their own VIEW checks
```

## Options

`osPayable.options` follows the first diagram without input validation: grant → guard → `set_config` → 1 statement (company currency + `DISTINCT ON (vendor_id)` over the open predicate, ≤ 1,000) → 200 `{ companyCurrency, vendors }`.

## Revision 2: ranged list (approved 2026-12-07; SA-OP-18…24)

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser (O/S Payable page)
  participant NG as Nginx
  participant M as backend-api-master (tRPC osPayable)
  participant PG as PostgreSQL (schema partner)

  UI->>NG: GET /api/master/trpc/osPayable.rows?input={dueFrom:"2026-12-01",dueTo:"2026-12-31",page:1,pageSize:25}
  NG->>M: proxy (access cookie)
  M->>M: grant outstanding-payable:VIEW; withFieldErrors(strict input, both-or-neither, ≤ 366 days)
  alt invalid range / from|to given
    M-->>UI: 400 VALIDATION_ERROR fieldErrors (dueFrom|dueTo required, before_from, range_too_long, unrecognized_keys)
  end
  M->>M: masterReportGuard.acquire (busy → 503 OS_PAYABLE_BUSY)
  M->>PG: BEGIN; set_config(statement_timeout 5s, read_only, jit off)
  M->>PG: 1 statement: company currency + approved live Purchases due in range (purchase_os_payable_due_idx), open + SETTLED → counts / totals → page → laterals
  alt > 5 s
    M-->>UI: 503 OS_PAYABLE_TIMEOUT
  end
  PG-->>M: summary + page rows
  M-->>UI: 200 { items (status OPEN | OVERDUE | SETTLED), total, page, pageSize, summary }
  UI->>NG: osPayable.options({dueFrom, dueTo}) (vendors: open ∪ settled in range); osPayable.payables unchanged
```
