# ADR-0062: Receivable document — receiving payment for approved Sales with split payment methods

- Status: **Accepted** (2026-12-02)
- Date: 2026-12-02
- Feature / source UI revision: `receivable` / UI revision 1 (ui-spec, written in parallel: [ui-spec](../apps/frontend/receivable/ui-spec.md); design `21.png`)
- SA revision: **1** (APPROVED) — [decisions](../apps/backend/inventory/receivable/decisions.md) (SA-RC-01…24, SQ-RC-01…14 with recommended defaults)
- Deciders: project owner
- Approval evidence: owner chat 2026-12-02 "อนุมัติ" (relayed by the parent): SA revision 1 approved with every SQ-RC-01…14 default; INF-RC-001 and the security reviews deferred by the owner to later. Owner request 2026-12-02 (Thai, translated): "Start the Receivable page like Payable; the only differences: Receivable takes Sale documents to receive payment, and the account is a customer." This authorizes the design work only.
- Numbering note: `0060` is used twice; 0061 is Payable; this ADR takes the next free number, **0062** (checked 2026-12-02).
- Supersedes / related ADRs: **mirrors** [ADR-0061](0061-payable-document.md) (Payable, Accepted 2026-12-01) decision by decision, except where the owning service differs. **Follows** [ADR-0052](0052-load-to-stock-in-backend-api-inventory.md) D1 (Account modules belong to `backend-api-inventory`), D8 (inventory approval setting), D10 (numbering through master), D12 (inventory Approve Center / notifications). **Amends** [ADR-0050](0050-approval-setting-draft-send-to-approve.md) D1 (inventory approval type `receivable`) and D4 (the Sale "used" row gains "referenced by a live, non-rejected Receivable line"), and **completes** [ADR-0054](0054-sale-document.md) D7 ("later Receivable … modules add their rule"). Follows [ADR-0016](0016-per-user-menu-action-permissions.md)/[ADR-0020](0020-username-login-and-permission-matrix-v2.md) (catalog leaf `receivable` exists), [ADR-0024](0024-production-host-4gb-2vcpu.md), [ADR-0025](0025-gms-domain-routing-and-trpc.md) (inventory = REST), [ADR-0030](0030-permanent-retention-for-user-uploaded-files.md), [ADR-0045](0045-transaction-document-soft-delete.md), [ADR-0046](0046-approval-review-status-and-approve-center-api.md), [ADR-0048](0048-line-photos-on-stock-documents.md), [ADR-0049](0049-notifications-sse.md), [ADR-0058](0058-sale-own-stock-from-load-to-stock.md).

## Context

Payable (ADR-0061) settles approved Purchases in `backend-api-master`. The owner wants the same page for the other side: settle approved **Sales** of a **customer**.

Facts from the checkout (2026-12-02, branch `feat/01-12-26-payable`, inspected read-only):

- `inventory.sale` (`backend-api-inventory`, migration `20261119090000_sale` + later) has `status` (ADR-0050 five values), `provisional` (true only while an approval-OFF create is waiting for master), `sync_state` (`IDLE` | `SYNCING` while the Sale → master saga runs), `applied_revision`, `customer_id` + `customer_code_snapshot` / `customer_name_snapshot`, `currency_code`, `exchange_rate numeric(18,6)` (Selling Rate; NULL for the company currency; company units per 1 sale unit — ADR-0058 prices = company price ÷ rate), `grand_total numeric(18,2)`, `due_date`, `auto_approved`, `deleted_at`, `version`. **No received tracking.**
- Sale writes: approval ON → reviewed APPROVED Sales are read-only; approval OFF → auto-approved Sales are edited / deleted through tx0 (guarded `UPDATE`, `sync_state = 'SYNCING'`) → master call → tx1 (`applyStatus` rewrites the header incl. `grand_total`). "Used" today = master refuses a release below `purchased` (`SALE_IN_USE {stockIds}`); `flow.usedBy` is always null.
- Inventory platform: `inventory.approval_setting` (`INVENTORY_APPROVAL_TYPES` = 5 types), `readSettingForShare`, inventory `/approval/summary|pending`, notification store + SSE hub (`NOTIFICATION_DOCUMENT_TYPES`), `approvers(leaf)` from `auth.permission_holders` (any leaf), `@gms/storage` local-fs photo services with multipart upload, shared limiters, `inventory.stored_file`, numbering resolved through master `POST /internal/v1/inventory/document-numbering/resolve` (allow-list `INVENTORY_NUMBERING_KEYS`) with a local running number under an advisory lock.
- Document Setup key `receivable` exists (default code `RC`); auth catalog leaf `receivable` exists (Account group); the inventory `Menu` type lacks it. Customers are master data (`partner.customer`), reached through master internal reads (`customerLineOptions`).
- Nginx has per-module upload locations for inventory (`/api/inventory/v1/sale/photos`, 6 MiB).

## Decision

**D1 — Owner and boundary.** New module `src/modules/receivable/` in `backend-api-inventory` (Hono, REST base `/api/inventory/v1/receivable`), tables in schema `inventory`, next to Sale which it settles. No new service, container, gateway, queue or package. Receivable writes are **local inventory transactions only** — no saga, no master write. Master is read (customers, company currency, numbering) before the transaction.

**D2 — Sources.** Only **Sale** documents with `status = 'APPROVED'` (reviewed or auto-approved), `deleted_at IS NULL`, `NOT provisional`, `sync_state = 'IDLE'`, same customer, outstanding > 0, usable rate. Any sale currency. A SYNCING Sale (edit / delete in flight) is not receivable until its saga finishes.

**D3 — Company currency, per-line Selling Rate.** As ADR-0061 D3: header currency = Company Profile currency read from master at create, stored; each line stores the sale currency, the rate (1 for the company currency, else the Sale's `exchange_rate`), `received_amount` (company, typed) and `received_amount_doc` (sale currency), conversion half-up 2 dp, exact-settle rule, no FX gain/loss.

**D4 — Counters and reservation.** Migration adds to `inventory.sale`: `received_amount` (APPROVED receivables) and `receivable_reserved_amount` (PENDING_APPROVAL and REVISION_REQUESTED receivables), `numeric(18,2) NOT NULL DEFAULT 0`, CHECK `0 ≤ each` and `received + reserved ≤ grand_total`. Outstanding = `grand_total − received − reserved`. Submit reserves (re-checked under lock), Revise keeps, Approve moves reserved → received, Reject / delete release; approval OFF applies straight to `received_amount`. Partial index `sale_receivable_open_idx`. Counter changes never bump `sale.version` and never touch `sync_state`.

**D5 — Concurrency.** One `WRITE_TX` per write. Lock order: `approval_setting` row `FOR SHARE` → numbering advisory lock (create) → receivable header (guarded `version` update) → referenced Sale rows `SELECT … FOR NO KEY UPDATE` **in id order** (old ∪ new; drafts too) → one `UPDATE … FROM (VALUES …)` per counter. Sale writers lock their own row (guarded `UPDATE`) first and then probe `receivable_line`; Sale tx1 runs only on a SYNCING Sale, which receivable refuses — no cycle and no lost update.

**D6 — Approval (joins ADR-0050 in inventory).** Approval type `receivable` in `inventory.approval_setting` (CHECK + seed ON). Statuses and header columns as ADR-0061 D6. Endpoints `POST /receivable/{id}/submit|approve|request-revision|reject` (Sale route names). Inventory Approve Center `/approval/summary` and `/approval/pending?type=receivable` (party = customer, value = grand total, `lineCount`), notifications `documentType: "receivable"` in the inventory feed (approvers = holders of `receivable:APPROVE` + `VIEW`). Edit / delete only in DRAFT / REVISION_REQUESTED (ON) or auto-approved APPROVED (OFF; never used). Soft delete; **no Restore**.

**D7 — Sale "used" (amends ADR-0050 D4, completes ADR-0054 D7).** A Sale is also used while any receivable line references it whose receivable is not deleted and not REJECTED — drafts included. Auto-approved Sale edit / delete then answer `409 SALE_IN_USE {usedBy: <receivable doc no>}` **in tx0, before any master call**; `GET /sale/{id}` returns `flow.usedBy` and `canEdit/canDelete = false`.

**D8 — Model.** `inventory.receivable`, `inventory.receivable_line` (≤ 50, unique per sale), `inventory.receivable_payment` (≤ 4, unique per method: `BANK_TRANSFER` with `bank_name` 1–100 + `paid_at` + optional `slip_file_id`; `CASH`; `CARD` optional note; `OTHER` required describe). Σ lines = Σ payments = grand total > 0, else `VALIDATION_ERROR payments short/over {difference}`. Customer is a master id (no FK) + code / name snapshots. Slips: JPEG/PNG ≤ 5 MiB, multipart (inventory convention), `@gms/storage` module `receivable-slip`, `inventory.stored_file.source_type = 'receivable.slip'`, route `/api/inventory/v1/receivable/slips`, kept permanently. Number: Document Setup key `receivable`.

**D9 — Master touch points (read-only, additive).** `INVENTORY_NUMBERING_KEYS` gains `receivable`; new internal reads `GET /internal/v1/inventory/receivable/reference` (customers ≤ 1,000 + company currency + numbering configured) and `GET /internal/v1/inventory/receivable/prepare?customerId=` (one customer + company currency). Save makes ≤ 2 master calls (prepare + numbering on create), both before the transaction; master down → `503 MASTER_UNAVAILABLE`, nothing written.

**D10 — Permissions.** Inventory `Menu` gains `receivable`. VIEW: list / get / options / next-number / outstanding / slip read; ADD: create (+ slip upload, submit); EDIT: update (+ slip upload, submit); DELETE: delete; APPROVE: approve / reject / request-revision, Approve Center, read-only get and slip of pending receivables. Mutations need the platform CSRF check. No auth migration.

**D11 — Bank accounts deferred.** As ADR-0061 D9: free-text bank name (the company bank that received the money); a later nullable `bank_account_id` is additive.

Editable diagrams: [sequence](../apps/backend/inventory/receivable/sequence-diagram.md), [database](../apps/backend/inventory/receivable/database-diagram.md), main flow `document/diagram/receivable-flow.md` (ui-spec owned). Dependencies: none new ([tech-stack](tech-stack.md) unchanged).

## Alternatives

- **Receivable in `backend-api-master` next to Payable.** One tRPC style with Payable and reuse of `src/payable/**` code, but Sale lives in inventory: master would need a cross-service saga to write Sale counters and an extra "used" call in every Sale edit. Contradicts ADR-0052 D1 / ADR-0054 D1 (Account modules in inventory). Rejected.
- **Counters in master (`partner.sale_consumption`).** Wrong owner; Sale header and amounts are inventory data. Rejected.
- **Derive outstanding from live receivable lines on every read.** Same reasons as ADR-0061 Alternatives. Rejected.
- **Allow receiving a SYNCING Sale.** Its amount may change in tx1; would need the saga to re-check counters. Rejected (wait seconds; `sync_pending`).
- **Customer snapshot from the Sale instead of master.** Saves one master call but shows a stale name and cannot check the customer still exists. Offered as SQ-RC-07 alternative.
- **Raw-body slip upload (Payable style).** Inventory modules all use multipart `file`; one convention per service wins.

## Consequences and capacity

- Inventory migration (additive, one file `20261202090000_receivable` + `prisma/rollback/20261202090000_receivable.down.sql`): two `sale` counters + CHECK + partial index; three tables with CHECKs and indexes; `approval_setting_type_check` + seed `('receivable', true)`. Backfill: counters 0. Rollback: drop while no receivable exists; with data, forward-fix only.
- Inventory code touched: `platform/approval/settings.ts` (type), `platform/notification/store.ts` (document type), `platform/auth/principal.ts` (`Menu`), `platform/master-api.ts` (`NumberingKey`, two reads), `app.ts` (routes, body cap path, Approve Center summary/pending, notification `scope=all` types), Sale module (`used` probe in update / remove tx0, `flow.usedBy`, additive output fields).
- Master code touched (read-only API, parent-serialized because the Payable work is uncommitted in the same tree): `inventory-internal` schemas / controller / service.
- Nginx: one new `location ^~ /api/inventory/v1/receivable/slips` (`client_max_body_size 6m`) in `docker/nginx/gms-dev.conf` (and any production profile infra maintains) — **infra handoff** (no new container, network, volume, secret or egress; existing inventory storage root, new prefix `files/receivable-slip/`). Devops: no new image or variable.
- Capacity (4 GB / 2 vCPU): no new process, pool, cache or job; inventory stays 0.20 vCPU / 256 MiB / pool 5 + authz 1. A save locks ≤ 50 sale rows and writes ≤ 55 rows in one transaction; ≤ 2 master calls (5 s timeout, shared ≤ 4-socket client) before it. Reads keyset ≤ 50. Slip uploads use the shared limiter (≤ 3 in flight).

## Acceptance and approval

- Observable checks: [testing](../apps/backend/inventory/receivable/testing.md) — partial receipt keeps the Sale in the picker; exact settle of a foreign Sale leaves 0.00; submit reserves, reject / delete release, approve moves reserved → received; concurrent submits → one `RECEIVABLE_EXCEEDS_OUTSTANDING`; SYNCING / provisional Sales refused; Sale referenced by a draft refuses edit / delete with `SALE_IN_USE {usedBy}` before master is called; Approve Center lists pending receivables.
- Covers SA revision 1: this ADR; [decisions](../apps/backend/inventory/receivable/decisions.md); [api-contract](../apps/backend/inventory/receivable/api-contract.md); [architecture](../apps/backend/inventory/receivable/architecture.md); [authorization](../apps/backend/inventory/receivable/authorization.md); [database-diagram](../apps/backend/inventory/receivable/database-diagram.md); [sequence-diagram](../apps/backend/inventory/receivable/sequence-diagram.md); [error-handling](../apps/backend/inventory/receivable/error-handling.md); [dependencies](../apps/backend/inventory/receivable/dependencies.md); [testing](../apps/backend/inventory/receivable/testing.md); BE-RC / INF-RC items in [task/todo/receivable.md](../task/todo/receivable.md). No packages.
- After approval: status → Accepted with evidence; amendment notes added to ADR-0050 (D1, D4) and ADR-0054 (D7); backend starts BE-RC-001 in TODO order; infra receives INF-RC-001 through the parent.
