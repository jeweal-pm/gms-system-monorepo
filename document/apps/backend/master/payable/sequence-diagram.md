# Sequence diagram: payable (SA revision 2, 2026-12-01, APPROVED)

Main user flow: [diagram/payable-flow.md](../../../../diagram/payable-flow.md). Decisions SA-PA-06, 09…14, 17, 20.

## Pick outstanding purchases and save

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant FE as Frontend (Payable page)
  participant NX as Nginx
  participant AM as api-master (payable module)
  participant DB as PostgreSQL partner

  U->>FE: Choose vendor
  FE->>NX: payable.options / nextNumber
  NX->>AM: tRPC query
  AM->>DB: vendors, company currency, approval setting (peek)
  AM-->>FE: options {companyCurrency, requireApproval}
  U->>FE: Outstanding Payable
  FE->>AM: payable.outstanding {vendorId, q, from, to, sort, cursor}
  AM->>DB: SELECT … FROM purchase (purchase_payable_open_idx) × rate LIMIT 51 + count
  AM-->>FE: rows {docNo, currency, rate, outstandingDoc, outstanding (company)}
  U->>FE: Tick rows, OK (Paid 0.00), type Paid, add methods (each once)
  opt Bank transfer slip
    FE->>NX: POST /api/v1/payable/slips (JPEG/PNG ≤ 5 MB, CSRF)
    NX->>AM: raw body (limiter slot, live auth payable ADD|EDIT)
    AM->>AM: type, size, magic bytes; @gms/storage files/payable-slip/
    AM->>DB: INSERT stored_files (ready, source payable.slip)
    AM-->>FE: {fileId}
  end
  U->>FE: Save
  FE->>FE: Σ methods = Grand Total? else short/over banner, no request
  FE->>AM: payable.create (CSRF)
  AM->>AM: zod strict + distinct methods + balance rule
  AM->>DB: BEGIN (WRITE_TX 4 s)
  AM->>DB: approval_setting 'payable' FOR SHARE
  AM->>DB: vendor, company currency, slip files
  AM->>DB: numbering lock → running no
  AM->>DB: SELECT purchase WHERE id = ANY(ids) ORDER BY id FOR UPDATE
  AM->>AM: per line: rate, availDoc, availCompany, settle rule → paidAmountDoc
  alt purchase invalid (status, deleted, vendor, rate missing)
    AM->>DB: ROLLBACK
    AM-->>FE: 422 PAYABLE_REFERENCE_INVALID lines.N.purchaseId
  else paid > outstanding
    AM->>DB: ROLLBACK
    AM-->>FE: 409 PAYABLE_EXCEEDS_OUTSTANDING lines.N.paidAmount {outstanding}
  else approval ON
    AM->>DB: INSERT payable (DRAFT), lines, payments — counters unchanged
    AM->>DB: COMMIT
    AM-->>FE: {id, docNo, version, status: DRAFT}
  else approval OFF
    AM->>DB: INSERT payable (APPROVED, auto_approved), lines, payments
    AM->>DB: UPDATE purchase SET paid_amount += doc FROM (VALUES …)
    AM->>DB: COMMIT
    AM-->>FE: {id, docNo, version, status: APPROVED}
  end
```

## Send to approve, review (approval ON)

```mermaid
sequenceDiagram
  autonumber
  participant FE as Frontend (Payable page)
  participant AC as Frontend (Approve Center)
  participant AM as api-master
  participant DB as PostgreSQL partner

  FE->>AM: payable.submit {id, expectedVersion} (ADD or EDIT, CSRF)
  AM->>DB: BEGIN; approval_setting FOR SHARE
  AM->>DB: UPDATE payable SET status PENDING_APPROVAL, submitted_* WHERE id, version, status IN (DRAFT, REVISION_REQUESTED), not deleted
  alt setting OFF
    AM-->>FE: 409 PAYABLE_APPROVAL_OFF (rollback)
  end
  AM->>DB: lock purchases FOR UPDATE by id; re-check refs and amounts
  alt from DRAFT
    AM->>DB: UPDATE purchase SET payable_reserved_amount += doc
  else from REVISION_REQUESTED
    AM->>AM: already reserved, no delta
  end
  AM->>DB: INSERT notification approval.pending (approvers: payable APPROVE + VIEW)
  AM->>DB: COMMIT
  AM-->>FE: {status: PENDING_APPROVAL}
  AC->>AM: approval.pending {type: payable}
  AM->>DB: payable_pending_idx page (payment row shape)
  AC->>AM: payable.get (approver read-only)
  alt Approve
    AC->>AM: payable.approve (APPROVE, CSRF)
    AM->>DB: guarded PENDING → APPROVED; lock purchases by id
    AM->>DB: re-check refs, reserved ≥ doc; reserved −= doc, paid_amount += doc
    AM->>DB: notification document.approved → creator; COMMIT
  else Reject (reason)
    AC->>AM: payable.reject
    AM->>DB: PENDING → REJECTED; lock purchases; reserved −= doc; notify; COMMIT
  else Revise (note, once)
    AC->>AM: payable.requestRevision
    AM->>DB: PENDING → REVISION_REQUESTED, revision_count + 1; reservation kept; notify; COMMIT
  end
```

## Edit and delete

```mermaid
sequenceDiagram
  autonumber
  participant FE as Frontend
  participant AM as api-master
  participant DB as PostgreSQL partner

  FE->>AM: payable.update {id, expectedVersion, …} (EDIT, CSRF)
  AM->>DB: BEGIN; approval_setting FOR SHARE; UPDATE payable SET version+1 WHERE id AND version AND deleted_at IS NULL
  alt 0 rows
    AM->>DB: re-read → NOT_FOUND / DELETED / CHANGED
    AM-->>FE: 404 / 409
  else status PENDING_APPROVAL / reviewed APPROVED / REJECTED
    AM-->>FE: 409 PAYABLE_STATUS_INVALID
  else DRAFT / REVISION_REQUESTED / auto-approved APPROVED
    AM->>DB: old lines; lock old ∪ new purchases FOR UPDATE by id
    AM->>AM: recompute lines with own holding added back
    AM->>DB: replace lines + payments
    AM->>DB: counters by plan: DRAFT none (OFF: → APPROVED, paid += doc); REVISION reserved += new − old; auto-approved paid += new − old
    AM->>DB: COMMIT
    AM-->>FE: {id, version, status}
  end
  FE->>AM: payable.delete {id, expectedVersion} (DELETE, CSRF)
  AM->>DB: BEGIN; guarded soft delete (same status rule)
  AM->>DB: lock its purchases by id; release reserved (REVISION) or paid (auto-approved); DRAFT none
  AM->>DB: COMMIT
  AM-->>FE: {ok: true}
```

## Purchase edit of a referenced purchase (SA-PA-14)

```mermaid
sequenceDiagram
  participant FE as Frontend (Purchase page)
  participant AM as api-master (purchase)
  participant DB as PostgreSQL partner
  FE->>AM: purchase.update / delete (auto-approved)
  AM->>DB: guarded UPDATE purchase (locks the row)
  AM->>DB: usedBy: Load to Stock line? else payable_line ⋈ payable (not deleted, not REJECTED) LIMIT 1
  alt used
    AM->>DB: ROLLBACK
    AM-->>FE: 409 PURCHASE_IN_USE {usedBy: PAGMS2609001}
  end
```

Failure paths common to all: lock wait > 4 s, pool or DB down → `PARTNER_UNAVAILABLE` 503 (whole transaction rolled back; the user retries); auth view down → `AUTHORIZATION_UNAVAILABLE` 503. A stored slip whose metadata insert fails leaves an orphan object (kept, ADR-0030), as line photos. Notification signals are emitted only after commit.
