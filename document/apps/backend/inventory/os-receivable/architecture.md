# Architecture: inventory / os-receivable

- Source UI revision / SA revision: UI 1 / **1** (approved 2026-12-03)
- ADR: [ADR-0063](../../../../adr/0063-os-receivable-report.md); decisions: [decisions](decisions.md); TODO: [task/todo/os-receivable.md](../../../../task/todo/os-receivable.md)
- Service: `backend-api-inventory` (Hono, Compose/DNS `backend-api-inventory`, port 3301, schema `inventory`). Nginx routes `/api/inventory/` directly; no gateway.

## Components

| Component | Path | Change | Responsibility |
|---|---|---|---|
| Report module | `src/modules/reports/os-receivable/routes.ts`, `schemas.ts` | new | `GET /os-receivable/options`, `/rows`, `/receivables`; `requireGrant(principal, "outstanding-receivable", "VIEW")` before any call; strict Zod query (reuses `date`, `page`, `pageSize`, `range`, `text` from `reports/stock-card/schemas.ts`); company currency read before `runReport` |
| Report SQL | `src/modules/reports/os-receivable/read.ts` | new | `readRows(tx, params, companyCurrency)`, `readReceivables(tx, saleIds)`, `readOptions(tx)` — one statement each |
| Report guard | `src/modules/reports/guard.ts` | add `OS_RECEIVABLE_CODES` | limits unchanged; same instance |
| Principal | `src/platform/auth/principal.ts` | `Menu` + `"outstanding-receivable"` | |
| Composition root | `src/app.ts` (parent-serialized) | `registerOsReceivableRoutes(api, { db, master, ...deps.osReceivable, guard: reportGuard })` | shared guard |
| Schema | `prisma/schema.prisma` (`@@index … where: raw(…)`, preview `partialIndexes`), migration `20261203090000_os_receivable`, rollback (parent-serialized) | one partial index | [database-diagram](database-diagram.md) |

Sale, Receivable, master, auth, Nginx and Docker files are not touched.

## Read path (`readRows`)

One statement after `runReport`'s `set_config` (all values bound; sort column / direction from a fixed map):

```sql
WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date AS as_of),
f AS MATERIALIZED (                     -- open set with q / customerIds / from / to; pruned by sale_os_receivable_idx (or sale_customer_idx)
  SELECT s.id, s.doc_no, s.doc_date, s.due_date, s.ref, s.customer_id, s.customer_code_snapshot, s.customer_name_snapshot,
         s.currency_code, s.sync_state, s.line_count,
         s.grand_total, s.received_amount, s.receivable_reserved_amount,
         CASE WHEN s.currency_code = $company OR ($company IS NULL AND s.exchange_rate IS NULL) THEN 1::numeric ELSE s.exchange_rate END AS rate,
         (d.as_of - s.due_date) AS overdue_days
  FROM inventory.sale s CROSS JOIN d
  WHERE s.status = 'APPROVED' AND s.deleted_at IS NULL AND NOT s.provisional AND s.received_amount < s.grand_total
    /* AND s.customer_id = ANY($ids) AND s.doc_date BETWEEN $from AND $to
       AND (s.doc_no ILIKE $q OR s.ref ILIKE $q OR s.customer_code_snapshot ILIKE $q OR s.customer_name_snapshot ILIKE $q
            OR EXISTS (SELECT 1 FROM inventory.sale_line l WHERE l.sale_id = s.id AND l.stone_code ILIKE $q)) */
),
v AS (SELECT f.*, round(f.grand_total * f.rate, 2) AS amount, round((f.grand_total - f.received_amount) * f.rate, 2) AS balance,
             round(f.receivable_reserved_amount * f.rate, 2) AS pending FROM f),
c AS (SELECT count(*) AS not_settled, count(*) FILTER (WHERE overdue_days > 0) AS overdue,
             count(*) FILTER (WHERE overdue_days <= 0) AS open, count(*) FILTER (WHERE overdue_days BETWEEN -7 AND 0) AS due7 FROM v),
s AS (SELECT * FROM v WHERE /* status filter */ true),
t AS (SELECT count(*) AS total, count(*) FILTER (WHERE rate IS NULL) AS excluded_no_rate,
             coalesce(sum(amount),0) AS amount, coalesce(sum(amount - balance),0) AS received,
             coalesce(sum(pending),0) AS pending, coalesce(sum(balance),0) AS balance FROM s),
p AS (SELECT * FROM s ORDER BY <key> <dir> NULLS LAST, doc_no <dir>, id <dir> LIMIT $size OFFSET $offset)
SELECT c.*, t.*, d.as_of, p.*, sc.first_stone_code, sc.extra_stone_codes, rc.receivable_count
FROM c CROSS JOIN t CROSS JOIN d
LEFT JOIN p ON true
LEFT JOIN LATERAL (SELECT (array_agg(x.stone_code ORDER BY x.pos))[1] AS first_stone_code, greatest(count(*) - 1, 0) AS extra_stone_codes
                   FROM (SELECT l.stone_code, min(l.position) AS pos FROM inventory.sale_line l
                         WHERE l.sale_id = p.id AND l.stone_code <> '' GROUP BY l.stone_code) x) sc ON p.id IS NOT NULL
LEFT JOIN LATERAL (SELECT count(*) AS receivable_count FROM inventory.receivable_line rl JOIN inventory.receivable h ON h.id = rl.receivable_id
                   WHERE rl.sale_id = p.id AND h.deleted_at IS NULL AND h.status IN ('APPROVED','PENDING_APPROVAL','REVISION_REQUESTED')) rc ON p.id IS NOT NULL
ORDER BY <same page order>;
```

The base scan happens once; counts, totals and the page read the materialized set in memory; laterals run only for the ≤ 50 page rows (Sale ≤ 200 lines). With no page rows, one row carries counts / totals with NULL page columns (the mapper returns `items: []`).

`readReceivables`: `SELECT … FROM unnest($ids::uuid[]) WITH ORDINALITY q(id, ord) JOIN inventory.sale s ON s.id = q.id AND <APPROVED, live, not provisional> LEFT JOIN LATERAL (SELECT … FROM receivable_line rl JOIN receivable h … WHERE rl.sale_id = s.id AND h.deleted_at IS NULL AND h.status IN (…) ORDER BY h.doc_date, h.doc_no, h.id LIMIT 101) r ON true ORDER BY q.ord, …` — ≤ 25 × 101 rows, `truncated` when the 101st exists.

`readOptions`: `DISTINCT ON (customer_id)` over the open predicate ordered by `customer_id, doc_date DESC, id DESC`, wrapped to order by name, `LIMIT 1000`.

## Concurrency, timeouts, failure

- Company currency: `MasterApi.companyCurrency({ requestId })` before `runReport` (60 s copy; ≤ 1 master call / minute / process; 5 s client timeout); failure → `503 MASTER_UNAVAILABLE`, no DB work. Only `rows` needs it (`options` returns it too; `receivables` does not convert).
- `runReport(db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true })`: READ ONLY, `statement_timeout` 5 s → `503 OS_RECEIVABLE_TIMEOUT`; guard full for 250 ms → `503 OS_RECEIVABLE_BUSY` + `Retry-After: 2`. READ COMMITTED is enough: each route is one statement.
- Counter writers (Receivable, Sale saga) are unaffected: the report takes only `ACCESS SHARE`.
- Frontend expectation: one `rows` call per filter change (+ `options` once, + `receivables` when rows are expanded); TanStack stale times per the UI data-fetching.

## Capacity (4 GB / 2 vCPU)

No new process, pool, cache or job. Inventory container 0.20 vCPU / 256 MiB, pool 5 + authz 1 unchanged; the four reports together hold ≤ 2 connections for ≤ 5 s each. Estimated open set ≤ 20,000 Sales (target PF-OR-01: rows ≤ 500 ms p95 on a 200,000-Sale / 20,000-open seed); response ≤ 50 rows (~45 KB). Measurements still needed: real open-set size and PF-OR timings on the production-like seed; the `q` stone-code `EXISTS` cost on that seed (PF-OR-01 case).

## Revision 2 read path (approved 2026-12-07; SA-OR-18…24)

- `schemas.ts`: `dueFrom` / `dueTo` replace `from` / `to` (both-or-neither, ≤ 366 days); `status` enum + `all` / `settled`, default `all`; new strict `osReceivableOptionsQuerySchema` (`dueFrom` / `dueTo`). `routes.ts`: `options` validates its query before the guard (as `rows`).
- `read.ts` base predicate is chosen once from the parameters (never user text): no range → `OPEN_SALE` (rev 1, `sale_os_receivable_idx`); range → `s.status = 'APPROVED' AND s.deleted_at IS NULL AND NOT s.provisional AND s.grand_total > 0 AND s.due_date BETWEEN $dueFrom AND $dueTo` (`sale_os_receivable_due_idx`). `f` adds `settled = (received_amount >= grand_total)`; `c` adds `all` and `settled` counts and restricts `overdue` / `open` / `due7` / `not_settled` to `NOT settled`; the status filter map gains `all` (`true`) and `settled`; the mapper returns `SETTLED` when `settled`. Statement count, laterals, guard, timeout and JIT setting unchanged.
- `options` with a range: `DISTINCT ON (customer_id)` over `(open set) UNION ALL (settled Sales due in the range)`, latest snapshot, ≤ 1,000 — still one statement.
- `receivables` unchanged.
