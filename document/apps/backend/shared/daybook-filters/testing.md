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

_Empty until backend implementation (BE-DBK-007)._
