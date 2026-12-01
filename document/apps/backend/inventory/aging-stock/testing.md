# Backend verification: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- References: [api-contract](api-contract.md), [database-diagram](database-diagram.md), [authorization](authorization.md), [error-handling](error-handling.md), [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) (Proposed)

Rules: [automated-testing](../../../../workflow/automated-testing.md). DB integration tests use the existing harness (`backend-api-inventory/test/support/harness.ts`, `INVENTORY_TEST_DATABASE_URL`, disposable database, ≤ 2 workers) and Stock Card fixtures (`test/stock-card/support.ts`, updated to set the new columns). Files: `backend-api-inventory/test/aging-stock/*.test.ts` (`*.db.integration.test.ts` for DB). Planned checks are **not run** until observed.

## Inventory (`backend-api-inventory`)

| ID | Target / behaviour | Check | Type |
|---|---|---|---|
| UT-AG-S1 | Zod `agingRowsQuerySchema` | defaults (`aging` / `desc`, page 1, 25), each sort key, `dir`, `pageSize` 10/25/50 only, `page` ≤ 200, dates, `from ≤ to`, `q` ≤ 100, `location` ≤ 40, unknown key rejected | unit |
| UT-AG-S2 | SQL builders (`aging.ts`) | sort map is enumerated; `aging desc` = `aging_start_date ASC, stock_id ASC`; `amount` `NULLS LAST` both ways; `LIKE` escape; page-first plan for non-amount sorts | unit |
| UT-AG-A1 | route guard | both routes require `aging-stock:VIEW`; super admin passes; `stock-card:VIEW` / `stock-value:VIEW` do not | unit |
| UT-AG-G1 | shared guard | Aging Stock uses the composition-root instance; with 2 in flight (any reports) the third gets `AGING_STOCK_BUSY`; `AGING_STOCK_TIMEOUT` on 57014 | unit |
| IT-AG-M1 | migration + backfill | columns NOT NULL, CHECKs, `stock_aging_idx` exists; backfill on a seeded pre-migration database: Load rows = `ref_doc_date`/LOAD; transfer rows = `greatest(ref, doc_date)`/TRANSFER (backdated → LOAD); Split same/other location; Merge mixed locations; a chain transfer → split → merge; rollback script restores the old shape | integration (DB) |
| IT-AG-W1 | Load writer | Load apply sets LOAD start; Load edit of an untouched row updates start with `ref_doc_date`; a location-only correction keeps LOAD | integration |
| IT-AG-W2 | Transfer writer | partial and whole transfer: new row start = transfer doc date / TRANSFER, source unchanged; backdated transfer → LOAD; edit after effect → re-applied row gets the edited date; delete → new row REVERSED, not listed | integration |
| IT-AG-W3 | Merge/Split writer | Split same location inherits (kind kept); Split to another location restarts / MERGE_SPLIT; Merge inherits earliest same-location start; Merge to a new location restarts; re-conversion of a result chains correctly; reversal leaves sources' starts | integration |
| IT-AG-W4 | Stock Adjustment | add and remove quantity: start and kind unchanged | integration |
| IT-AG-S3 | oracle | stored start equals a recursive derived query on 200 seeded chains (transfers, splits, merges, reversals) | integration (seeded) |
| IT-AG-R1 | rows | ACTIVE with balance only (memo-out-only stock, REVERSED, zero balance excluded); balance = on hand + reserved; `loadDate`/`loadNo`/`account`/`location`/`lot`/flat attrs; `agingDays = asOf − start` (Bangkok date, verified around midnight UTC+7 by a fixed `now()` in a test transaction); future start → 0 | integration |
| IT-AG-R2 | price / amount | Price list per CT and per PCS; `sale_price = 0` + approved Sale of the same stone → LAST_SALE with `priceRef`, converted by Selling Rate and units; draft / deleted / provisional Sales ignored; none → nulls; `amount` rounding half away from zero; Stock Value results unchanged after the probe refactor | integration |
| IT-AG-R3 | filters / sort / paging | `q` on Stock ID, stone code, stone, lot, vendor, Load no.; location case/space-insensitive; Load date range inclusive; every sort both directions with `stock_id` tie-break; `amount` nulls last; `total` exact; page beyond end → `[]` | integration |
| IT-AG-A1 | HTTP authorization | 401 without cookie, 403 without grant, 503 when authorization unavailable, `no-store` header | integration (HTTP) |
| IT-AG-B1 | statement budget | list = 1 statement and options = 1 (Prisma query log), independent of 10 vs 1,000 rows and of the number of unpriced rows | integration |
| IT-AG-X1 | regression | Stock Card and Stock Value suites pass unchanged (fixtures updated only for the new NOT NULL columns); load-to-stock, transfer, merge-split, stock-adjustment suites pass | integration |

## Auth (`backend-api-auth`)

| ID | Target / behaviour | Check | Type |
|---|---|---|---|
| UT-CAT-01 (updated) | catalog | 42 leaves, 341 applicable cells; `aging-stock` has exactly VIEW / PRINT / EXCEL; `closing-stock*` keys absent | unit |
| IT-AG-AUTH-01 | grant migration (`aging-stock-grants.db.integration.test.ts`, opt-in like `stock-card-grants`) | user with primary VIEW + consignment PRINT → `aging-stock` VIEW + PRINT; ADD/EDIT on old leaves not copied; rerun is a no-op; users without old grants gain nothing | integration (DB) |
| UT-AG-MENU | tRPC menu list | Report items contain `aging-stock` "Aging Stock" and no `closing-stock-*` | unit |

## Performance (PF, recorded with numbers before claiming fit)

| ID | Scenario | Target (p95, local DB, seeded) |
|---|---|---|
| PF-AG-01 | list, default sort, no filter, 50,000 ACTIVE stocks | ≤ 300 ms |
| PF-AG-02 | list with `q` (3-char substring) | ≤ 400 ms |
| PF-AG-03 | `amount` sort, 5,000 distinct unpriced stones, 200,000 sale lines | ≤ 700 ms |
| PF-AG-04 | migration backfill, 50,000 stocks, 2,000 Merge/Split documents, 5,000 transfer lines | ≤ 30 s |

If PF-AG-03 misses, the fallback is to drop `amount` from the server sort keys (UI hides that sort) — an owner-visible change that would need a new revision; no cache is added.

## Results

Backend verification record, 2026-12-01, branch `fix/30-11-26-ui` (uncommitted working tree). Disposable `postgres:18.6-alpine`
container (tmpfs, `127.0.0.1:55461`, removed afterwards; never the shared dev database). Build order: auth migrations (`?schema=auth`,
incl. `20261201100000_aging_stock_grants`), master migrations (`?schema=partner`), `provision-inventory-authz-reader.sql`,
`provision-inventory-roles.sql`, inventory migrations as `gms_inventory_migrator` (incl. `20261201100000_aging_stock`): all applied cleanly.
Inventory ITs ran as `gms_inventory_app` against the REAL master internal API.

| Check | Result |
|---|---|
| `backend-api-inventory`: `tsc --noEmit`, `eslint src "test/**/*.ts"` | clean |
| `test/aging-stock/domain.test.ts` (UT-AG-S1, S2, G1, Merge/Split inheritance) | 13 / 13 passed |
| `test/aging-stock/aging-stock.db.integration.test.ts` (IT-AG-W1, W2, W3, M1, R1, R2, R3, A1, B1) | 9 / 9 passed |
| inventory full suite (regression IT-AG-X1, fixtures updated for the NOT NULL columns) | 24 files passed, 3 skipped (opt-in perf / master metadata); 298 passed, 8 skipped |
| `backend-api-auth`: `tsc --noEmit` | clean; eslint clean on the touched files (3 pre-existing errors in untouched files: `license-current.test.ts`, `auth-trpc.router.test.ts:68`, `photo-retention.integration.test.ts`) |
| auth UT-CAT-01 (42 / 341), UT-AG-CAT, UT-AG-MENU | passed |
| auth IT-AG-AUTH-01 `aging-stock-grants.db.integration.test.ts` (2 cases, run twice) | passed |
| auth full suite with `AUTH_TEST_DATABASE_URL` | 27 files passed, 2 skipped; 129 passed, 9 skipped |

Not covered by a dedicated case: IT-AG-W4 (Stock Adjustment never changes the start: `adjust.ts` is unchanged and writes neither column),
IT-AG-S3 (200-chain oracle; IT-AG-M1 instead compares rollback + backfill with every writer value on the seeded transfer / split / merge chain).

### N+1 review

Counted with the harness statement counter (`measured`; BEGIN / COMMIT / the `set_config` line excluded; authorization is in-memory):

| Endpoint | Statements | Grows with rows? | Strategy |
|---|---|---|---|
| `GET /aging-stock/rows` (default, 10 or 50 rows) | 1 | no | count + page in one statement; Last sale LATERAL only for the page's unpriced rows |
| `GET /aging-stock/rows?sort=amount` | 1 | no | valuation of the filtered set in the same statement; one latest Sale line per distinct unpriced stone (set-based `DISTINCT ON`) |
| `GET /aging-stock/rows?sort=stoneCode&dir=desc` | 1 | no | as default |
| `GET /aging-stock/options` | 1 | no | Stock Card's `readOptions` |
| Writers (Load / transfer / Merge/Split apply) | unchanged counts | no | the aging columns are set inside the existing INSERT / UPDATE statements (transfer and Merge/Split read the document date by a join in the same INSERT) |

### Performance (PF-AG-01…04)

**Deferred by owner 2026-12-01** ("get the backend working first; stop performance tuning"). The opt-in harness
`test/aging-stock/perf.db.integration.test.ts` (`INVENTORY_PERF_DATABASE_URL`, database `f1_perf`) exists. Numbers seen on the
developer machine before the stop (50,000 stocks, 200,000 sale lines, 5,000 distinct unpriced stones; not the 4 GB / 2 vCPU host, no
fit claimed): PF-01 p95 37 ms, PF-02 p95 176 ms, PF-03 p95 604 ms, PF-04 backfill 7.8 s. During that work Aging Stock report
transactions were set to run with JIT off (`runReport` option `noJit`; JIT compilation alone cost ~2.3 s on the amount sort).
