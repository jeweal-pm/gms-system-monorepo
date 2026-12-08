# ADR-0064: O/S Payable report — open Purchases with a balance to pay, read-only in `backend-api-master`

- Status: **Accepted** 2026-12-03; **Revision 2 Accepted 2026-12-07** (owner chat 2026-12-07, see [Revision 2](#revision-2--due-date-range-and-settled-documents-in-range-accepted-2026-12-07))
- Date: 2026-12-03; revision 2: 2026-12-07
- Feature / source UI revision: `os-payable` / UI revision 1 (ui-spec, written in parallel: `document/apps/frontend/os-payable/ui-spec.md`); revision 2 UI delta recorded in [task/todo/os-payable.md](../task/todo/os-payable.md) revision 2
- SA revision: **2** (approved 2026-12-07; revision 1 approved 2026-12-03) — [decisions](../apps/backend/master/os-payable/decisions.md) (SA-OP-01…17; no open owner question, every SQ-OR default mapped; revision 2: SA-OP-18…25 mirroring SA-OR-18…25)
- Deciders: project owner
- Approval evidence: owner request 2026-12-03 (Thai, translated): "O/S Payable — uxui write the UI spec and SA write the ADR. The page is the same as O/S Receivable, only Sale documents become PU (Purchase) documents. Frontend and backend start right after." The owner authorized implementation of the written design, mirroring all accepted O/S Receivable decisions ([ADR-0063](0063-os-receivable-report.md): SQ-OR defaults; Balance counts approved payments only) mapped to Purchase / Payable.
- Numbering note: `0060` and `0061` are each used twice; 0063 is O/S Receivable; this ADR takes the next free number, **0064** (checked 2026-12-03).
- Supersedes / related ADRs: **mirrors** [ADR-0063](0063-os-receivable-report.md) D2–D7; **uses** [ADR-0061](0061-payable-document.md) D3 (rate rule) and D4 (Purchase counters `paid_amount` / `payable_reserved_amount`; its "future O/S Payable report" alternative is realised here), [ADR-0042](0042-purchase-document-and-stock-deduction.md) (Purchase); **narrows** the "Account Outstanding in `backend-api-inventory`" grouping of [ADR-0052](0052-load-to-stock-in-backend-api-inventory.md) D1 to the receivable side (Payable data lives in master; the same ADR forbids direct reads of another service's tables); [ADR-0016](0016-per-user-menu-action-permissions.md)/[ADR-0020](0020-username-login-and-permission-matrix-v2.md) (leaf `outstanding-payable` exists); [ADR-0024](0024-production-host-4gb-2vcpu.md); [ADR-0025](0025-gms-domain-routing-and-trpc.md) (master = tRPC). Distinct from [ADR-0044](0044-purchase-outstanding-report.md) Purchase Outstanding (Memo Stock owed per vendor memo).

## Context

The owner wants the O/S Receivable page for the buying side: one row per **Purchase (PU)** that still has money to pay, expandable to the Payables made against it.

Facts from the checkout (2026-12-03, branch `feat/03-12-26-os-payable`, read-only):

- `partner.purchase` (`backend-api-master`) carries `status`, `deleted_at`, `vendor_id` + code / name snapshots, `doc_no`, `doc_date`, `due_date NOT NULL`, `ref`, `currency_code`, `exchange_rate` (NULL for the company currency), `grand_total numeric(18,2)`, `line_count`, and since `20261201090000_payable` the counters `paid_amount` (APPROVED payables) and `payable_reserved_amount` (PENDING_APPROVAL + REVISION_REQUESTED), purchase currency, CHECK `paid + reserved ≤ grand_total`. No `provisional` / `sync_state` (Purchase has no inventory saga).
- Indexes: `purchase_list_idx`, `purchase_vendor_idx (vendor_id, doc_date DESC)`, `purchase_payable_open_idx (vendor_id, doc_date DESC, id DESC) WHERE APPROVED ∧ live ∧ paid + reserved < grand_total` (Payable picker).
- `partner.payable_line` (unique per payable × purchase, `payable_line_purchase_idx`) carries `paid_amount` (company, typed), `paid_amount_doc`, `exchange_rate`, `remark`; header `partner.payable` has `doc_no`, `doc_date`, `status`, `deleted_at`. The company currency is `partner.company_profile.currency_code` (row id 1) in the same schema.
- Master reports (Memo / Purchase Outstanding) run with `SET LOCAL statement_timeout = 15 s`, `work_mem 16 MB`, REPEATABLE READ and **no concurrency guard**; Prisma pool 5; `api-master` 0.25 vCPU / 384 MiB. The inventory `ReportGuard` (2 in flight, 5 s) cannot be shared across processes.
- Auth catalog: leaf `outstanding-payable` "O/S Payable" (group `account-outstanding`, nine actions); frontend slug `os-payable` → `outstanding-payable`. `MasterMenu` lacks it.

## Decision

**D1 — Owner and boundary.** New read-only module `src/os-payable/` in `backend-api-master`, tRPC router `osPayable` (queries `options`, `rows`, `payables`) on `/api/master/trpc`. Reads only schema `partner` (`purchase`, `purchase_line`, `payable`, `payable_line`, `company_profile`). No write, no new service, container, gateway, queue, cache, package, master→inventory call or Nginx change.

**D2 — Row set.** *(Amended by revision 2 R2-D2: with a due-date range, fully paid Purchases due in the range are also listed.)* One row per Purchase with `status = 'APPROVED'`, `deleted_at IS NULL` and **balance > 0**, `balance = grand_total − paid_amount` (APPROVED payments only). A Purchase with only pending payables stays listed (pending shown separately) until they are approved. No `syncPending` field.

**D3 — Amounts and currency.** As ADR-0063 D3 with the Payable rate rule (ADR-0061 D3): purchase-currency values `amountDoc`, `paidDoc`, `pendingDoc`, `balanceDoc`; company values `amount`, `balance`, `pending` = half-up 2 dp of doc × rate, `paid = amount − balance`. A foreign Purchase without a rate: company values `null`, excluded from totals (`excludedNoRate`). The company currency is read in the same SQL statement (no HTTP, no cache).

**D4 — Status.** *(Amended by revision 2 R2-D3/R2-D4: row status `SETTLED`, filters `all` (default) and `settled`.)* `asOf` = Bangkok today in PostgreSQL; `overdueDays = asOf − due_date`; `OVERDUE` when > 0 else `OPEN`; filter `notSettled` (default) | `overdue` | `open` | `dueIn7Days`.

**D5 — Procedures.** *(Amended by revision 2 R2-D1/R2-D6: doc-date `from` / `to` replaced by due-date `dueFrom` / `dueTo`; `options` accepts the range.)* `osPayable.options` (company currency + vendors with a listed Purchase, ≤ 1,000); `osPayable.rows` (`q` over doc no, ref, vendor code / name and line stone codes; `vendorIds` ≤ 50; doc-date `from` / `to` ≤ 366 days; `status`; sorts `dueDate` (default asc) / `docNo` / `docDate` / `vendor` / `amount` / `paid` / `balance`; numbered paging 1..200 × 10 | 25 | 50, default 25) returning the page **and** `summary` (counts without the status filter, totals and `excludedNoRate` with it); `osPayable.payables({ purchaseIds })` (≤ 25 APPROVED live Purchases; per Purchase its payables in APPROVED / PENDING_APPROVAL / REVISION_REQUESTED, ≤ 100, `truncated`). Rows carry `lineCount`, first / extra stone codes and `payableCount`. No Excel; Print is the browser print.

**D6 — Query plan and limits.** *(Amended by revision 2 R2-D7: a range uses the new `purchase_os_payable_due_idx`.)* One statement per procedure after one `set_config` round trip; rows = materialized open set → counts / totals → page → laterals for the page rows only; open predicate in the scan (INV-20261029-004). **New partial index** `purchase_os_payable_idx (doc_date DESC, id DESC) WHERE status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total` (migration `20261203100000_os_payable`). Bounds through a **new master-local `ReportGuard`** (`src/common/report-guard.ts`, a port of the inventory guard): 2 in flight per process, 250 ms wait → 503 `OS_PAYABLE_BUSY` (`retryAfterSeconds 2`), READ ONLY, `statement_timeout` 5 s → 503 `OS_PAYABLE_TIMEOUT`, JIT off. Existing master reports are not moved onto it in this revision.

**D7 — Permissions.** `MasterMenu` gains `outstanding-payable`; every procedure requires `outstanding-payable:VIEW` before validation and any query (`purchase:VIEW` / `payable:VIEW` do not grant it; 403 `PERMISSION_DENIED`). PRINT / EXCEL remain frontend gates. Links to Purchase / Payable use their own procedures and grants. No auth catalog or migration change.

Editable diagrams: [sequence](../apps/backend/master/os-payable/sequence-diagram.md), [database](../apps/backend/master/os-payable/database-diagram.md); main flow `document/diagram/os-payable-flow.md` (ui-spec owned). Dependencies: none new ([tech-stack](tech-stack.md) unchanged).

## Alternatives

- **Report in `backend-api-inventory` beside O/S Receivable (literal reading of ADR-0052 D1).** Inventory would read master's `partner` tables or need a new bulk internal master API plus pagination across services. Contradicts the no-cross-schema-read rule and ADR-0063's own reasoning. Rejected.
- **Inventory REST shape via a master HTTP controller.** Identical URLs for both reports, but master's public API is tRPC (ADR-0025) and HTTP controllers there exist only for binary uploads. Rejected; field names are mirrored instead.
- **Balance net of pending (`grand_total − paid − reserved`).** Reuses `purchase_payable_open_idx`, no migration; a fully pending Purchase would vanish before any money is approved. Rejected (owner: approved payments only).
- **Derive paid from payable lines per row.** Grouped join over payment history on every call; counters are maintained under lock (ADR-0061 D4). Rejected.
- **Reuse master's memo-outstanding report pattern (15 s, no guard).** Unbounded concurrent long reads against a pool of 5. Rejected for the new report; retrofitting the old ones is a separate decision.
- **Server Excel.** No approved library; deferred as for O/S Receivable.

## Consequences and capacity

- Master migration (additive, one file `20261203100000_os_payable` + `prisma/rollback/20261203100000_os_payable.down.sql`): one partial index on `partner.purchase`. No backfill; rollback `DROP INDEX` (no data impact). Short `SHARE` lock during the build (Purchase small today; PF-OP-04).
- Master code touched: `src/master/authorization.ts` (`MasterMenu`), `src/master/router.ts` (`osPayable` router; service defaulted in `createMasterRouter`, no `app.module.ts` / `main.ts` change), `src/common/errors.ts` (2 messages), new `src/common/report-guard.ts`, new `src/os-payable/{os-payable.service,os-payable.schemas}.ts`, `prisma/schema.prisma` (index declaration). Purchase, Payable and inventory unchanged.
- **Infra: none** (no new route prefix, body size, container, image, network, volume, secret or egress). **Devops: none** (same image, no new variable; migration runs in the existing master migrate step).
- Capacity (4 GB / 2 vCPU): no new process, pool, cache or job. `api-master` stays 0.25 vCPU / 384 MiB / pool 5; O/S Payable holds ≤ 2 connections for ≤ 5 s. Rows statement proportional to the open set (estimate ≤ 20,000 open Purchases; ≤ 50 page laterals; response ≤ ~40 KB).

## Acceptance and approval

- Observable checks: [testing](../apps/backend/master/os-payable/testing.md) — fully paid Purchases absent; partial and pending-only Purchases listed with correct Paid / Pending / Balance; draft / rejected / deleted Purchases absent; counts ignore and totals honour the status filter; foreign Purchase converted with its rate, rate-missing excluded from totals; OVERDUE flips at Bangkok midnight; totals equal the sum over all pages; 1 statement per procedure after `set_config`; EXPLAIN uses `purchase_os_payable_idx`; `OS_PAYABLE_BUSY` / `_TIMEOUT` mapped; `PERMISSION_DENIED` without `outstanding-payable:VIEW`.
- Covers SA revision 1: this ADR; [decisions](../apps/backend/master/os-payable/decisions.md); [api-contract](../apps/backend/master/os-payable/api-contract.md); [architecture](../apps/backend/master/os-payable/architecture.md); [authorization](../apps/backend/master/os-payable/authorization.md); [database-diagram](../apps/backend/master/os-payable/database-diagram.md); [sequence-diagram](../apps/backend/master/os-payable/sequence-diagram.md); [error-handling](../apps/backend/master/os-payable/error-handling.md); [dependencies](../apps/backend/master/os-payable/dependencies.md); [testing](../apps/backend/master/os-payable/testing.md); BE-OP-001…005 in [task/todo/os-payable.md](../task/todo/os-payable.md). No packages.
- Accepted 2026-12-03 (evidence above): backend starts BE-OP-001 in TODO order; frontend consumes the contract once BE-OP-005 hands it back.

## Revision 2 — due-date range and settled documents in range (Accepted 2026-12-07)

- Status: **Accepted** 2026-12-07 by the project owner. SA revision **2**; mirrors [ADR-0063](0063-os-receivable-report.md) Revision 2 R2-D1…D8 with names mapped (Sale → Purchase, customer → vendor, received → paid, receivable → payable).
- Approval evidence: owner chat 2026-12-07, one approval for both reports: the SA proposal approved verbatim "ตามแนะนำ อนุมัติ" ("as recommended, approved") — (1) the Start → Due range filters the **Due date** (replaces Q-OP-11 / SA-OP-07 doc date), label `Due from → Due to`, purpose "who do I have to pay / collect from in this period"; (2) presets This week / Next 7 days / This month / Next month; (3) overdue documents filtered strictly by the range; empty range = all open documents as today; (4) default range empty; (5) print header "Due: dd/mm/yy – dd/mm/yy" — plus the owner addition, approved: "ตอนนี้ไม่สามารถดูที่จ่ายไปครบแล้วได้ ถ้าเลือก range ช่วงเวลาจะเห็นที่จ่ายครบไปแล้วได้ด้วย จะแสดงต่อเมื่อเลือกในช่วงเวลาพอดีๆ" (translated: "today fully paid documents cannot be seen; when a range is selected, fully paid documents should be visible too, only when they fall inside the selected range").
- Defaults chosen by SA inside that intent: SA-OP-18…25 in [decisions](../apps/backend/master/os-payable/decisions.md).
- Checkout facts (2026-12-07, branch `fix/07-12-26-outstanding` = origin/dev cb583de, read-only): `partner.purchase.due_date` `date NOT NULL`, **no index**; report index `purchase_os_payable_idx (doc_date DESC, id DESC)` over the open set (migration `20261203100000_os_payable`); CHECK `paid + reserved ≤ grand_total`; `src/os-payable/{os-payable.schemas,os-payable.service}.ts` and router `osPayable` implement revision 1; `osPayable.options` takes no input today.

**R2-D1 — Range parameters.** `osPayable.rows` and `osPayable.options` accept `dueFrom` / `dueTo` (`YYYY-MM-DD`, inclusive, `purchase.due_date`), replacing `from` / `to` (removed → `unrecognized_keys`). Both or neither (`required` on the missing path), `before_from`, `range_too_long` (≤ 366 days) on `dueTo`. `options` input becomes `{ dueFrom?, dueTo? }` (still optional; any other key refused).

**R2-D2 — Row set.** No range: revision 1 open set. Range: `status = 'APPROVED' AND deleted_at IS NULL AND grand_total > 0 AND due_date BETWEEN dueFrom AND dueTo` — open and **settled** (`paid_amount = grand_total`). Overdue Purchases due before the range are not listed; zero-total Purchases never.

**R2-D3 — Row status.** `OsPayableStatus = "OPEN" | "OVERDUE" | "SETTLED"`; `SETTLED` when `paid_amount ≥ grand_total`; settled rows: `balanceDoc = balance = "0.00"`, `paid = amount`, `pending = "0.00"`, normal `payableCount` and expansion; `overdueDays` still returned.

**R2-D4 — Status filter, counts, totals.** As ADR-0063 R2-D4: `all` (default) | `notSettled` | `overdue` | `open` | `dueIn7Days` | `settled`; counts gain `all`, `settled`; totals honour the filter (`totals.paid` includes settled rows).

**R2-D5 — Sort and paging.** Unchanged.

**R2-D6 — Options and expansion.** `options` with a range = vendors of the open set ∪ settled Purchases due in the range; `osPayable.payables` unchanged.

**R2-D7 — Query plan, index and limits.** One statement per procedure on the master-local `ReportGuard` (2 in flight, 5 s, READ ONLY, JIT off, `OS_PAYABLE_BUSY` / `_TIMEOUT` unchanged). No range → `purchase_os_payable_idx`; range → **new additive partial index** `purchase_os_payable_due_idx ON partner.purchase (due_date, id) WHERE status = 'APPROVED' AND deleted_at IS NULL`, bounded by ≤ 367 days. Migration `20261207100000_os_payable_due` + `prisma/rollback/20261207100000_os_payable_due.down.sql`. No other schema change, no backfill.

**R2-D8 — Frontend behaviour.** As ADR-0063 R2-D8; the settled pill reads "Paid".

Alternatives: as ADR-0063 Revision 2.

Consequences and capacity (revision 2): master code `src/os-payable/{os-payable.schemas,os-payable.service}.ts`, `src/master/router.ts` (options input), `prisma/schema.prisma`, one migration. **Infra and devops: none** (same image, no variable, migration in the existing master migrate step). `api-master` 0.25 vCPU / 384 MiB / pool 5 unchanged; a ranged call materializes ≤ the approved Purchases due in 367 days (estimate ≤ 40,000 at PF seed scale), PF-OP-06…08 measure plan / p95 / spill (transaction-local `work_mem` 16 MB only if a spill is shown, SA-OP-15).

Covers SA revision 2: this section; [decisions](../apps/backend/master/os-payable/decisions.md) SA-OP-18…25; [api-contract](../apps/backend/master/os-payable/api-contract.md); [architecture](../apps/backend/master/os-payable/architecture.md); [database-diagram](../apps/backend/master/os-payable/database-diagram.md); [sequence-diagram](../apps/backend/master/os-payable/sequence-diagram.md); [error-handling](../apps/backend/master/os-payable/error-handling.md); [testing](../apps/backend/master/os-payable/testing.md); BE-OP-006…008 and FE-OP-013…018 in [task/todo/os-payable.md](../task/todo/os-payable.md) revision 2. Authorization and dependencies unchanged. No packages.
