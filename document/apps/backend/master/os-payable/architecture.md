# Architecture: master / os-payable

- Source UI revision / SA revision: UI 1 / **1** (approved 2026-12-03)
- ADR: [ADR-0064](../../../../adr/0064-os-payable-report.md); decisions: [decisions](decisions.md); TODO: [task/todo/os-payable.md](../../../../task/todo/os-payable.md)
- Service: `backend-api-master` (NestJS + tRPC, Compose/DNS `api-master`, port 3201, schema `partner`). Nginx routes `/api/master/trpc` directly; no gateway.

## Components

| Component | Path | Change | Responsibility |
|---|---|---|---|
| Report guard | `src/common/report-guard.ts` | **new** (port of inventory `src/modules/reports/guard.ts`) | `ReportGuard` (2 in flight, 250 ms wait, handoff on release), `runReport(guard, { codes, noJit }, work)`: Prisma `$transaction` (timeout 8 s, maxWait 2 s, READ COMMITTED) whose first statement is one `SELECT set_config('statement_timeout','5000',true), set_config('transaction_read_only','on',true), set_config('jit','off',true)`; full → `partnerException("OS_PAYABLE_BUSY", 503, null, { retryAfterSeconds: 2 })`; SQLSTATE 57014 (`isStatementTimeout` from `common/persistence.ts`) → `partnerException("OS_PAYABLE_TIMEOUT", 503, null, { limitSeconds: 5 })`. One module-level instance `masterReportGuard` |
| Schemas | `src/os-payable/os-payable.schemas.ts` | new | strict Zod inputs `osPayableRowsSchema`, `osPayablePayablesSchema` (defaults, uuid arrays de-duplicated, span ≤ 366 days, `dir` default by sort) |
| Service | `src/os-payable/os-payable.service.ts` | new | `OsPayableService.rows(input)`, `.payables(input)`, `.options()` — each = `runReport` + one `$queryRaw` + pure mapper |
| Router | `src/master/router.ts` | add `osPayable: t.router({ options, rows, payables })`, each `permitted("outstanding-payable", "VIEW").use(withFieldErrors(schema)).input(schema).query(() => domainCall(…))`; `createMasterRouter({ osPayable = new OsPayableService(), … })` default like `payable` | grant before validation and before any DB call |
| Authorization type | `src/master/authorization.ts` | `MasterMenu` + `"outstanding-payable"` | |
| Error messages | `src/common/errors.ts` | `OS_PAYABLE_BUSY`, `OS_PAYABLE_TIMEOUT` messages | |
| Schema | `prisma/schema.prisma` (`@@index … where: raw(…)` on `Purchase`), migration `prisma/migrations/20261203100000_os_payable/`, rollback `prisma/rollback/20261203100000_os_payable.down.sql` (parent-serialized) | one partial index | [database-diagram](database-diagram.md) |

Purchase, Payable, Approve Center, `app.module.ts`, `main.ts`, auth, Nginx and Docker files are not touched.

## Read path (`rows`)

One statement after the `set_config` round trip (all values bound; sort column / direction from a fixed map). Identical shape to the shipped `osReceivableRowsSql`, with the company currency joined instead of bound:

```sql
WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date AS as_of,
                  (SELECT currency_code FROM partner.company_profile WHERE id = 1) AS company),   -- COMPANY_PROFILE_ID
f AS MATERIALIZED (                     -- open set with q / vendorIds / from / to; pruned by purchase_os_payable_idx (or purchase_vendor_idx)
  SELECT p.id, p.doc_no, p.doc_date, p.due_date, p.ref, p.vendor_id, p.vendor_code_snapshot, p.vendor_name_snapshot,
         p.currency_code, p.line_count, p.grand_total, p.paid_amount, p.payable_reserved_amount,
         CASE WHEN p.currency_code = d.company OR (d.company IS NULL AND p.exchange_rate IS NULL) THEN 1::numeric ELSE p.exchange_rate END AS rate,
         (d.as_of - p.due_date) AS overdue_days
  FROM partner.purchase p CROSS JOIN d
  WHERE p.status = 'APPROVED' AND p.deleted_at IS NULL AND p.paid_amount < p.grand_total
    /* AND p.vendor_id = ANY($ids) AND p.doc_date BETWEEN $from AND $to
       AND (p.doc_no ILIKE $q OR p.ref ILIKE $q OR p.vendor_code_snapshot ILIKE $q OR p.vendor_name_snapshot ILIKE $q
            OR EXISTS (SELECT 1 FROM partner.purchase_line l WHERE l.purchase_id = p.id AND l.stone_code_snapshot ILIKE $q)) */
),
v AS (SELECT f.*, round(f.grand_total * f.rate, 2) AS amount, round((f.grand_total - f.paid_amount) * f.rate, 2) AS balance,
             round(f.grand_total * f.rate, 2) - round((f.grand_total - f.paid_amount) * f.rate, 2) AS paid,
             round(f.payable_reserved_amount * f.rate, 2) AS pending FROM f),
c AS (/* counts over v: not_settled, overdue (> 0), open (<= 0), due7 (-7..0) */),
sf AS (SELECT * FROM v WHERE /* status filter */ true),
t AS (/* total, excluded_no_rate (rate IS NULL), sums of amount / paid / pending / balance over sf */),
pg AS (SELECT x.*, row_number() OVER (ORDER BY <key> <dir> NULLS LAST, doc_no <dir>, id <dir>) AS rn
       FROM (SELECT * FROM sf ORDER BY <same> LIMIT $size OFFSET $offset) x)
SELECT c.*, t.*, d.as_of, d.company, pg.*, sc.first_stone_code, sc.extra_stone_codes, pc.payable_count
FROM c CROSS JOIN t CROSS JOIN d
LEFT JOIN pg ON true
LEFT JOIN LATERAL (SELECT (array_agg(z.code ORDER BY z.pos))[1] AS first_stone_code, greatest(count(*) - 1, 0) AS extra_stone_codes
                   FROM (SELECT l.stone_code_snapshot AS code, min(l.position) AS pos FROM partner.purchase_line l
                         WHERE l.purchase_id = pg.id AND l.stone_code_snapshot <> '' GROUP BY l.stone_code_snapshot) z) sc ON pg.id IS NOT NULL
LEFT JOIN LATERAL (SELECT count(*) AS payable_count FROM partner.payable_line pl JOIN partner.payable h ON h.id = pl.payable_id
                   WHERE pl.purchase_id = pg.id AND h.deleted_at IS NULL AND h.status IN ('APPROVED','PENDING_APPROVAL','REVISION_REQUESTED')) pc ON pg.id IS NOT NULL
ORDER BY pg.rn;
```

The base scan happens once; counts, totals and the page read the materialized set; laterals run only for the ≤ 50 page rows (Purchase lines ≤ 200). With no page rows, one row carries counts / totals with NULL page columns (mapper returns `items: []`). `companyCurrency` in the response is `d.company`.

`payables`: `unnest($ids::uuid[]) WITH ORDINALITY q(id, ord) JOIN partner.purchase p ON p.id = q.id AND p.status = 'APPROVED' AND p.deleted_at IS NULL LEFT JOIN LATERAL (payable_line ⋈ payable, live, three statuses, ORDER BY h.doc_date, h.doc_no, h.id LIMIT 101) r ON true ORDER BY q.ord, r.rn` — ≤ 25 × 101 rows, `truncated` when the 101st exists.

`options`: `DISTINCT ON (vendor_id)` over the open predicate ordered `vendor_id, doc_date DESC, id DESC`, wrapped to order by name, code, id, `LIMIT 1000`; plus the company currency subselect in the same statement.

## Concurrency, timeouts, failure

- `runReport(masterReportGuard, { codes: OS_PAYABLE_CODES, noJit: true }, …)`: READ ONLY, `statement_timeout` 5 s → `OS_PAYABLE_TIMEOUT`; guard full for 250 ms → `OS_PAYABLE_BUSY` (`retryAfterSeconds: 2`). READ COMMITTED suffices (one statement per procedure). Transaction `timeout` 8 s (5 s + margin) so Prisma never aborts before PostgreSQL.
- The report takes `ACCESS SHARE` only; Payable writers (which lock Purchase rows `FOR UPDATE` and update counters) and Purchase writers are not blocked.
- No master HTTP / inventory call, no cache; company currency is a 1-row subselect.
- tRPC has no response headers per procedure: `Retry-After` travels as `data.details.retryAfterSeconds` (memo-outstanding pattern). tRPC batching: a page load batching `options` + `rows` takes 2 guard slots — the frontend should not batch them with `payables` and should fetch `options` once (staleTime per UI data-fetching).

## Capacity (4 GB / 2 vCPU)

No new process, container, pool, cache or job. `api-master` stays 0.25 vCPU / 384 MiB (heap 256 MiB), Prisma pool **5**: the new guard holds ≤ 2 connections for ≤ 5 s, leaving 3 for document writes and other reads (the existing memo / purchase outstanding reports remain outside this guard — unchanged behaviour). Open set estimate ≤ 20,000 Purchases (Purchase volume ≤ Sale volume; target PF-OP-01 rows ≤ 500 ms p95 on a 200,000-Purchase / 20,000-open seed); response ≤ 50 rows (~40 KB). Measurements still needed: real open-set size, PF-OP timings and the stone-code `EXISTS` cost on that seed.

## Revision 2 read path (approved 2026-12-07; SA-OP-18…24)

- `os-payable.schemas.ts`: `dueFrom` / `dueTo` replace `from` / `to` (both-or-neither, ≤ 366 days); status `all` (default) / `settled` added; `osPayableOptionsSchema` becomes `z.object({ dueFrom, dueTo }).strict().optional()` with the same refinement. `src/master/router.ts`: `options` uses `withFieldErrors(osPayableOptionsSchema)` and passes the range (parent-serialized file).
- `os-payable.service.ts`: base predicate chosen from the parameters — no range → `OPEN_PURCHASE` (`purchase_os_payable_idx`); range → `p.status = 'APPROVED' AND p.deleted_at IS NULL AND p.grand_total > 0 AND p.due_date BETWEEN $dueFrom AND $dueTo` (`purchase_os_payable_due_idx`); `settled = paid_amount >= grand_total`; counts `all` / `settled`; status `SETTLED`; options = `DISTINCT ON (vendor_id)` over open ∪ settled-in-range. One statement per procedure; guard / timeout / JIT unchanged. `payables` unchanged.
