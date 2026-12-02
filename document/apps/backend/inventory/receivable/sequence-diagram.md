# Sequence diagram: receivable (SA revision 1, 2026-12-02, pending-review)

UI → Nginx → `backend-api-inventory` → PostgreSQL schema `inventory`; master is called only for reads, never inside a transaction. Main user flow: `document/diagram/receivable-flow.md` (ui-spec owned; linked, not copied). Decisions: [decisions.md](decisions.md).

## Pick outstanding Sales and save

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Frontend (Receivable page)
  participant NX as Nginx
  participant INV as backend-api-inventory
  participant M as backend-api-master (internal)
  participant DB as PostgreSQL inventory

  U->>FE: open /account/receivable
  FE->>NX: GET /api/inventory/v1/receivable/options
  NX->>INV: same path
  INV->>M: GET /internal/v1/inventory/receivable/reference
  M-->>INV: customers, companyCurrency, numbering.configured
  INV->>DB: peek approval_setting 'receivable'
  INV-->>FE: options + requireApproval
  U->>FE: choose customer, Outstanding Receivable
  FE->>INV: GET /receivable/outstanding?customerId&sort&cursor
  INV->>M: GET receivable/reference (company currency)
  INV->>DB: sale_receivable_open_idx page (≤ 50) + count, sync_state = IDLE
  INV-->>FE: rows (doc + company outstanding, rate)
  U->>FE: pick rows, type Received, split payment methods
  opt bank transfer slip
    FE->>NX: POST /api/inventory/v1/receivable/slips (multipart ≤ 5 MiB)
    NX->>INV: location ^~ …/receivable/slips (6m)
    INV->>INV: limiter slot, signature check, @gms/storage files/receivable-slip/
    INV->>DB: insert stored_file (receivable.slip)
    INV-->>FE: 201 {id}
  end
  FE->>INV: POST /receivable {docDate, customerId, lines, payments}
  INV->>INV: zod strict + balance (short / over)
  INV->>M: GET receivable/prepare?customerId
  M-->>INV: customer snapshot + companyCurrency
  INV->>M: POST document-numbering/resolve {receivable, markUsed}
  M-->>INV: numbering row
  INV->>DB: BEGIN; approval_setting FOR SHARE
  INV->>DB: slips check; advisory numbering lock; running no
  INV->>DB: SELECT sale WHERE id = ANY ORDER BY id FOR NO KEY UPDATE
  alt a Sale not receivable or amount over outstanding
    INV->>DB: ROLLBACK
    INV-->>FE: 422 RECEIVABLE_REFERENCE_INVALID / 409 RECEIVABLE_EXCEEDS_OUTSTANDING
  else ok
    INV->>DB: insert receivable, lines, payments; link slip
    opt approval OFF
      INV->>DB: UPDATE sale SET received_amount += doc FROM (VALUES …)
    end
    INV->>DB: COMMIT
    INV-->>FE: 201 {id, docNo, version, status DRAFT | APPROVED}
  end
  alt master unavailable before the tx
    INV-->>FE: 503 MASTER_UNAVAILABLE (nothing written)
  end
```

## Send to approve and review (approval ON)

```mermaid
sequenceDiagram
  autonumber
  actor C as Creator
  actor A as Approver
  participant INV as backend-api-inventory
  participant M as master (internal)
  participant DB as PostgreSQL inventory

  C->>INV: POST /receivable/{id}/submit {expectedVersion}
  INV->>M: GET receivable/prepare (customer still valid)
  INV->>DB: BEGIN; setting FOR SHARE (OFF → 409 RECEIVABLE_APPROVAL_OFF)
  INV->>DB: guarded DRAFT|REVISION → PENDING_APPROVAL
  INV->>DB: sales FOR NO KEY UPDATE (id order)
  alt from DRAFT
    INV->>DB: re-check each line ≤ outstanding; receivable_reserved_amount += doc
  else from REVISION_REQUESTED
    INV->>DB: references re-checked; reservation already held
  end
  INV->>DB: notification approval.pending → approvers('receivable'); COMMIT
  INV-->>C: PENDING_APPROVAL; SSE ids to approvers
  A->>INV: GET /approval/pending?type=receivable
  A->>INV: POST /receivable/{id}/approve
  INV->>DB: BEGIN; guarded PENDING → APPROVED; sales locked id order
  INV->>DB: reserved ≥ line doc? (else 409 RECEIVABLE_CHANGED + log counter_mismatch)
  INV->>DB: reserved −= doc; received_amount += doc; notify creator document.approved; COMMIT
  alt reject (reason)
    A->>INV: POST /receivable/{id}/reject
    INV->>DB: PENDING → REJECTED; reserved −= doc; document.rejected
  else request revision (once)
    A->>INV: POST /receivable/{id}/request-revision
    INV->>DB: PENDING → REVISION_REQUESTED; revision_count+1; reservation kept; document.revision_requested
  end
```

## Edit and delete

```mermaid
sequenceDiagram
  autonumber
  participant FE as Frontend
  participant INV as backend-api-inventory
  participant DB as PostgreSQL inventory

  FE->>INV: PUT /receivable/{id} {expectedVersion, …}
  INV->>DB: BEGIN; setting FOR SHARE; guarded header update (DRAFT | REVISION | APPROVED auto)
  alt miss
    INV-->>FE: 404 NOT_FOUND / 409 DELETED / STATUS_INVALID / CHANGED
  end
  INV->>DB: old lines; lock old ∪ new sales (id order)
  INV->>DB: recompute with own holding added back; replace lines + payments
  INV->>DB: REVISION: reserved += new − old; APPROVED auto: received += new − old; DRAFT: none
  INV->>DB: COMMIT
  FE->>INV: POST /receivable/{id}/delete {expectedVersion}
  INV->>DB: guarded soft delete; lock sales; release per status; COMMIT
```

## Sale edit / delete of a referenced Sale (SA-RC-14)

```mermaid
sequenceDiagram
  autonumber
  participant FE as Frontend (Sale page)
  participant INV as backend-api-inventory (Sale module)
  participant M as master
  participant DB as PostgreSQL inventory

  FE->>INV: PUT /sale/{id} (auto-approved Sale)
  INV->>M: POST sale/prepare (existing, before the tx)
  INV->>DB: BEGIN tx0; setting FOR SHARE; guarded UPDATE sale (row lock)
  INV->>DB: saleReceivableUsedBy(id) via receivable_line_sale_idx
  alt referenced by a live, non-rejected receivable (drafts included)
    INV->>DB: ROLLBACK
    INV-->>FE: 409 SALE_IN_USE {usedBy: "REGMS2609001"} (no master call, no saga op)
  else not used
    INV->>DB: sync_state = SYNCING; insertOp; COMMIT
    INV->>M: PUT sale-consumptions (existing saga)
    INV->>DB: tx1 apply (counters are 0)
  end
  Note over INV,DB: A concurrent receivable save locks the same Sale row FOR NO KEY UPDATE and refuses SYNCING Sales, so exactly one side wins.
```
