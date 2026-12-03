# Testing: inventory / os-receivable

- SA revision 1 (approved 2026-12-03). Follows `document/workflow/automated-testing.md`. Tests under `backend-api-inventory/test/os-receivable/` (unit + DB integration on a disposable PostgreSQL, as the receivable suite).

## Unit (UT-OR-B)

| ID | Check |
|---|---|
| UT-OR-B01 | Query schema: defaults (`status=notSettled`, `sort=dueDate`, `dir=asc`, page 1, size 25); `dir` default `desc` for `docDate`; unknown key → 422; `from > to` → `to/before_from`; span 367 days → `to/range_too_long`; `q` trimmed, > 100 → 422; `pageSize` 20 / `page` 201 → 422; `customerIds` 51 or a bad uuid → 422; `saleIds` empty / 26 / bad → 422; duplicate ids de-duplicated |
| UT-OR-B02 | Row mapping: money 2 dp, `rate` 6 dp or null, `received = amount − balance`, signed `overdueDays`, status, `syncPending`, empty page → `items: []` with summary |
| UT-OR-B03 | Routes: 403 `PERMISSION_DENIED` before any DB / master call without the grant (and with only `sale:VIEW` / `receivable:VIEW`); `Cache-Control: no-store` |
| UT-OR-B04 | Guard / failures: a third concurrent report among the four waits; full 250 ms → `OS_RECEIVABLE_BUSY` + `Retry-After: 2`; 57014 → `OS_RECEIVABLE_TIMEOUT` (no raw text); master error with no copy → `MASTER_UNAVAILABLE` and no transaction opened |

## Integration (IT-OR-B, real PostgreSQL)

| ID | Check |
|---|---|
| IT-OR-B01 | Row set: APPROVED unpaid / partial / pending-only listed; fully received (balance 0) absent; DRAFT, PENDING, REVISION, REJECTED, deleted, provisional Sales absent; SYNCING listed with `syncPending` |
| IT-OR-B02 | Amounts: THB Sale and USD Sale (rate 35): `amount`, `received`, `pending`, `balance` per formulas; a pending receivable does not reduce `balance`; after its approval `received` grows and balance falls; after rejection `pending` returns to 0; full approval removes the row |
| IT-OR-B03 | No rate: foreign Sale with NULL rate → company fields null, excluded from totals, counted in `excludedNoRate`; NULLS LAST on `amount` both directions |
| IT-OR-B04 | Status: due = Bangkok today → OPEN `overdueDays 0`; yesterday → OVERDUE 1; due in 7 days in `dueIn7Days`, in 8 not; counts ignore the status filter, totals and `total` honour it (fixed `asOf` via seeded dates relative to `now()`) |
| IT-OR-B05 | Filters: `q` on doc no / ref / customer code / name / a line stone code, `%` and `_` escaped; `customerIds` (2 ids); doc-date range inclusive |
| IT-OR-B06 | Sorts / paging: every sort key both directions, stable tie-break; `summary` and `total` identical on page 1 and page N and equal to the sums over all pages; page past the end → `items: []` with real summary |
| IT-OR-B07 | Row extras: `lineCount`; `firstStoneCode` = lowest-position non-empty code, `extraStoneCodes` = distinct others; `receivableCount` counts APPROVED / PENDING / REVISION, not DRAFT / REJECTED / deleted |
| IT-OR-B08 | Receivables: per Sale in request order, statuses filtered as IT-OR-B07, doc-date order, company amount as typed, `remark`; > 100 → 100 + `truncated`; unknown / DRAFT / deleted / provisional Sale ids omitted; balance-0 Sale still answered |
| IT-OR-B09 | Options: customers with listed Sales only, latest snapshot name, ≤ 1,000, name order |
| IT-OR-B10 | Statement budget (N+1, `createDb({ onQuery })`): rows = 2 statements (`set_config` + 1) for any page size / filter; receivables = 2 for 25 ids; options = 2; no per-row query from the service |
| IT-OR-B11 | Read only: the report transaction rejects writes; a Receivable approve running concurrently is not blocked |

## Performance / plan (PF-OR, recorded once in the evidence section)

| ID | Check |
|---|---|
| PF-OR-01 | Seed 200,000 Sales (20,000 open, 500 customers, ≤ 10 lines each) + 100,000 receivable lines: rows unfiltered / one customer / `q` (doc no and stone code) / overdue / `balance` sort ≤ 500 ms p95 locally (target; record actual) |
| PF-OR-02 | `EXPLAIN (ANALYZE, BUFFERS)` of the rows statement: base scan on `sale_os_receivable_idx` (or `sale_customer_idx` with `customerIds`), rows examined ≈ open set, CTE scanned once, laterals executed ≤ page size times; no aggregation over settled history |
| PF-OR-03 | No temp spill (`temp read/written = 0`) at the default `work_mem`; if spilled, apply SA-OR-15's local `work_mem` 16 MB and re-measure |
| PF-OR-04 | Migration index build time on the seed (deploy note) |
| PF-OR-05 | `receivables` for 25 Sales with up to 100 receivables each ≤ 100 ms; uses `receivable_line_sale_idx` |

## Evidence

Recorded once by backend (BE-OR-005), 2026-12-03, branch `feat/03-12-26-os-receivable` (uncommitted working tree). Disposable PostgreSQL 18.6
(`f1-osr-pg`, tmpfs, port 5433, `fsync=off`, `shared_buffers=64MB`), master + inventory migrations applied; tests ran in a throwaway
`f1-system-dev:local` container (3 GB limit, own node_modules copies, own generated Prisma clients); dev containers / dev DB untouched.

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit` (backend-api-inventory) | 0 errors |
| Lint | `npx eslint src "test/**/*.ts"` | 0 problems |
| UT-OR-B01…B04 | `vitest run test/os-receivable/domain.test.ts` | 16 / 16 passed |
| IT-OR-B01…B11 + authorization, timeout, migration / rollback | `INVENTORY_TEST_DATABASE_URL=… vitest run test/os-receivable/os-receivable.db.integration.test.ts` | 15 / 15 passed |
| Full inventory suite (with DB) | `INVENTORY_TEST_DATABASE_URL=… vitest run` | 28 files passed, 4 skipped (perf opt-in); 357 tests passed, 11 skipped |
| PF-OR-01…05 | `INVENTORY_PERF_DATABASE_URL=…/f1_perf vitest run test/os-receivable/perf.db.integration.test.ts` | 3 / 3 passed |

### N+1 review (every route)

Traced middleware (session / authorization rows are platform, outside the endpoint budget) → route (`requireGrant`, Zod, `MasterApi.companyCurrency` 60 s copy) →
`runReport` (`set_config` round trip) → `read.ts` (one `$queryRaw`) → pure mappers (`mapOsReceivablePage`, `mapOsReceivableHistory`; no DB access). No loop issues a query;
page-row extras (stone codes, receivable count) are LATERALs inside the same statement, executed once per page row by PostgreSQL (`loops=50` in the plan), never by the service.

| Route | Data statements (excl. `set_config`) | Evidence |
|---|---|---|
| `GET /os-receivable/rows` | 1 for pageSize 10 and 50, every sort, `q` + status, date range (IT-OR-B10 via `createDb({ onQuery })`); master calls 0 with a warm copy | constant with 1 or 50 parent rows |
| `GET /os-receivable/receivables` | 1 for 25 ids (2 real Sales + 23 unknown) | per-Sale lines via LATERAL on `receivable_line_sale_idx` (`loops=25`) |
| `GET /os-receivable/options` | 1 | `DISTINCT ON` over the open predicate |

### Performance (seed: 200,000 approved Sales, 20,000 open, 500 customers; 460,000 lines (3 per open / 2 per settled Sale — deviation from "≤ 10 each" to keep the tmpfs DB small); 102,500 receivable lines, 25 open Sales with 100 receivables each; p95 of 20 calls after 2 warm-ups, inside `runReport` with JIT off)

| Case | p95 | Target |
|---|---|---|
| rows unfiltered (dueDate, 50) | 120 ms | ≤ 500 ms |
| rows one customer | 16 ms | ≤ 500 ms |
| rows `q` doc no | 188 ms | ≤ 500 ms |
| rows `q` stone code | 198 ms | ≤ 500 ms |
| rows overdue | 127 ms | ≤ 500 ms |
| rows balance desc | 117 ms | ≤ 500 ms |
| rows page 200 | 138 ms | ≤ 500 ms |
| receivables 25 × 100 (13 truncated) | 36 ms | ≤ 100 ms (PF-OR-05) |
| options | 50 ms | — |
| PF-OR-04 index build | 110 ms, 808 kB | deploy note: plain `CREATE INDEX` is fine at this size |

PF-OR-02 EXPLAIN (ANALYZE, BUFFERS) excerpts:

- unfiltered: `Bitmap Index Scan on sale_os_receivable_idx (actual rows=20000 loops=1)` → `Bitmap Heap Scan on sale` (20,000 rows = open set only, no settled history); CTE `f` scanned once; page `Sort Method: top-N heapsort Memory: 50kB`; stone-code / receivable laterals `loops=50`.
- one customer: `BitmapAnd` of `sale_customer_idx` (400 rows) and `sale_os_receivable_idx`.
- `q` stone code: base scan on `sale_os_receivable_idx`, stone-code `EXISTS` planned as a hashed subplan with a `Parallel Seq Scan on sale_line` (134 ms of the 188 ms) — within target; noted for the production-size check (a trigram index on `sale_line.stone_code` would be a separate SA decision).
- receivables: `Function Scan on unnest` → `Index Scan using sale_pkey (loops=25)` → `Index Scan using receivable_line_sale_idx (loops=25)` → `receivable_pkey`; execution 14 ms.

PF-OR-03: no `temp read/written` in any plan at the default `work_mem` (asserted); the 16 MB option of SA-OR-15 is not needed and was not added.

### Notes

- `prisma migrate diff` (DB → schema.prisma) shows no difference for `sale_os_receivable_idx`. The diff is **not** empty overall because of pre-existing drift from earlier features (e.g. `sale_receivable_open_idx` exists only in SQL, `sale_line_ref_photo`, column defaults); not changed here.
- IT-OR-B02 transitions apply receivable status + Sale counter changes directly with SQL (as the Receivable module does), not through the Receivable HTTP flow.
- Security reviews (`sec-auditor`, `security-auditor`) are run by the parent on the final source revision.
