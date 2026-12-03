# Testing: inventory / receivable (SA revision 1, 2026-12-02, pending-review)

Per [automated-testing](../../../../workflow/automated-testing.md): unit and integration tests for every added / changed module, route and function, including the Sale and master touch points. Baseline: [Payable testing](../../master/payable/testing.md). Inventory tests under `backend-api-inventory/test/receivable/`; master tests under `backend-api-master/test/inventory-internal/`.

## Unit (UT-RC-B*)

| ID | Check |
|---|---|
| UT-RC-B01 | Schema: strict keys; 1–50 lines, distinct `saleId`; `receivedAmount` > 0 with ≤ 2 dp; 1–4 payments, distinct methods; discriminated union (`required`, `not_allowed`, `too_long`); BANK_TRANSFER `bankName` 1–100 + `paidAt`; OTHER note required; no `currency` input |
| UT-RC-B02 | Balance rule `short` / `over` with absolute `params.difference`; decimal strings only |
| UT-RC-B03 | Amount helper parity with `payable.amounts.ts` (same vectors as UT-PA-B03: 1,000.00 USD × 35.123456 → 35,123.46; exact settle; 10,000.00 → 284.71; `too_small`) |
| UT-RC-B04 | Counter plan per transition and per-sale deltas (added, raised, lowered, removed) |
| UT-RC-B05 | Picker / list / pending cursor encode-decode; foreign or tampered cursor refused |
| UT-RC-B06 | `flowOf` flags per status / grant; `usedBy` always null for a receivable; Sale `flowOf` with `usedBy` set → `canEdit` / `canDelete` false |
| UT-RC-B07 | Route guards: each route's required grant (table in [authorization](authorization.md)); non-uuid id → 404 |

## Integration (IT-RC-B*, real PostgreSQL `inventory` schema; master faked at the `MasterApi` port, plus master route tests)

| ID | Check |
|---|---|
| IT-RC-B01 | Approval OFF: create receives a THB Sale partially and a USD Sale fully (exact settle) → `received_amount` updated; fully settled Sale leaves the picker; partial one stays with the balance (company and doc) |
| IT-RC-B02 | Approval ON: two drafts on one Sale exceeding its outstanding both save; first submit reserves; second → `RECEIVABLE_EXCEEDS_OUTSTANDING`; concurrent submits → exactly one succeeds; counters ≤ grand total |
| IT-RC-B03 | Guard always fires before `sale_receivable_amounts_check` (over-receipt, negative release) |
| IT-RC-B04 | Transitions: submit reserves; revise keeps; edit in REVISION re-applies; resubmit no delta; approve moves reserved → received; reject releases; delete of DRAFT / REVISION / auto releases; PENDING / reviewed APPROVED / REJECTED edit or delete → `RECEIVABLE_STATUS_INVALID`; second revise → `_REVISE_LIMIT`; submit while OFF → `RECEIVABLE_APPROVAL_OFF` |
| IT-RC-B05 | Approval OFF edit (raise / lower / remove / add sales) moves `received_amount` exactly; picker with `receivableId` adds own holding; deleted receivable refuses writes; number not reused |
| IT-RC-B06 | Stale version / number race → `RECEIVABLE_CHANGED` |
| IT-RC-B07 | References: DRAFT / PENDING / REJECTED / deleted / provisional / **SYNCING** / other-customer Sale, foreign Sale with NULL rate, inactive new customer, foreign / linked / other user's slip → `RECEIVABLE_SLIP_INVALID`; others → `RECEIVABLE_REFERENCE_INVALID` with the right path and code |
| IT-RC-B08 | Invariant queries (received = Σ approved line doc; reserved = Σ pending + revision line doc) after every scenario |
| IT-RC-B09 | **Sale used:** auto-approved Sale referenced by a DRAFT receivable → `PUT /sale/{id}` and delete → `409 SALE_IN_USE {usedBy}`, master port **not called**, no `sale_sync_op` row; after the receivable is deleted or rejected they succeed; `GET /sale/{id}` `flow.usedBy` set / cleared; Sale counters exposed; existing Sale suites green |
| IT-RC-B10 | Race: concurrent receivable create and Sale delete on the same Sale → exactly one wins (either `SALE_IN_USE` or `sync_pending`), counters consistent |
| IT-RC-B11 | Permissions per route (VIEW / ADD / EDIT / DELETE / APPROVE), approver-only get and slip of a pending receivable, denied otherwise; CSRF on mutations |
| IT-RC-B12 | Slips: PNG / JPEG ≤ 5 MiB ok; GIF, renamed text, 0 B, > 5 MiB refused; stored under `files/receivable-slip/` with `source_type = 'receivable.slip'`; read headers; second BANK_TRANSFER → `duplicate`; limiter 429 |
| IT-RC-B13 | Lists and picker: keyset order, filters, deleted view, `q` escaping, company-value sorts with mixed currencies, `total`; query budgets (list 2, picker 2 + 1 master call, get ≤ 4, save ≤ 10 local statements + ≤ 2 master calls) |
| IT-RC-B14 | Numbering: Document Setup `receivable` with prefix `REGMS` + start 2609001 → `REGMS2609001`, then `REGMS2609002`; `markUsed` on create only |
| IT-RC-B15 | Approval platform: `GET /approval-settings` has 6 inventory items incl. `receivable` (ON); OFF refused with pending / revision receivables; `/approval/summary` + `/approval/pending?type=receivable` (row shape, `qty` → line count, search by sale doc no); notifications to approvers / creator with `documentType: "receivable"`; existing approval suites green |
| IT-RC-B16 | Master unavailable during create / update / submit → `503 MASTER_UNAVAILABLE`, nothing written |
| IT-RC-B17 | Master internal routes (`backend-api-master`): `receivable/reference` (active customers ≤ 1,000 + included inactive, company currency, numbering configured for `receivable`), `receivable/prepare` (found / missing / inactive), numbering resolve accepts `receivable`; service-token required |
| IT-RC-B18 | Migration up on a copy of dev: existing Sales get counters 0; rollback file restores the previous schema while no receivable exists |

## Measurements

- M-RC-01: slip storage growth after go-live.
- M-RC-02: p95 of a 50-line save (target < 100 ms local + master calls) and inventory RSS unchanged under the existing 256 MiB limit.

## Security routing

Before backend handoff the parent routes the final changed code once through `sec-auditor` and `security-auditor` (AGENTS.md).

## Implementation evidence (2026-12-02)

Recorded once by the backend role (BE-RC-009). Disposable PostgreSQL 18.6 (`127.0.0.1:5433`, tmpfs, removed after the run); real master internal API in the harness; dev DB untouched.

| Check | Result |
|---|---|
| UT-RC-B01…B06 + platform wiring (`backend-api-inventory/test/receivable/domain.test.ts`) | 13/13; amounts parity checked against `backend-api-master/src/payable/payable.amounts.ts` over a grid of rates / amounts |
| IT-RC-B01…B18 (`backend-api-inventory/test/receivable/receivable.db.integration.test.ts`) | 15/15 (B07 routes guards and B11 permissions are in the same file) |
| UT-RC-M01/M02 + IT-RC-B17 master part (`backend-api-master/test/inventory-internal/receivable-reads*.test.ts`) | pass |
| Regression: inventory sale / platform / load-to-stock / stock-adjustment / merge-split / stock-transfer-location / phase2 | 173 passed; IT-LS-B16 SSE timing flake in the combined run, 6/6 alone |
| Regression: master inventory-internal + document-setup | 79/80; IT-LS-B01 fails on the Payable change set (old partner down script vs the `payable` approval row) — not Receivable |
| tsc / ESLint (inventory, master) | clean |

N+1 review (Prisma query events, BEGIN/COMMIT excluded; auth is in-memory in the harness):

| Endpoint | Statements | Master calls | Multi-row evidence |
|---|---|---|---|
| `GET /receivable` | 2 (page + count) | 0 | same count for limit 1 and 5 |
| `GET /receivable/{id}` | 3 (header + setting subquery; lines ⋈ sale; payments ⋈ stored_file) | 0 | same count for 1 and 3 lines |
| `GET /receivable/outstanding` | 2 (page + count) | 1 (`receivable/reference`) | page of 3 Sales, mixed currencies |
| `GET /receivable/options` | 1 | 1 | — |
| `POST /receivable` | ≤ 10, equal for 1 and 3 lines | 2 (`prepare`, numbering resolve) | Sale lock one `= ANY … FOR NO KEY UPDATE`; children `createMany`; counters one `UPDATE … FROM (VALUES)` per counter |
| `POST /receivable/{id}/submit` | ≤ 12 | 1 (`prepare`) | 3-line receivable |
| `GET /approval/pending?type=receivable` | 1 | 0 | — |
| `GET /sale/{id}`, `GET /sale` | unchanged (usedBy and counters are subquery / columns of the existing statement) | unchanged | existing IT-SL-B12 budgets green |

Contract notes for the frontend: `VALIDATION_ERROR` is **422** (inventory platform convention, as Sale), not 400 as written in error-handling.md; codes and `fieldErrors` paths match the contract. `POST /receivable/{id}/delete` returns `{id, version, status}`. `GET /receivable/{id}` requires `receivable:VIEW` (inventory `canApprove` already includes VIEW). Measurements M-RC-01/02 remain for after go-live.
