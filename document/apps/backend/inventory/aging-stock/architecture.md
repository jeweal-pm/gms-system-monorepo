# Architecture: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- ADR: [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md); decisions: [decisions](decisions.md); TODO: [task/todo/aging-stock.md](../../../../task/todo/aging-stock.md)
- Service: `backend-api-inventory` (Hono, Compose/DNS `backend-api-inventory`, port 3301, schema `inventory`). Nginx routes `/api/inventory/` directly; no gateway.

## Components

| Component | Path | Change | Responsibility |
|---|---|---|---|
| Report module | `src/modules/reports/aging-stock/{routes,schemas}.ts` | new | `GET /aging-stock/options`, `GET /aging-stock/rows`; `requireGrant(principal, "aging-stock", "VIEW")` before any query; strict Zod query; `runReport` with `AGING_STOCK_CODES` |
| Report guard | `src/modules/reports/guard.ts` | add `AGING_STOCK_CODES = { busy: "AGING_STOCK_BUSY", timeout: "AGING_STOCK_TIMEOUT" }` | unchanged limits; the one instance created in `app.ts` |
| Aging SQL | `src/modules/stock/aging.ts` | new | `readAgingRows(client, params)`: one statement; reuses `stockMatch`, `locationFilter`, `likePattern`, `ITEM_EXPR`, `DIRECTION` from `card.ts` and the Last sale fragment from `value.ts` |
| Last sale fragment | `src/modules/stock/value.ts` | refactor: `LAST_SALE_JOIN` becomes `lastSaleProbe({ itemKey, isPcs, when })` (SQL expressions); Stock Value calls it with its current arguments | no Stock Value behaviour change (its suite passes unchanged) |
| Stock writers | `src/modules/stock/stock.ts` (Load insert + edit), `transfer.ts` (insert), `convert.ts` (insert) | set `aging_start_date` / `aging_start_kind` per ADR-0061 D3 | the only writers of `inventory.stock` |
| Composition root | `src/app.ts` (parent-serialized) | `registerAgingStockRoutes(api, { db, ...deps.agingStock, guard: reportGuard })` | the shared guard |
| Schema | `prisma/schema.prisma`, migration `20261201100000_aging_stock`, rollback `prisma/rollback/20261201100000_aging_stock.down.sql` (parent-serialized) | two columns, two CHECKs, one partial index, backfill | [database-diagram](database-diagram.md) |
| Auth (other service) | `backend-api-auth/src/permission/catalog.ts`, `src/trpc/auth-trpc.router.ts` (menu list only), migration `20261201100000_aging_stock_grants`, `test/permission/catalog.test.ts` (parent-serialized) | leaf `aging-stock` replaces group `closing-stock` | [authorization](authorization.md). **Not** `auth-trpc.csrf.ts` or its test. |

## Read path (`readAgingRows`)

One statement (after the `set_config` of `runReport`), shape:

```sql
WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date AS as_of),
f AS (                                   -- filtered rows, uses stock_aging_idx for the predicate
  SELECT s.*, s.on_hand_pcs + s.reserved_pcs AS bal_pcs, s.on_hand_weight_ct + s.reserved_weight_ct AS bal_w,
         (s.price_unit = 'PER_PCS') AS is_pcs
  FROM inventory.stock s
  WHERE s.status = 'ACTIVE' AND (s.on_hand_pcs + s.reserved_pcs > 0 OR s.on_hand_weight_ct + s.reserved_weight_ct > 0)
    [AND upper(btrim(s.location)) = upper(btrim($location))]
    [AND s.ref_doc_date >= $from] [AND s.ref_doc_date <= $to]
    [AND (stockMatch($pattern) OR s.ref_doc_no ILIKE $pattern)]
),
t AS (SELECT count(*)::int AS total FROM f)
-- sort <> amount: cut the page first, then value only the page rows
SELECT t.total, d.as_of, p.* FROM t CROSS JOIN d LEFT JOIN LATERAL (
  SELECT f.*, (d.as_of - f.aging_start_date) ..., price/amount via lastSaleProbe(f.item_key, f.is_pcs, f.sale_price = 0)
  FROM (SELECT * FROM f ORDER BY <enumerated> , stock_id LIMIT $pageSize OFFSET $offset) f
  LEFT JOIN LATERAL <probe> ls ON true
  ORDER BY <same>
) p ON true;
-- sort = amount: probe once per DISTINCT (item_key, is_pcs) of unpriced rows in f, join back, compute amount for all f,
-- then ORDER BY amount NULLS LAST, stock_id LIMIT/OFFSET.
```

- `agingDays = greatest(0, as_of - aging_start_date)`; `asOf` returned once.
- `amount = CASE WHEN price IS NOT NULL THEN round(price * CASE WHEN is_pcs THEN bal_pcs::numeric ELSE bal_w END, 2) END`; `price` returned `round(price, 4)`.
- `priceSource` = `PRICE_LIST` when `sale_price > 0`, `LAST_SALE` when the probe returned a usable price, else `NONE`.
- No user text in SQL: sort and dir map to fixed fragments; `q` (escaped), `location`, dates, page, page size are bound parameters.

## Write path (aging start)

| Writer | Where in the existing statement | Extra statements |
|---|---|---|
| Load apply (`stock.ts` `stockData`) | `aging_start_date = ref_doc_date`, `aging_start_kind = 'LOAD'` in the `createMany` data | 0 |
| Load edit (`stock.ts` UPDATE line ~112) | `"aging_start_date" = ${refDocDate}::date, "aging_start_kind" = 'LOAD'` in the same UPDATE (rows are untouched Load rows) | 0 |
| Transfer apply (`transfer.ts` INSERT … SELECT) | `greatest(s.ref_doc_date, ${docDate}::date)`, `CASE WHEN ${docDate}::date > s.ref_doc_date THEN 'TRANSFER' ELSE 'LOAD' END`; `docDate` added to the apply context from the locked transfer header | 0 |
| Merge/Split apply (`convert.ts` INSERT … SELECT) | per result `v`: a LATERAL over the document's sources (Split: the result's source; Merge: all) `WHERE upper(btrim(src.location)) = upper(btrim(v.location)) ORDER BY src.aging_start_date, src.stock_id LIMIT 1`; `COALESCE(inherit.aging_start_date, greatest(s.ref_doc_date, ${docDate}::date))` and the matching kind (`MERGE_SPLIT`, or `LOAD` if the restart date equals `ref_doc_date`) | 0 (sources are already locked `FOR UPDATE`) |

Sources keep their own row (consumed / reduced), so their start is read in the same transaction under the lock; chains resolve because every source already has its stored start.

## Concurrency, timeouts, failure

- Shared `ReportGuard`: ≤ 2 report queries in flight per process across Stock Card, Stock Value and Aging Stock; a third waits ≤ 250 ms, then `503 AGING_STOCK_BUSY` (`Retry-After: 2`).
- `statement_timeout` 5 s inside a READ ONLY transaction (`runReport`), 57014 → `503 AGING_STOCK_TIMEOUT`. Transaction timeout 8 s, `maxWait` 2 s.
- The report writes nothing: no saga, no retry inside the service; GET is safe to retry by the client.
- Write-side: the column values are computed inside the existing apply transactions under `WRITE_TX`; no new failure mode except NOT NULL / CHECK violations, which indicate a programming error (500, caught by tests).

## Capacity (4 GB RAM / 2 vCPU host)

| Item | Value |
|---|---|
| Container | unchanged: inventory 0.20 vCPU / 256 MiB / heap 160 MiB; pool 5 + authz 1; Compose total unchanged |
| Statements | list 1, options 1 (plus `set_config`) |
| Rows returned | ≤ 50 per page (≈ 30 KiB JSON) |
| Work per list | scan of ACTIVE-with-balance stocks via `stock_aging_idx` (≤ 50,000 assumed), count, top-N sort; ≤ 50 index probes into `sale_line_item_key_idx` (non-amount sorts) or one per distinct unpriced stone (amount sort) |
| Storage | + ≈ 1 MiB columns and ≈ 2 MiB index at 50,000 rows |
| Cache / worker / Redis | none |
| Targets | PF-AG-01…04 ([testing](testing.md)); measured before claiming fit |
