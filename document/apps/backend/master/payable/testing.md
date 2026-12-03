# Testing: master / payable (SA revision 2, 2026-12-01, APPROVED)

Follow `document/workflow/automated-testing.md`. Unit tests with the schemas / amount helpers / service helpers; integration tests against the dev PostgreSQL through the tRPC router.

## Unit (UT-PA-B*)

| ID | Check |
|---|---|
| UT-PA-B01 | Schema: strict keys; 1–50 lines, distinct purchases; Paid > 0 with ≤ 2 dp; 1–4 payments, distinct methods; method discriminated union (`required`, `not_allowed`, `too_long`); BANK_TRANSFER `bankName` trimmed 1–100 + `paidAt`; OTHER note required; no `currency` input accepted |
| UT-PA-B02 | Balance rule: Σ payments vs Σ lines → `short` / `over` with `params.difference` (absolute); equal passes; decimal-string arithmetic (no float) |
| UT-PA-B03 | Amount helper: rate 1 → doc = paid; foreign rate: exact settle (paid = round(availDoc × rate) → doc = availDoc), partial rounding half-up, `too_small`, never > availDoc; e.g. availDoc 1,000.00 USD × 35.123456 → 35,123.46; paid 35,123.46 → doc 1,000.00; paid 10,000.00 → doc 284.71 |
| UT-PA-B04 | Counter plan per transition (create ON/OFF, update DRAFT / REVISION / auto-approved, submit from DRAFT / REVISION, approve, reject, revise, delete per status) and per-purchase deltas (added, raised, lowered, removed) |
| UT-PA-B05 | Picker cursor encode/decode per sort; foreign / invalid cursor refused |
| UT-PA-B06 | Approve Center `pendingSql` for the `payment` shape: no due date / pcs / weight / stones, `qty` → `line_count`, search includes `purchase_doc_no_snapshot`; existing types unchanged |

## Integration (IT-PA-B*)

| ID | Check |
|---|---|
| IT-PA-B01 | Approval OFF: create pays a THB PU partially and a USD PU fully (exact settle) → `paid_amount` updated; fully paid PU leaves `payable.outstanding` with 0.00 doc outstanding; partial one stays with the balance (company and doc values) |
| IT-PA-B02 | Approval ON: two drafts on the same PU whose sum exceeds the outstanding both save; first submit reserves; second submit → `PAYABLE_EXCEEDS_OUTSTANDING`; concurrent submits → exactly one succeeds; final counters ≤ grand total |
| IT-PA-B03 | Over-payment and negative release never reach `purchase_payable_amounts_check` (guard first) |
| IT-PA-B04 | Transitions: submit reserves; revise keeps; edit in REVISION re-applies (raise guarded, lower releases); resubmit no delta; approve moves reserved → paid; reject releases; delete of DRAFT / REVISION / auto-approved releases correctly; PENDING / reviewed APPROVED / REJECTED edit or delete → `PAYABLE_STATUS_INVALID`; second revise → `PAYABLE_REVISE_LIMIT`; submit while OFF → `PAYABLE_APPROVAL_OFF` |
| IT-PA-B05 | Approval OFF edit (raise / lower / remove / add purchases) → `paid_amount` moves by the exact deltas; picker with `payableId` shows own purchases with the full editable outstanding; deleted payable refuses update / delete (`PAYABLE_DELETED`); number not reused |
| IT-PA-B06 | Stale version → `PAYABLE_CHANGED`; number race → `PAYABLE_CHANGED` |
| IT-PA-B07 | References: pending / rejected / deleted / other-vendor PU, foreign PU with NULL rate (`rate_missing`), foreign or linked slip → `PAYABLE_REFERENCE_INVALID` with the field |
| IT-PA-B08 | Invariant queries (paid = Σ approved line doc; reserved = Σ pending + revision line doc) hold after every scenario above |
| IT-PA-B09 | Purchase auto-approved referenced by a DRAFT payable → update / delete `PURCHASE_IN_USE {usedBy: doc no}`; after the payable is deleted (or rejected) they succeed; Load to Stock rule unchanged |
| IT-PA-B10 | Permissions: VIEW / ADD / EDIT / DELETE per procedure; submit with ADD or EDIT; approve / reject / revise need APPROVE; approver-only get of a pending payable allowed, of another status denied; CSRF on mutations; slip upload ADD or EDIT; slip read VIEW or approver of a pending payable |
| IT-PA-B11 | Slip upload: PNG / JPEG ≤ 5 MB ok; GIF, renamed text, 0 B, > 5 MB refused; stored under `files/payable-slip/`; headers on read; second BANK_TRANSFER refused by `duplicate` |
| IT-PA-B12 | Lists: keyset order, filters, deleted view, `q` escaping, Daybook fields; picker sorts (company-value amounts), mixed currencies and `total`; query budgets (list 2, picker 2, get ≤ 4, save ≤ 9) |
| IT-PA-B13 | Numbering: Document Setup `payable` row prefix `PAGMS` + start 2609001 gives `PAGMS2609001`, then `PAGMS2609002`; Setup "used" turns on |
| IT-PA-B14 | Approval framework: `approvalSetting.list` has 9 items incl. `payable` (seeded ON); turning OFF refused with pending / revision payables; `approval.summary` / `pending {type: payable}` list submitted payables; notifications `approval.pending` to approvers, `document.approved/rejected/revision_requested` to the creator, document type `payable`; existing Approve Center suites green |

## Measurements

- M-PA-01: slip storage growth per month after go-live.
- M-PA-02: p95 save / submit latency with 50 lines (< 200 ms target on the production host).

## Implementation evidence (backend, 2026-12-01)

Disposable PostgreSQL 18.6 (tmpfs, port 5433, in the api-master network namespace), all migrations incl. `20261201090000_payable` applied with `prisma migrate deploy`; suites run inside `f1-system-api-master-1`.

- Unit: `test/payable/payable.amounts.test.ts` (UT-PA-B02/B03/B04), `payable.schemas.test.ts` (UT-PA-B01/B02), `payable.service.test.ts` (UT-PA-B05 + SA-PA-06 line checks), `payable-router.test.ts` (IT-PA-B10 at the tRPC boundary), `test/approval/approval.payable-shape.test.ts` (UT-PA-B06).
- DB integration: `test/payable/payable.db.integration.test.ts` — IT-PA-B01…B09, B11…B14, 12/12 passed; the IT-PA-B08 invariant query runs after each scenario.

### N+1 review (query counts from Prisma query events; BEGIN / COMMIT / SET TRANSACTION excluded)

| Endpoint | Data access traced | 1 parent row | many rows | Result |
|---|---|---|---|---|
| `payable.outstanding` | one page statement (base set on `purchase_payable_open_idx`, company currency cross join, own-holding subquery) + one `count(*)` | 2 (1 row) | 2 (4 rows) | constant, budget 2 |
| `payable.list` | `findMany` page + `count` | — | 2 (2 payables) | constant, budget 2 |
| `payable.get` | header `findUnique`; lines ⋈ purchase (one join); payments ⟕ stored_files (one join); setting peek | 4 (1 line) | 4 (4 lines) | constant, budget ≤ 4 |
| `payable.update` | setting FOR SHARE, header FOR UPDATE (one statement), vendor, slips (only when a slip is sent), stored lines, purchases FOR UPDATE (one `ANY` statement, id order), header update, 2 × deleteMany, 2 × createMany, ≤ 2 counter `UPDATE … FROM (VALUES …)` | 10 | 10 (4 lines) | constant in the line count; 1 statement above the ≈ 9 estimate (no per-line query) |
| create / delete / submit / approve / reject / revise | same batched shape: one purchase lock statement and ≤ 1 statement per counter, children via `createMany` | — | — | no per-line statement (code review) |
| `approval.pending {type: payable}` | one page statement; the payment shape drops the stone LATERAL | — | — | unchanged budget |
| Purchase `update` / `delete` guard | one extra indexed probe (`payable_line_purchase_idx` ⋈ payable, LIMIT 1) only for auto-approved purchases | — | — | constant |
| `GET /api/v1/payable/slips/{id}` | one statement (file ⟕ payment ⟕ payable) | — | — | constant |
