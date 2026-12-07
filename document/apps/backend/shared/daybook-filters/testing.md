# Testing: Daybook filters (SA revision 1)

Follows [automated testing](../../../../workflow/automated-testing.md). Backend adds or updates unit and integration tests for each changed helper, schema, service method and route. Existing list tests must stay green unchanged, which shows the change is additive.

## Unit

| ID | Target | Checks |
|---|---|---|
| UT-DBK-01 | master `common/daybook.ts` | cursor round-trip newest / oldest; direction mismatch → `cursor invalid`; legacy cursor without `o` accepted as newest; `daybookOrderBy`, `daybookKeyset` shapes; zero-fill of `countByStatus` |
| UT-DBK-02 | master schemas | `statuses` unique / ≤ 5 / enum; `status`+`statuses` → `conflict`; range `before_from` / `range_too_long` (366 ok, 367 refused); counts accepts no range; strict unknown keys refused; payable has no legacy `status` |
| UT-DBK-03 | inventory `platform/daybook.ts` | comma-list parsing (`A,B`, duplicates, empty, unknown); range; cursor 3-key and 2-key forms with `o`; SQL fragments use only closed-enum `Prisma.raw` |
| UT-DBK-04 | inventory module schemas | new params on sale / load-to-stock / merge-split / stock-adjustment / stock-transfer-location; party key per module; merge-split `mode` still accepted |

## Integration (real PostgreSQL, existing test harness per service)

| ID | Target | Checks |
|---|---|---|
| IT-DBK-01 | master engine (7 documents, table-driven) | `statuses`, `partyId`, `from`/`to`, `sort=oldest` paging over ≥ 3 documents with the same `doc_date` and `created_at`: no duplicates or gaps across pages; `total` matches the filters |
| IT-DBK-02 | quotation | as IT-DBK-01 with `customerId`; `CANCELLED` excluded from list (unless named) and from counts |
| IT-DBK-03 | payable | as IT-DBK-01 with `vendorId`, new `statuses` |
| IT-DBK-04 | master `daybookCounts` (9 routers) | equals a direct SQL count per status; zero-filled; excludes deleted; party narrows; `PERMISSION_DENIED` without VIEW **before any query** (statement counter = 0); `VALIDATION_ERROR` paths; no range ("All time") counts every non-deleted row; the sum of the selected statuses equals the filtered list length (SA-DBK-17) |
| IT-DBK-05 | inventory lists (6) | filters, sort both directions, ties, cursor mismatch, provisional excluded (sale, load-to-stock), Load to Stock `grandTotal`/`currency` values, Stock Adjustment `lineCount` unchanged after the LATERAL rewrite |
| IT-DBK-06 | inventory `daybook-counts` (6) | as IT-DBK-04; route precedes `/:id` (`GET /sale/daybook-counts` not 404); 403 before parse |
| IT-DBK-07 | statement budgets | list = 1 statement (+ the existing count where present); counts = 1 statement; no per-row reads |

## Performance checks (seed, recorded once in Evidence)

| ID | Check | Target |
|---|---|---|
| PF-DBK-01 | `EXPLAIN (ANALYZE, BUFFERS)` counts for 366 days on the largest seeded document table (master and inventory) | Index range scan on the list or party index; no Seq Scan on the header table; < 50 ms on the seed |
| PF-DBK-02 | `oldest` first page and a cursor page | `Index Scan Backward` on `<t>_list_idx`; `LIMIT 51` |
| PF-DBK-03 | party + period list | party index used |
| PF-DBK-04 | Stock Adjustment list before / after LATERAL | no full `stock_adjustment_line` aggregate in the plan |
| PF-DBK-05 | "All time" counts (no range) on a scaled seed (≥ 50,000 headers of one type) | ≤ 150 ms; otherwise record the measurement and propose a capped count (Q-DBK-02) |

## Evidence

Recorded once by backend (BE-DBK-007), 2026-12-07, branch `fix/04-12-26-ui`: commit `2a32907` (the owner's commit, which already holds most of
BE-DBK-001…006) plus the uncommitted working tree (merge-split / stock-adjustment / stock-transfer-location, the master `statuses` `too_big`
fix, all new tests). Disposable PostgreSQL 18.6 (`dbk-it-pg`, tmpfs, 127.0.0.1:55465, `fsync=off`, `shared_buffers=64MB`, 512 MiB): master
and inventory migrations applied with `prisma migrate deploy` to `f1_system` (integration) and `f1_perf` (measurements). Tests ran on the host
(node 24.18.1). The dev containers and the dev database were not touched. No migration, package or Compose change.

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p .` (master, inventory) | 0 errors / 0 errors |
| Lint | `npx eslint src "test/**/*.ts"` (master, inventory) | 0 problems / 0 problems |
| UT-DBK-01/02 + router (IT-DBK-04 boundary) | master `vitest run test/daybook` (no DB) | 2 files, 55 / 55 passed |
| UT-DBK-03/04 | inventory `vitest run test/platform/daybook.test.ts` | 13 / 13 passed |
| IT-DBK-01…04, 07 | master `PARTNER_TEST_DATABASE_URL=… vitest run test/daybook/daybook.db.integration.test.ts` | 37 / 37 passed |
| IT-DBK-05…07 | inventory `INVENTORY_TEST_DATABASE_URL=… PARTNER_TEST_DATABASE_URL=… vitest run test/platform/daybook.db.integration.test.ts` | 32 / 32 passed |
| Full master suite (with DB) | `PARTNER_TEST_DATABASE_URL=… vitest run` | 107 files passed, 3 skipped; 1,049 tests passed, 22 skipped (other opt-ins: auth DB, perf) |
| Full inventory suite (with DB) | `INVENTORY_TEST_DATABASE_URL=… PARTNER_TEST_DATABASE_URL=… vitest run` | 30 files passed, 4 skipped; 402 tests passed, 11 skipped (perf / other opt-ins) |

Fixtures: the integration suites insert bare headers (`test/daybook/header-fixtures.ts`, `test/support/daybook-fixtures.ts`) as the test
DB owner with `session_replication_role = replica` (FK triggers off, every CHECK still applies) so each document gets ties on
`(doc_date, created_at)`, every status, a deleted row, a second party, an out-of-period row and (sale, load to stock) a provisional row.

### N+1 review (every changed endpoint)

Traced: master `permitted(menu,"VIEW")` (context only) → `withFieldErrors` (pure) → `domainCall` → service → `TradeDocumentEngine` /
`QuotationService` / `PayableService` → Prisma; inventory `requireSession` (auth reader, excluded) → `requireGrant` (pure) → `parse` (pure)
→ `listDocuments` / `daybookCounts` → one `$queryRaw`. Response mapping is pure; no loop issues a query. Counted with Prisma query events
(master `PRISMA_QUERY_EVENTS=1`; inventory harness `measured`, BEGIN / COMMIT / `SELECT 1` excluded; no bind values recorded).

| Endpoint | 1 row | many rows | Result |
|---|---|---|---|
| master `<doc>.list` (9) | 2 (`limit=1`: page + existing `total`) | 2 (`limit=50`, `sort=oldest`) | constant |
| master `<doc>.daybookCounts` (9) | — | 1 (`groupBy`) | constant |
| inventory `GET /<path>` (sale, load-to-stock, merge-split, stock-adjustment, stock-transfer-location) | 1 | 1 | constant; Stock Adjustment line count = LATERAL per page row inside the same statement |
| inventory `GET /receivable` | 2 (page + existing `total`) | 2 | constant |
| inventory `GET /<path>/daybook-counts` (6) | — | 1 | constant |

### Performance (seed: 50,000 `partner.purchase` and 50,000 `inventory.sale` headers over 3 years (2077-01-01 + 1,095 days, ≈ 16,500 per year), 500 parties, all five statuses; `ANALYZE` after seeding; `EXPLAIN (ANALYZE, BUFFERS)` of the statements the code issues)

| ID | Result | Target |
|---|---|---|
| PF-DBK-01 counts, 366 days | master 36.0 ms, inventory 38.3 ms: **Seq Scan** + HashAggregate (16,470 of 50,000 rows in range) | < 50 ms met; "no Seq Scan" **not met**: at this seed density one year is a third of the table, so the planner correctly prefers a sequential scan over the list index. At the estimated real volume (a few thousand per type per year) the range is far smaller. No index added (SA-DBK-14); revisit only with real volumes. |
| PF-DBK-02 `oldest` page | master: `Index Scan Backward using purchase_list_idx`, `LIMIT 51`, 0.13 ms; inventory cursor page: `Index Only Scan Backward using sale_list_idx` with the row-comparison keyset in the Index Cond, 0.32 ms | met |
| PF-DBK-03 party + period | `Bitmap Index Scan on purchase_vendor_idx` / `sale_customer_idx` (+ quicksort 27 kB, 30 rows), 0.30 / 0.26 ms | met |
| PF-DBK-04 Stock Adjustment list | `Index Only Scan using stock_adjustment_list_idx` → nested loop → per-row `Aggregate` over `stock_adjustment_line_position_key` (`adjustment_id = h.id`); no whole-table aggregate of `stock_adjustment_line` | met |
| PF-DBK-05 All time counts, 50,000 headers | master 61.0 ms, inventory 54.8 ms (Seq Scan + HashAggregate) | ≤ 150 ms met; no capped count needed (Q-DBK-02) |
