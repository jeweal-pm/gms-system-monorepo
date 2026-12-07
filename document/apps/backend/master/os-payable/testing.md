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

## Revision 2 checks (approved 2026-12-07; SA-OP-18…25; BE-OP-006…008)

Mirror of [inventory/os-receivable revision 2 checks](../../inventory/os-receivable/testing.md#revision-2-checks-approved-2026-12-07-sa-or-1825-be-or-006008) with Purchase / vendor / paid names:

| ID | Check |
|---|---|
| UT-OP-B05 | `osPayableRowsSchema` / `osPayableOptionsSchema`: `dueFrom` / `dueTo` both-or-neither, `before_from`, `range_too_long`, malformed date; `from` / `to` → `unrecognized_keys`; status `all` (default) / `settled`. |
| UT-OP-B06 | Mapper `SETTLED` row and counts `all` / `settled`; router: options input validated after the grant. |
| IT-OP-B13 | No range = revision 1 results; settled Purchases absent. |
| IT-OP-B14 | Range: open + fully paid Purchases due inside listed (`SETTLED`); overdue before range / after range / draft / rejected / deleted / zero-total absent; inclusive bounds. |
| IT-OP-B15 | Status filters vs SETTLED, counts ignore status, totals (`paid` includes settled) = sum over all pages. |
| IT-OP-B16 | Options with a range include a vendor with only a settled Purchase in range; `payables` answers a settled Purchase. |
| PF-OP-06 | Ranged rows = 1 statement after `set_config`; EXPLAIN uses `purchase_os_payable_due_idx`; unranged plan unchanged. |
| PF-OP-07 | Ranged rows / options p95 on the seed (< 1 s target, 5 s limit); spill check. |
| PF-OP-08 | Migration `20261207100000_os_payable_due`: deploy, build time, `migrate diff` empty, rollback. |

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

### Revision 2 evidence (BE-OP-006…008, 2026-12-07)

Recorded once by backend, branch `fix/07-12-26-outstanding` (uncommitted working tree). Disposable PostgreSQL 18.6 `f1-osp2-pg` (tmpfs,
127.0.0.1:55448, `fsync=off`, `shared_buffers=64MB`, 768 MiB memory limit; removed after the run); all master migrations incl.
`20261207100000_os_payable_due` applied with `prisma migrate deploy` to `f1_system` (integration) and `f1_perf` (measurements). Tests ran on
the host (node 22.14.0); dev containers / dev DB untouched by the tests.

| Check | Command (backend-api-master) | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p .` | 0 errors |
| Lint | `npx eslint src "test/**/*.ts"` | 0 problems |
| UT-OP-B01…B06 | `vitest run test/os-payable` (schemas, service / mappers, report guard, router) | 4 files, 37 / 37 passed |
| IT-OP-B01…B16 + PF-OP-08 migration + timeout | `PARTNER_TEST_DATABASE_URL=… vitest run test/os-payable/os-payable.db.integration.test.ts` | 18 / 18 passed |
| Full master suite (default) | `vitest run` | 82 files passed, 25 skipped; 806 tests passed, 185 skipped (opt-in DB) |
| Full master suite (with DB) | `PARTNER_TEST_DATABASE_URL=… vitest run` | 104 files passed, 3 skipped; 967 tests passed, 24 skipped (other opt-ins: auth DB, perf) |
| PF-OP-01…08 | `PARTNER_PERF_DATABASE_URL=…/f1_perf vitest run test/os-payable/os-payable.perf.db.integration.test.ts --silent=false` | 5 / 5 passed |
| Migration diff | `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` | no line for `purchase_os_payable_due_idx` or `purchase_os_payable_idx` (only the older unrelated SQL-only index / FK lines) |

Implementation notes (inside the approved design, no contract change):

- **Rows statement slimmed** (same single statement, same result): revision 1 materialized three CTEs (`f`, `v`, `sf`); a 366-day range of
  73,400 rows wrote 3,387 temp blocks. Now ONE materialized CTE holds only the sort keys, amounts and status inputs; counts / totals / page
  read it with the status filter inline, and the page rows' display columns (`ref`, vendor id / code, currency, line count) come from a
  `purchase_pkey` join (`loops ≤ pageSize`). Temp fell to 890 blocks and p95 from 409 to 290 ms before `work_mem` was touched.
- **SA-OP-15 conditional applied:** the remaining spill (366-day range, ~7 MB at the 4 MB default) triggered the pre-decided transaction-local
  `work_mem = 16MB`: `ReportOptions.workMemMb` in `src/common/report-guard.ts` adds `set_config('work_mem', '16MB', true)` to the existing
  `set_config` round trip (no extra statement; database default unchanged); `OsPayableService` passes `OS_PAYABLE_WORK_MEM_MB = 16`.
  Bound: guard admits 2 reports → ≤ 32 MB per sort / hash node worst case.

#### N+1 review (revision 2, every procedure)

Trace unchanged (grant → `withFieldErrors` → `domainCall` → `runReport` (`set_config`) → one `$queryRaw` → pure mapper); `options` now passes the
validated range. Counted with Prisma query events in IT-OP-B10 (BEGIN / COMMIT excluded).

| Procedure | 1 parent row | many rows | Result |
|---|---|---|---|
| `osPayable.rows` (no range / range / range + `settled`) | 2 (pageSize 10, one vendor) | 2 (pageSize 50 > 10 rows; ranged `all` 50 rows; ranged `settled`; filtered q + overdue + range + balance sort) | constant; page display columns via `purchase_pkey` and laterals `loops=50` |
| `osPayable.options` (no range / range) | — | 2 / 2 | constant; ranged = `UNION ALL` of two index-backed arms in the one statement |
| `osPayable.payables` | 2 (1 id) | 2 (25 ids) | unchanged |

#### Performance (same seed as revision 1: 200,000 approved Purchases, 20,000 open, 500 vendors; due dates spread over 1,000 days; p95 of 20 calls after 2 warm-ups through `runReport` with JIT off and 16 MB `work_mem`; container 2 vCPU)

| Case | p95 | Target |
|---|---|---|
| PF-OP-07 rows range month (6,000 rows, 5,400 settled) all / settled / one vendor / balance desc | 37 / 40 / 17 / 41 ms | < 1 s |
| rows range month + `q` stone code | 368 ms | < 1 s |
| rows range 366 days (73,400 rows) / page 200 | 256 / 344 ms | < 1 s |
| options range month (77 vendors) / 366 days (380 vendors) | 65 / 232 ms | < 1 s |
| revision 1 cases re-measured (unranged): unfiltered / one vendor / q doc no / q stone code / overdue / balance desc / page 200 | 97 / 19 / 263 / 302 / 104 / 103 / 184 ms | ≤ 500 ms |
| payables 25 × 100 / options (no range) | 55 / 53 ms | ≤ 100 / 500 ms |
| PF-OP-08 `purchase_os_payable_due_idx` build (200,000 approved Purchases) | 369 ms, 7,960 kB | record |

Note: with the container capped at **1 vCPU** the unranged `q` cases measured ~1.1–1.2 s p95 (the `EXISTS` over `purchase_line` runs as a
parallel seq scan of 460,000 lines; 3 processes share one CPU). Same SQL path as revision 1 (unchanged by this revision); psql on the same
container ran it in 384 ms. Recorded for capacity planning; a trigram index on `stone_code_snapshot` remains a separate decision if real
volumes approach this seed.

PF-OP-06 (EXPLAIN ANALYZE, BUFFERS): range month → `Bitmap Index Scan on purchase_os_payable_due_idx` (6,000 rows), page `top-N heapsort`,
`purchase_pkey` / stone / payable probes `loops=50`; range 366 days → same index (73,400 rows); unranged → `purchase_os_payable_idx` only (no
`purchase_os_payable_due_idx`), plan shape as revision 1; ranged options → `Append` of `purchase_os_payable_idx` (open set) and
`purchase_os_payable_due_idx` (settled in range). PF-OP-07 spill check: no `temp read/written` in any plan with 16 MB; at the database default
the 366-day range spills `temp read=1780 written=890` (recorded by the test, the reason for SA-OP-15's setting).
