# Testing: master / os-payable

- SA revision 1 (approved 2026-12-03). Follows `document/workflow/automated-testing.md`. Tests under `backend-api-master/test/os-payable/` (unit + router + DB integration on a disposable PostgreSQL, as `test/payable/`). Mirrors [inventory/os-receivable testing](../../inventory/os-receivable/testing.md) UT-OR-B / IT-OR-B / PF-OR.

## Unit (UT-OP-B)

| ID | Check |
|---|---|
| UT-OP-B01 | Input schemas: defaults (`status=notSettled`, `sort=dueDate`, `dir=asc`, page 1, size 25); `dir` default `desc` for `docDate`; unknown key → `unrecognized_keys`; `from > to` → `to/before_from`; span 367 days → `to/range_too_long`; `q` trimmed, > 100 → error; `pageSize` 20 / `page` 201 → error; `vendorIds` 51 or a bad uuid → error; `purchaseIds` empty / 26 / bad → error; duplicate ids de-duplicated |
| UT-OP-B02 | Mappers: money 2 dp, `rate` 6 dp or null, `paid = amount − balance`, signed `overdueDays`, status, no `syncPending` key, empty page → `items: []` with summary; history grouping / `truncated` at 101 |
| UT-OP-B03 | Router: `PERMISSION_DENIED` before any service call without the grant (and with only `purchase:VIEW` / `payable:VIEW` / `purchase-outstanding:VIEW`); super admin passes; invalid input → `VALIDATION_ERROR` with `fieldErrors` after the grant check |
| UT-OP-B04 | `report-guard.ts`: third concurrent run waits; slot handed to the waiter on release (never > 2 active); full 250 ms → `OS_PAYABLE_BUSY` + `details.retryAfterSeconds: 2`; 57014 → `OS_PAYABLE_TIMEOUT` + `limitSeconds: 5` (no raw text); other errors pass through; `set_config` is the first statement |

## Integration (IT-OP-B, real PostgreSQL)

| ID | Check |
|---|---|
| IT-OP-B01 | Row set: APPROVED unpaid / partial / pending-only listed; fully paid (balance 0) absent; DRAFT, PENDING, REVISION, REJECTED, deleted Purchases absent |
| IT-OP-B02 | Amounts: THB Purchase and USD Purchase (rate 35): `amount`, `paid`, `pending`, `balance` per formulas; a pending payable does not reduce `balance`; after its approval `paid` grows and balance falls; after rejection `pending` returns to 0; full approval removes the row |
| IT-OP-B03 | No rate: foreign Purchase with NULL rate → company fields null, excluded from totals, counted in `excludedNoRate`; NULLS LAST on `amount` both directions; no company profile row → `companyCurrency: null`, NULL-rate Purchases rate 1 |
| IT-OP-B04 | Status: due = Bangkok today → OPEN `overdueDays 0`; yesterday → OVERDUE 1; due in 7 days in `dueIn7Days`, in 8 not; counts ignore the status filter, totals and `total` honour it |
| IT-OP-B05 | Filters: `q` on doc no / ref / vendor code / name / a line stone code, `%` and `_` escaped; `vendorIds` (2 ids); doc-date range inclusive |
| IT-OP-B06 | Sorts / paging: every sort key both directions, stable tie-break; `summary` and `total` identical on page 1 and page N and equal to the sums over all pages; page past the end → `items: []` with real summary |
| IT-OP-B07 | Row extras: `lineCount`; `firstStoneCode` = lowest-position non-empty code, `extraStoneCodes` = distinct others; `payableCount` counts APPROVED / PENDING / REVISION, not DRAFT / REJECTED / deleted |
| IT-OP-B08 | Payables: per Purchase in request order, statuses filtered as IT-OP-B07, doc-date order, company amount as typed, `paidAmountDoc`, `remark`; > 100 → 100 + `truncated`; unknown / DRAFT / deleted Purchase ids omitted; balance-0 Purchase still answered |
| IT-OP-B09 | Options: vendors with listed Purchases only, latest snapshot name, ≤ 1,000, name order; `companyCurrency` from the profile |
| IT-OP-B10 | Statement budget (N+1, Prisma query event / `$on('query')` counter): rows = 2 statements (`set_config` + 1) for any page size / filter; payables = 2 for 25 ids; options = 2; no per-row query from the service |
| IT-OP-B11 | Read only: the report transaction rejects writes; a concurrent Payable approve (Purchase `FOR UPDATE` + counter update) is not blocked |
| IT-OP-B12 | Migration: `migrate deploy` creates `purchase_os_payable_idx` with the exact predicate; rollback drops only it |

## Performance / plan (PF-OP, recorded once in the Evidence section)

| ID | Check |
|---|---|
| PF-OP-01 | Seed 200,000 Purchases (20,000 open, 500 vendors, ≤ 10 lines each) + 100,000 payable lines: rows unfiltered / one vendor / `q` (doc no and stone code) / overdue / `balance` sort / page 200 ≤ 500 ms p95 locally (target; record actual) |
| PF-OP-02 | `EXPLAIN (ANALYZE, BUFFERS)` of the rows statement: base scan on `purchase_os_payable_idx` (or BitmapAnd with `purchase_vendor_idx`), rows examined ≈ open set, CTE scanned once, laterals ≤ page size loops; no aggregation over settled history |
| PF-OP-03 | No temp spill at the default `work_mem`; if spilled, apply SA-OP-15's transaction-local 16 MB and re-measure |
| PF-OP-04 | Migration index build time on the seed (deploy note) |
| PF-OP-05 | `payables` for 25 Purchases with up to 100 payables each ≤ 100 ms; uses `payable_line_purchase_idx` |

## Evidence

Recorded once by backend (BE-OP-005), 2026-12-03, branch `feat/03-12-26-os-payable` (uncommitted working tree). Disposable PostgreSQL 18.6
(`f1-osp-pg`, tmpfs, 127.0.0.1:55447, `fsync=off`, `shared_buffers=64MB`); all master migrations incl. `20261203100000_os_payable` applied with
`prisma migrate deploy` to `f1_system` (integration) and `f1_perf` (measurements). Tests ran on the host (node 24.18.1); dev containers / dev DB untouched.

| Check | Command (backend-api-master) | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p .` | 0 errors |
| Lint | `npx eslint src "test/**/*.ts"` | 0 problems |
| UT-OP-B01…B04 | `vitest run test/os-payable` (schemas, service / mappers, report guard, router) | 4 files, 32 / 32 passed |
| IT-OP-B01…B12 + timeout | `PARTNER_TEST_DATABASE_URL=… vitest run test/os-payable/os-payable.db.integration.test.ts` | 13 / 13 passed |
| Full master suite (default) | `vitest run` | 82 files passed, 25 skipped; 801 tests passed, 178 skipped (opt-in DB) |
| Full master suite (with DB) | `PARTNER_TEST_DATABASE_URL=… vitest run` | 104 files passed, 3 skipped; 957 tests passed, 22 skipped (other opt-ins: auth DB, perf) |
| PF-OP-01…05 | `PARTNER_PERF_DATABASE_URL=…/f1_perf vitest run test/os-payable/os-payable.perf.db.integration.test.ts --silent=false` | 3 / 3 passed |
| Migration diff | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` | no line for `purchase_os_payable_idx` (only older unrelated SQL-only index / FK lines) |

### N+1 review (every procedure)

Traced: tRPC middleware `permitted("outstanding-payable","VIEW")` (context only, no query) → `withFieldErrors` (pure) → `domainCall` →
`OsPayableService` → `runReport` (guard; `set_config` round trip) → one `$queryRaw` → pure mappers (`mapOsPayablePage`, `mapOsPayableHistory`,
`mapOsPayableOptions`; no DB access). No loop issues a query; page-row extras (stone codes, payable count) are LATERALs inside the same statement
(`loops=50` in the plan), the company currency is a 1-row subselect in the same statement. Counted with Prisma query events (`PRISMA_QUERY_EVENTS=1`,
BEGIN / COMMIT excluded; no bind values logged) in IT-OP-B10.

| Procedure | Statements (incl. `set_config`) | 1 parent row | many rows | Result |
|---|---|---|---|---|
| `osPayable.rows` | `set_config` + 1 | 2 (pageSize 10, one vendor) | 2 (pageSize 50, > 10 rows; and filtered q + status + range + balance sort) | constant |
| `osPayable.payables` | `set_config` + 1 | 2 (1 id) | 2 (25 ids) | constant; per-Purchase lines via LATERAL on `payable_line_purchase_idx` (`loops=25`) |
| `osPayable.options` | `set_config` + 1 | — | 2 | constant (`DISTINCT ON` over the open predicate) |

### Performance (seed: 200,000 approved Purchases, 20,000 open, 500 vendors; 460,000 lines (3 per open / 2 per settled Purchase — as PF-OR, deviation from "≤ 10 each" to keep the tmpfs DB small); 102,500 payable lines, 25 open Purchases with 100+ payables each; p95 of 20 calls after 2 warm-ups, inside `runReport` with JIT off; seed 70 s)

| Case | p95 | Target |
|---|---|---|
| PF-OP-01 rows unfiltered (dueDate) | 112 ms | ≤ 500 ms |
| rows one vendor | 21 ms | ≤ 500 ms |
| rows q doc no | 184 ms | ≤ 500 ms |
| rows q stone code | 196 ms | ≤ 500 ms |
| rows overdue | 111 ms | ≤ 500 ms |
| rows balance desc | 109 ms | ≤ 500 ms |
| rows page 200 | 150 ms | ≤ 500 ms |
| PF-OP-05 payables 25 × 100 (2,500 lines, 13 truncated) | 45 ms (EXPLAIN 15 ms) | ≤ 100 ms |
| options | 57 ms | ≤ 500 ms |
| PF-OP-04 index build | 102 ms, 808 kB | record |

PF-OP-02 (EXPLAIN ANALYZE, BUFFERS): unfiltered → `Bitmap Index Scan on purchase_os_payable_idx` (rows 20000), CTE `f` scanned once, page
`top-N heapsort`, stone / payable laterals `loops=50`; one vendor → `BitmapAnd` of `purchase_vendor_idx` and `purchase_os_payable_idx` (400 rows);
`q` stone code → open set from `purchase_os_payable_idx` with the `EXISTS` planned as a hashed parallel seq scan of `purchase_line` (~130 ms of
the 184 ms; within target — a trigram index is not needed at this volume); payables → `purchase_pkey` + `payable_line_purchase_idx` (`loops=25`).
No settled history is aggregated. PF-OP-03: no `temp read/written` in any plan at the default `work_mem` (sorts in memory, ≤ 50 kB) — the
optional 16 MB transaction-local `work_mem` was not applied.
