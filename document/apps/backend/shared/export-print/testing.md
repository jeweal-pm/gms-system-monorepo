# Testing: export-print (SA revision 1, pending-review)

Follow [automated testing](../../../../workflow/automated-testing.md). Backend tests live in each service's
`test/` folder (Vitest). Frontend tests are defined by the ui-spec testing plan.

## Unit (UT)

| ID | Service | Check |
|---|---|---|
| UT-EPS-01 | master | `printContext` target enum = the 30 keys in api-contract §1; unknown target refused; output omits contact name / numbering / versions; `bankDetails` = "" when the flag is off |
| UT-EPS-02 | master + inventory | `printDetail` ids schema: 1..100 UUIDs, duplicates refused, inventory comma parsing, > 100 refused |
| UT-EPS-03 | master + inventory | normalizer: stone lines, merge-split sides, transfer from/to, settlement lines; decimals as strings; nulls for documents without prices |
| UT-EPS-04 | master + inventory | export input = page schema minus page/pageSize plus limit (1..5000); page-size union of the page read unchanged |
| UT-EPS-05 | master | `MasterAction` PRINT/EXCEL; any-of helper; Super Admin passes |

## Integration (IT, seeded DB)

| ID | Check |
|---|---|
| IT-EPS-01 | `printContext.get` with only `quotation:PRINT` returns company + quotation declaration; without PRINT → `PERMISSION_DENIED` and no DB statement (statement counter) |
| IT-EPS-02 | Logo GET: no `for` + no `company-profile:VIEW` → 403 (unchanged); `for=sale` with `sale:PRINT` → 200 bytes; `for=bogus` → 400; `for=sale` without `sale:PRINT` → 403 |
| IT-EPS-03 | For each of the 15 documents: `printDetail` returns documents in `ids` order, lines by position, matches the document `get` values (docNo, totals, line pcs/cts/amount); deleted id → `missingIds` |
| IT-EPS-04 | `printDetail` with VIEW only → 403; PRINT only → 403; both → 200; refused before any statement |
| IT-EPS-05 | `printDetail` over 2,000 lines (seed 11 × 200-line documents) → 422 `PRINT_TOO_LARGE`; exactly 2,000 → 200 |
| IT-EPS-06 | Statement count: `printDetail` = 2 (merge-split 3); export = report statements + 1 items statement (memo) |
| IT-EPS-07 | For each of the 10 report exports: rows equal the concatenation of paging the page read with the same filters and sort; `total` equal; `truncated` when total > limit |
| IT-EPS-08 | Export grants: VIEW+PRINT → 200; VIEW+EXCEL → 200; VIEW only → 403; PRINT+EXCEL without VIEW → 403 |
| IT-EPS-09 | Memo exports: items only for returned memos; > 5,000 items → 422 `EXPORT_TOO_LARGE` |
| IT-EPS-10 | Inventory route order: `/stock-card/cards/export` and `/<path>/print-detail` are not captured by `/:cardKey` / `/:id` |

## Performance / capacity (PF, built images)

| ID | Check | Pass |
|---|---|---|
| PF-EP-01 | `printDetail` 100 ids / 2,000 lines on seed: p95 latency | < 500 ms |
| PF-EP-02 | EXPLAIN (ANALYZE) on headers-by-id and lines-by-document for every line table: index scans only | no seq scan on header / line tables |
| PF-EP-03 | Two concurrent 5,000-row exports on the inventory image and on api-master: peak RSS | < 70 % of container limit (inventory 256 MiB, master 384 MiB); otherwise lower `EXPORT_ROWS_MAX` by SA revision |
| PF-EP-04 | Frontend: build output shows pdfmake / write-excel-file only in lazy chunks; first modal open on a mid-range laptop shows preview | no library in any route's initial JS; preview < 3 s on first open |

## Frontend checks owned by the ui-spec plan (listed for traceability)

- UT-EP-03: Thai fixture PDF — no missing-glyph boxes, tone marks placed (visual / golden check); fallback
  font decision per Q-EP-13 if it fails.
- XLSX: numbers typed with number formats, strings never formulas (`"=1+1"` stays text), file opens in
  Excel / LibreOffice with Thai text intact.
- Over-cap paths make no request.

## Security review

Route the final backend and frontend source revision through `sec-auditor` and `security-auditor` once
(AGENTS.md). Focus: grant checks before validation/query, `for` parameter cannot widen logo access,
bounded inputs, no row data in logs, pdfmake URL access policy denies all fetches.

## Evidence (backend, BE-EP-001…006 + BE-EP-007 checks)

Recorded by backend on 2026-12-08, branch `fix/04-12-26-ui` at `128bf5b` plus the uncommitted working tree (no commit). Disposable
PostgreSQL 18.6 (`ep-it-pg`, tmpfs, 127.0.0.1:55471, `fsync=off`, 768 MiB) with the master and inventory migrations applied by
`prisma migrate deploy` (no new migration). Tests ran on the host (node 24.18.1). Dev containers, dev database, Compose and packages
were not touched.

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p .` (master, inventory) | 0 errors / 0 errors |
| Lint | `npx eslint src "test/**/*.ts"` (master, inventory) | 0 problems / 0 problems |
| UT-EPS-01/02/03/04/05, router boundary of IT-EPS-01/04/08 | master `vitest run test/print/print-router.test.ts test/print/print-helpers.test.ts` | 29 / 29 passed |
| IT-EPS-02 (logo `for`) | master `vitest run test/company-profile/company-logo.http.integration.test.ts` | passed (new case IT-EPS-02 + existing 3) |
| IT-EPS-01/03/05/06/07/09 (master DB) | master `PARTNER_TEST_DATABASE_URL=… vitest run test/print/print.db.integration.test.ts` | 13 / 13 passed |
| UT-EPS-02/03/04 (inventory) | inventory `vitest run test/print/print-detail.test.ts` | 11 / 11 passed |
| IT-EPS-03…08, 10 (inventory DB, real Hono app + real master) | inventory `INVENTORY_TEST_DATABASE_URL=… PARTNER_TEST_DATABASE_URL=… vitest run test/print/print.db.integration.test.ts` | 13 / 13 passed |
| Full master suite (with DB) | `PARTNER_TEST_DATABASE_URL=… vitest run` | 110 files passed, 3 skipped; 1,092 tests passed, 22 skipped |
| Full inventory suite (with DB) | `INVENTORY_TEST_DATABASE_URL=… PARTNER_TEST_DATABASE_URL=… vitest run` | 32 files passed, 4 skipped; 426 tests passed, 11 skipped |

Note: one subset re-run (`test/print test/company-profile test/master`) showed a single failure of the existing
`company-profile.logo.db.integration.test.ts` (IT-CP-DB, singleton company profile row); it passed alone and on the next identical run,
and the full suite passed. Not changed by this feature; recorded as an observed flake.

### N+1 review (every new endpoint)

Traced: master `permittedAll` / `printTargetGrant` (context only) → `withFieldErrors` (pure) → `domainCall` → service →
`loadMasterPrintDetail` / existing report query; inventory `requireSession` (auth reader, excluded) → `requireGrant` ×2 (pure) → `parse`
(pure) → module `printDetail` / existing report read in `runReport`. Response mapping and `assemblePrintDetail` are pure (Map grouping);
no loop issues a query. Counted with Prisma query events (master `PRISMA_QUERY_EVENTS=1`; inventory harness `measured`; BEGIN / COMMIT /
SET / `set_config` excluded; no bind values recorded).

| Endpoint | 1 document / row | many | Result |
|---|---|---|---|
| master `<doc>.printDetail` (9) | 2 (1 when no id is found) | 2 (2 documents / 3 lines; 10 documents / 2,000 lines) | constant |
| inventory `GET /<path>/print-detail` (5) | 2 (1 when none found) | 2 | constant |
| inventory `GET /merge-split/print-detail` | 3 | 3 (sources + results statements) | constant |
| master `printContext.get` | transaction target ≤ 2 (profile + setup, parallel); report / setup target 1 | — | constant |
| master `osPayable.rowsExport` | 1 report statement | 1 (23 rows) | constant |
| master `memoOutstanding.vendorExport` / `customerExport`, `purchaseOutstanding.export` | report transaction (list) + 1 items statement | ≤ 3 (12 memos) | constant; items `LIMIT 5001` |
| inventory exports (6) | the page read's statements (1–2) | ≤ 2 (13 cards / rows) | constant (same SQL as the page read) |

### Performance / capacity

| ID | Result |
|---|---|
| PF-EP-01 | host, disposable DB: master `quotation.printDetail` 10 docs / 2,000 lines 53 ms; inventory `GET /sale/print-detail` 10 docs / 2,000 lines 61 ms (single run, not p95; < 500 ms target). |
| PF-EP-02 | **Partial.** `EXPLAIN` with `enable_seqscan=off` on the small test seed shows index paths for headers by id (pkey / list indexes) and lines by `(<doc>_id, position)` keys on all checked tables. `EXPLAIN (ANALYZE)` on a scaled seed is **not done** (needs a realistic data volume). |
| PF-EP-03 | **Not run.** RSS of two concurrent 5,000-row exports needs built images on the 4 GB / 2 vCPU profile; open for the parent / infra measurement window. |

### Deviations recorded by backend

- Master any-of helper is `requireMenuActions(ctx, menu, all, any)` (the name `requireAnyMasterGrant` already exists for "one action on any of several menus").
- Logo `for` invalid → `400 VALIDATION_FAILED` envelope `{ error: { code, message } }` (contract wording); master tRPC validation stays `BAD_REQUEST` / `VALIDATION_ERROR`.
- `purchaseOutstanding.export` also returns `items` (api-contract §4 table "list rows + items"); > 5,000 items → `EXPORT_TOO_LARGE` as for memo exports.
- Load to Stock print-detail: amounts are company-currency cost (`unit_cost_base`, `cost_amount_base`, header `total_cost_base`), `currency: null` (= company currency from `printContext`).
- Stock Adjustment print-detail lines carry the stock's attributes with the **physical** (counted) pcs / weight; totals = sum of the returned lines.
- Merge/Split: per document all SOURCE lines (taken = available quantity) then RESULT lines, each by its own position.
- Transfer lines: `location: null`, `fromLocation` / `toLocation` set. `priceUnit` is the stored code (`PER_CT` / `PER_PCS`).
- `printContext.get` for a transaction whose Document Setup row was never saved returns the fixed label with `declaration: ""` (instead of `document: null`).
- IT-EPS-03 checks values against the stored rows, not against each document's `get` (fixtures are direct inserts).
