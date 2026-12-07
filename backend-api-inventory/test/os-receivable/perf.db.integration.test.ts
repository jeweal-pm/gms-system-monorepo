import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db, type Tx } from "../../src/platform/db";
import { OS_RECEIVABLE_CODES, ReportGuard, runReport, type ReportOptions } from "../../src/modules/reports/guard";
import { osReceivableHistorySql, osReceivableOptionsSql, osReceivableRowsSql, readOptions, readReceivables, readRows } from "../../src/modules/reports/os-receivable/read";
import { osReceivableRowsQuerySchema } from "../../src/modules/reports/os-receivable/schemas";

/**
 * PF-OR-01…05 (os-receivable testing.md, BE-OR-005): measurements on a dedicated disposable database with the inventory schema migrated,
 * seeded with 200,000 approved Sales (20,000 open, 500 customers; 3 lines per open Sale, 2 per settled one = 460,000 lines) and 102,500
 * receivable lines (25 open Sales carry 100 receivables each). Opt-in: `INVENTORY_PERF_DATABASE_URL` (loopback, non-5432, database
 * `f1_perf`). Results are printed as `[PF-OR]` lines. No claim is made without a run. SA rev 2: PF-OR-06 (ranged plan on
 * `sale_os_receivable_due_idx`, unranged plan unchanged), PF-OR-07 (ranged rows / options p95, spill check), PF-OR-08 (due index build).
 */
const url = process.env.INVENTORY_PERF_DATABASE_URL;
const canRun = Boolean(url && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_perf$/.test(url));

let db: Db;
const guard = new ReportGuard();
const say = (text: string) => console.info(`[PF-OR] ${text}`);
const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * 0.95) - 1)];
const options: ReportOptions = { codes: OS_RECEIVABLE_CODES, noJit: true };
/** The route's options for a due-date range (SA-OR-15 / R2-D7: transaction-local work_mem 16 MB). */
const rangedOptions: ReportOptions = { ...options, workMem: "16MB" };

async function measure<T>(name: string, run: (tx: Tx) => Promise<T>, target: number, describeResult: (value: T) => string, reportOptions: ReportOptions = options) {
  const latencies: number[] = [];
  let last!: T;
  for (let i = 0; i < 22; i += 1) {
    const started = performance.now();
    last = await runReport(db, guard, reportOptions, run);
    if (i >= 2) latencies.push(performance.now() - started); // two warm-up calls
  }
  const value = Math.round(p95(latencies));
  say(`${name}: p95 ${value} ms (target <= ${target} ms), ${describeResult(last)}, ${latencies.length} calls`);
  return value;
}

/** EXPLAIN (ANALYZE, BUFFERS) of a bound statement inside a JIT-off transaction; returns the plan text. */
async function explain(statement: { text: string; values: unknown[] }, workMem?: "16MB") {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('jit', 'off', true)::text`;
    if (workMem) await tx.$queryRaw`SELECT set_config('work_mem', ${workMem}, true)::text`;
    const rows = await tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN (ANALYZE, BUFFERS) ${statement.text}`, ...statement.values);
    return rows.map((row) => row["QUERY PLAN"]).join("\n");
  }, { timeout: 60_000 });
}

describe.runIf(canRun)("PF-OR o/s receivable measurements", { timeout: 900_000 }, () => {
  beforeAll(async () => {
    db = createDb(url!, { pool: { max: 3 } });
    const started = performance.now();
    await db.$executeRawUnsafe(`TRUNCATE "inventory"."receivable_line", "inventory"."receivable_payment", "inventory"."receivable", "inventory"."sale_line", "inventory"."sale" CASCADE`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."sale" ("id", "numbering_id", "running_no", "doc_no", "status", "provisional", "sync_state", "doc_date", "due_date", "customer_id",
        "customer_code_snapshot", "customer_name_snapshot", "currency_code", "exchange_rate", "ref", "subtotal", "discount_amount", "price_before_tax", "tax_amount",
        "charges_amount", "labor_amount", "grand_total", "line_count", "total_pcs", "total_weight_ct", "created_by", "updated_by", "received_amount", "receivable_reserved_amount")
      SELECT md5('s' || g)::uuid, NULL, g, 'SL' || lpad(g::text, 7, '0'), 'APPROVED', false, 'IDLE', date '2026-12-03' - (g % 1000), date '2026-12-03' - (g % 1000) + 30,
        md5('c' || (g % 500))::uuid, 'C' || (g % 500), 'Customer ' || lpad((g % 500)::text, 3, '0'),
        CASE WHEN g % 40 = 0 THEN 'USD' ELSE 'THB' END, CASE WHEN g % 400 = 0 THEN NULL WHEN g % 40 = 0 THEN 35 END, 'R' || g,
        1000, 0, 1000, 0, 0, 0, 1000, CASE WHEN g % 10 = 0 THEN 3 ELSE 2 END, 1, 1, 'pf', 'pf',
        CASE WHEN g % 10 = 0 THEN (g % 7) * 100 ELSE 1000 END, CASE WHEN g % 10 = 0 AND g % 3 = 0 THEN 100 ELSE 0 END
      FROM generate_series(1, 200000) g`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."sale_line" ("id", "sale_id", "position", "source", "memo_stock_id", "stone_code", "price_unit", "pcs", "weight_ct", "cap_pcs", "cap_weight_ct", "unit_price", "amount")
      SELECT md5('l' || g || '-' || p)::uuid, md5('s' || g)::uuid, p, 'STOCK', md5('m' || g || '-' || p)::uuid, 'ST' || ((g * 7 + p) % 5000), 'PER_CT', 1, 1, 1, 1, 1, 1
      FROM generate_series(1, 200000) g, generate_series(1, CASE WHEN g % 10 = 0 THEN 3 ELSE 2 END) p`);
    // 100,000 receivables spread over all Sales + 25 open Sales (g = 10 … 250) with 100 receivables each.
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."receivable" ("id", "numbering_id", "running_no", "doc_no", "status", "doc_date", "customer_id", "customer_code_snapshot", "customer_name_snapshot",
        "currency_code", "grand_total", "line_count", "auto_approved", "approved_at", "approved_by", "created_by", "updated_by")
      SELECT md5('r' || r)::uuid, NULL, r, 'RC' || lpad(r::text, 7, '0'), 'APPROVED', date '2026-11-01' + (r % 30), md5('c' || (r % 500))::uuid, 'C', 'C', 'THB', 10, 1, true, now(), 'pf', 'pf', 'pf'
      FROM generate_series(1, 102500) r`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."receivable_line" ("id", "receivable_id", "position", "sale_id", "sale_doc_no_snapshot", "sale_currency_code", "exchange_rate", "received_amount", "received_amount_doc")
      SELECT md5('rl' || r)::uuid, md5('r' || r)::uuid, 1,
        CASE WHEN r <= 100000 THEN md5('s' || (((r * 13) % 200000) + 1))::uuid ELSE md5('s' || ((((r - 100001) / 100) + 1) * 10))::uuid END,
        'x', 'THB', 1, 10, 10
      FROM generate_series(1, 102500) r`);
    await db.$executeRawUnsafe(`ANALYZE "inventory"."sale", "inventory"."sale_line", "inventory"."receivable", "inventory"."receivable_line"`);
    say(`seed ${Math.round(performance.now() - started)} ms`);
  }, 600_000);
  afterAll(async () => { await db?.$disconnect(); });

  it("PF-OR-04 migration index build time on the seed", async () => {
    const migration = readFileSync(resolve(__dirname, "../../prisma/migrations/20261203090000_os_receivable/migration.sql"), "utf8")
      .split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    await db.$executeRawUnsafe(`DROP INDEX IF EXISTS "inventory"."sale_os_receivable_idx"`);
    const started = performance.now();
    await db.$executeRawUnsafe(migration);
    const [size] = await db.$queryRaw<{ s: string }[]>`SELECT pg_size_pretty(pg_relation_size('"inventory"."sale_os_receivable_idx"'::regclass)) AS "s"`;
    say(`index build ${Math.round(performance.now() - started)} ms on 200,000 Sales (20,000 open), size ${size.s}`);
    await db.$executeRawUnsafe(`ANALYZE "inventory"."sale"`);
  });

  it("PF-OR-01 rows p95 and PF-OR-02/03 plan (open set from the partial index, laterals <= page size, no temp spill)", async () => {
    const q = (query: Record<string, string>) => osReceivableRowsQuerySchema.parse({ pageSize: "50", ...query });
    const [first] = await db.$queryRaw<{ id: string }[]>`SELECT md5('c' || 10)::uuid::text AS "id"`;
    const cases: [string, Record<string, string>][] = [
      ["unfiltered dueDate", {}], ["one customer", { customerIds: first.id }], ["q doc no", { q: "SL00012" }], ["q stone code", { q: "ST123" }],
      ["overdue", { status: "overdue" }], ["balance desc", { sort: "balance", dir: "desc" }], ["page 200", { page: "200", pageSize: "50" }],
    ];
    const results: number[] = [];
    for (const [name, query] of cases) {
      results.push(await measure(`rows ${name}`, (tx) => readRows(tx, q(query), "THB"), 500, (page) => `total ${page.total}, items ${page.items.length}`));
    }
    for (const [name, query] of [cases[0], cases[1], cases[3], cases[5]]) {
      const plan = await explain(osReceivableRowsSql(q(query), "THB"));
      const lines = plan.split("\n");
      const keep = lines.filter((line) => /Scan|Execution Time|temp|Sort Method|loops=|Index Cond|Rows Removed/.test(line)).slice(0, 30);
      say(`EXPLAIN ${name}:\n${keep.join("\n")}`);
      expect(plan).not.toMatch(/temp (read|written)=/);
      if (name === "unfiltered dueDate") expect(plan).toContain("sale_os_receivable_idx");
    }
    say(`rows p95 max ${Math.max(...results)} ms`);
  });

  it("PF-OR-08 due-date index build time on the seed (rev 2 migration)", async () => {
    const migration = readFileSync(resolve(__dirname, "../../prisma/migrations/20261207090000_os_receivable_due/migration.sql"), "utf8")
      .split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    await db.$executeRawUnsafe(`DROP INDEX IF EXISTS "inventory"."sale_os_receivable_due_idx"`);
    const started = performance.now();
    await db.$executeRawUnsafe(migration);
    const [size] = await db.$queryRaw<{ s: string }[]>`SELECT pg_size_pretty(pg_relation_size('"inventory"."sale_os_receivable_due_idx"'::regclass)) AS "s"`;
    say(`due index build ${Math.round(performance.now() - started)} ms on 200,000 approved Sales, size ${size.s}`);
    await db.$executeRawUnsafe(`ANALYZE "inventory"."sale"`);
  });

  it("PF-OR-06/07 ranged rows / options: due index range scan, p95, no temp spill; unranged plan still on sale_os_receivable_idx", async () => {
    const q = (query: Record<string, string>) => osReceivableRowsQuerySchema.parse({ pageSize: "50", ...query });
    const year = { dueFrom: "2026-01-01", dueTo: "2027-01-01" }; // 366 days, the maximum span
    const month = { dueFrom: "2026-12-01", dueTo: "2026-12-31" };
    const cases: [string, Record<string, string>][] = [
      ["ranged 366 d", year], ["ranged 366 d settled", { ...year, status: "settled" }], ["ranged 366 d balance desc", { ...year, sort: "balance", dir: "desc" }],
      ["ranged 31 d", month], ["ranged 366 d page 200", { ...year, page: "200" }],
    ];
    const results: number[] = [];
    for (const [name, query] of cases) {
      results.push(await measure(`rows ${name}`, (tx) => readRows(tx, q(query), "THB"), 1000,
        (page) => `total ${page.total}, settled ${page.summary.counts.settled}, items ${page.items.length}`, rangedOptions));
    }
    results.push(await measure("options ranged 366 d", (tx) => readOptions(tx, "THB", year), 1000, (value) => `${value.customers.length} customers`, rangedOptions));
    for (const [name, statement] of [["ranged 366 d", osReceivableRowsSql(q(year), "THB")], ["ranged 31 d", osReceivableRowsSql(q(month), "THB")], ["unranged", osReceivableRowsSql(q({}), "THB")], ["options ranged 366 d", osReceivableOptionsSql(year)]] as const) {
      const plan = await explain(statement, name === "unranged" ? undefined : rangedOptions.workMem); // as the route: 16 MB only with a range
      const keep = plan.split("\n").filter((line) => /Scan|Execution Time|temp|Sort Method|loops=|Index Cond|Rows Removed/.test(line)).slice(0, 24);
      say(`EXPLAIN ${name}:\n${keep.join("\n")}`);
      const temp = plan.match(/temp (read|written)=\S+( written=\S+)?/g) ?? [];
      say(`spill ${name}: ${temp.length === 0 ? "none" : temp.slice(0, 3).join(" | ")}`);
      // PF-OR-07: no temp spill — unranged at the default work_mem, ranged rows / options with the route's 16 MB (SA-OR-15 / R2-D7).
      expect(plan, name).not.toMatch(/temp (read|written)=/);
      if (name === "unranged") { expect(plan).toContain("sale_os_receivable_idx"); expect(plan).not.toContain("sale_os_receivable_due_idx"); }
      else expect(plan, name).toContain("sale_os_receivable_due_idx");
    }
    say(`ranged p95 max ${Math.max(...results)} ms`);
    expect(Math.max(...results)).toBeLessThan(5000);
  });

  it("PF-OR-05 receivables for 25 Sales with 100 receivables each; options", async () => {
    const ids = (await db.$queryRaw<{ id: string }[]>`SELECT md5('s' || (g * 10))::uuid::text AS "id" FROM generate_series(1, 25) g`).map((row) => row.id);
    await measure("receivables 25 x 100", (tx) => readReceivables(tx, ids), 100,
      (history) => `${history.items.length} sales, ${history.items.reduce((acc, item) => acc + item.receivables.length, 0)} lines, truncated ${history.items.filter((item) => item.truncated).length}`);
    const plan = await explain(osReceivableHistorySql(ids));
    say(`EXPLAIN receivables:\n${plan.split("\n").filter((line) => /Scan|Execution Time|temp/.test(line)).slice(0, 12).join("\n")}`);
    expect(plan).toContain("receivable_line_sale_idx");
    await measure("options", (tx) => readOptions(tx, "THB"), 500, (value) => `${value.customers.length} customers`);
  });
});
