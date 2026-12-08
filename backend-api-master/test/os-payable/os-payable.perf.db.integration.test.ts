import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * PF-OP-01…08 (os-payable SA rev 1 + rev 2 testing.md, BE-OP-005 / BE-OP-008): measurements on a dedicated disposable database with the master schema
 * migrated, seeded with 200,000 approved Purchases (20,000 open, 500 vendors; 3 lines per open Purchase, 2 per settled one =
 * 460,000 lines) and 102,500 payable lines (25 open Purchases carry 100 payables each). Opt-in: `PARTNER_PERF_DATABASE_URL`
 * (loopback, non-5432, database `f1_perf`); the seed TRUNCATEs the Purchase / Payable tables of that database. Results are
 * printed as `[PF-OP]` lines. No claim is made without a run.
 */
const url = process.env.PARTNER_PERF_DATABASE_URL;
const canRun = Boolean(url && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_perf$/.test(url));

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
type Tx = import("../../src/common/persistence").Tx;
type Service = typeof import("../../src/os-payable/os-payable.service");
type Guard = typeof import("../../src/common/report-guard");

let prisma: PrismaClient;
let svc: Service;
let guardModule: Guard;
let rowsSchema: typeof import("../../src/os-payable/os-payable.schemas").osPayableRowsSchema;
let optionsSchema: typeof import("../../src/os-payable/os-payable.schemas").osPayableOptionsSchema;
const say = (text: string) => console.info(`[PF-OP] ${text}`);
const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * 0.95) - 1)];

async function measure<T>(name: string, run: (tx: Tx) => Promise<T>, target: number, describeResult: (value: T) => string) {
  const guard = new guardModule.ReportGuard();
  const latencies: number[] = [];
  let last!: T;
  for (let i = 0; i < 22; i += 1) {
    const started = performance.now();
    last = await guardModule.runReport(guard, { codes: guardModule.OS_PAYABLE_CODES, noJit: true, workMemMb: svc.OS_PAYABLE_WORK_MEM_MB }, run);
    if (i >= 2) latencies.push(performance.now() - started); // two warm-up calls
  }
  const value = Math.round(p95(latencies));
  say(`${name}: p95 ${value} ms (target <= ${target} ms), ${describeResult(last)}, ${latencies.length} calls`);
  return value;
}

/**
 * EXPLAIN (ANALYZE, BUFFERS) of a bound statement inside a JIT-off transaction with the service's transaction-local work_mem
 * (`defaultWorkMem` = the database default instead, to record the spill that SA-OP-15 reacts to); returns the plan text.
 */
async function explain(statement: { text: string; values: unknown[] }, defaultWorkMem = false) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT set_config('jit', 'off', true)::text`;
    if (!defaultWorkMem) await tx.$queryRaw`SELECT set_config('work_mem', ${`${svc.OS_PAYABLE_WORK_MEM_MB}MB`}, true)::text`;
    const rows = await tx.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(`EXPLAIN (ANALYZE, BUFFERS) ${statement.text}`, ...statement.values);
    return rows.map((row) => row["QUERY PLAN"]).join("\n");
  }, { timeout: 60_000 });
}

describe.runIf(canRun)("PF-OP o/s payable measurements", { timeout: 900_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", url!);
    vi.stubEnv("DATABASE_URL", url!);
    ({ prisma } = await import("../../src/database/prisma-client"));
    svc = await import("../../src/os-payable/os-payable.service");
    guardModule = await import("../../src/common/report-guard");
    ({ osPayableRowsSchema: rowsSchema, osPayableOptionsSchema: optionsSchema } = await import("../../src/os-payable/os-payable.schemas"));
    const started = performance.now();
    await prisma.$executeRawUnsafe(`TRUNCATE "partner"."payable_line", "partner"."payable_payment", "partner"."payable", "partner"."purchase_line", "partner"."purchase" CASCADE`);
    await prisma.$executeRawUnsafe(`DELETE FROM "partner"."vendor" WHERE "created_by" = 'pf'`);
    await prisma.$executeRawUnsafe(`INSERT INTO "partner"."currency" ("id", "code", "name", "created_by", "updated_by") VALUES (gen_random_uuid(), 'THB', 'Thai Baht', 'pf', 'pf'), (gen_random_uuid(), 'USD', 'US Dollar', 'pf', 'pf') ON CONFLICT DO NOTHING`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."company_profile" ("id", "name", "contact_name", "phone_country", "phone_e164", "email", "address", "country_code", "state", "city", "postcode", "currency_code", "updated_by")
      VALUES (1, 'PF Co.', 'PF', 'TH', '+6621234567', 'pf@example.test', '1 Rd', 'TH', 'Bangkok', 'Bangkok', '10500', 'THB', 'pf') ON CONFLICT ("id") DO NOTHING`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."vendor" ("id", "name", "name_key", "code", "code_key", "currency_code", "first_name", "email", "created_by", "updated_by")
      SELECT md5('v' || v)::uuid, 'Vendor ' || lpad(v::text, 3, '0'), 'vendor ' || lpad(v::text, 3, '0'), 'V' || v, 'v' || v, 'THB', 'PF', 'pf@example.test', 'pf', 'pf'
      FROM generate_series(0, 499) v`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."purchase" ("id", "numbering_id", "running_no", "doc_no", "status", "doc_date", "due_date", "vendor_id", "vendor_code_snapshot", "vendor_name_snapshot",
        "address_snapshot", "currency_code", "exchange_rate", "ref", "discount_type", "discount_value", "tax_enabled", "tax_rate", "tax_included", "subtotal", "discount_amount",
        "price_before_tax", "tax_amount", "charges_amount", "labor_amount", "grand_total", "line_count", "total_pcs", "total_weight_ct", "auto_approved", "approved_at", "approved_by",
        "created_by", "updated_by", "paid_amount", "payable_reserved_amount")
      SELECT md5('p' || g)::uuid, NULL, g, 'PU' || lpad(g::text, 7, '0'), 'APPROVED', date '2026-12-03' - (g % 1000), date '2026-12-03' - (g % 1000) + 30,
        md5('v' || (g % 500))::uuid, 'V' || (g % 500), 'Vendor ' || lpad((g % 500)::text, 3, '0'), '',
        CASE WHEN g % 40 = 0 THEN 'USD' ELSE 'THB' END, CASE WHEN g % 400 = 0 THEN NULL WHEN g % 40 = 0 THEN 35 END, 'R' || g,
        'NONE', 0, false, 0, false, 1000, 0, 1000, 0, 0, 0, 1000, CASE WHEN g % 10 = 0 THEN 3 ELSE 2 END, 1, 1, true, now(), 'pf', 'pf', 'pf',
        CASE WHEN g % 10 = 0 THEN (g % 7) * 100 ELSE 1000 END, CASE WHEN g % 10 = 0 AND g % 3 = 0 THEN 100 ELSE 0 END
      FROM generate_series(1, 200000) g`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."purchase_line" ("id", "purchase_id", "position", "source", "stone_code_snapshot", "price_unit", "pcs", "weight_ct", "unit_price", "amount")
      SELECT md5('l' || g || '-' || p)::uuid, md5('p' || g)::uuid, p, 'MANUAL', 'ST' || ((g * 7 + p) % 5000), 'PER_CT', 1, 1, 1, 1
      FROM generate_series(1, 200000) g, generate_series(1, CASE WHEN g % 10 = 0 THEN 3 ELSE 2 END) p`);
    // 100,000 payables spread over all Purchases + 25 open Purchases (g = 10 … 250) with 100 payables each.
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."payable" ("id", "numbering_id", "running_no", "doc_no", "status", "doc_date", "vendor_id", "vendor_code_snapshot", "vendor_name_snapshot",
        "currency_code", "grand_total", "line_count", "auto_approved", "approved_at", "approved_by", "created_by", "updated_by")
      SELECT md5('y' || r)::uuid, NULL, r, 'PY' || lpad(r::text, 7, '0'), 'APPROVED', date '2026-11-01' + (r % 30), md5('v' || (r % 500))::uuid, 'V', 'V', 'THB', 10, 1, true, now(), 'pf', 'pf', 'pf'
      FROM generate_series(1, 102500) r`);
    await prisma.$executeRawUnsafe(`
      INSERT INTO "partner"."payable_line" ("id", "payable_id", "position", "purchase_id", "purchase_doc_no_snapshot", "purchase_currency_code", "exchange_rate", "paid_amount", "paid_amount_doc")
      SELECT md5('yl' || r)::uuid, md5('y' || r)::uuid, 1,
        CASE WHEN r <= 100000 THEN md5('p' || (((r * 13) % 200000) + 1))::uuid ELSE md5('p' || ((((r - 100001) / 100) + 1) * 10))::uuid END,
        'x', 'THB', 1, 10, 10
      FROM generate_series(1, 102500) r`);
    await prisma.$executeRawUnsafe(`ANALYZE "partner"."purchase", "partner"."purchase_line", "partner"."payable", "partner"."payable_line", "partner"."vendor"`);
    say(`seed ${Math.round(performance.now() - started)} ms`);
  }, 600_000);

  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
  });

  it("PF-OP-04 migration index build time on the seed", async () => {
    const migration = readFileSync(resolve(__dirname, "../../prisma/migrations/20261203100000_os_payable/migration.sql"), "utf8")
      .split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS "partner"."purchase_os_payable_idx"`);
    const started = performance.now();
    await prisma.$executeRawUnsafe(migration.replace(/;\s*$/, ""));
    const [size] = await prisma.$queryRaw<{ s: string }[]>`SELECT pg_size_pretty(pg_relation_size('"partner"."purchase_os_payable_idx"'::regclass)) AS "s"`;
    say(`index build ${Math.round(performance.now() - started)} ms on 200,000 Purchases (20,000 open), size ${size.s}`);
    await prisma.$executeRawUnsafe(`ANALYZE "partner"."purchase"`);
  });

  it("PF-OP-01 rows p95 and PF-OP-02/03 plan (open set from the partial index, laterals <= page size, no temp spill)", async () => {
    const q = (query: Record<string, unknown>) => rowsSchema.parse({ pageSize: 50, ...query });
    const [first] = await prisma.$queryRaw<{ id: string }[]>`SELECT md5('v' || 10)::uuid::text AS "id"`;
    const cases: [string, Record<string, unknown>][] = [
      ["unfiltered dueDate", {}], ["one vendor", { vendorIds: [first.id] }], ["q doc no", { q: "PU00012" }], ["q stone code", { q: "ST123" }],
      ["overdue", { status: "overdue" }], ["balance desc", { sort: "balance", dir: "desc" }], ["page 200", { page: 200, pageSize: 50 }],
    ];
    const results: number[] = [];
    for (const [name, query] of cases) {
      const params = q(query);
      results.push(await measure(`rows ${name}`, async (tx) => svc.mapOsPayablePage(await tx.$queryRaw(svc.osPayableRowsSql(params)), params), 500,
        (page) => `total ${page.total}, items ${page.items.length}`));
    }
    for (const [name, query] of [cases[0], cases[1], cases[3], cases[5]]) {
      const plan = await explain(svc.osPayableRowsSql(q(query)));
      const keep = plan.split("\n").filter((line) => /Scan|Execution Time|temp|Sort Method|loops=|Index Cond|Rows Removed/.test(line)).slice(0, 30);
      say(`EXPLAIN ${name}:\n${keep.join("\n")}`);
      expect(plan).not.toMatch(/temp (read|written)=/);
      if (name === "unfiltered dueDate") expect(plan).toContain("purchase_os_payable_idx");
    }
    say(`rows p95 max ${Math.max(...results)} ms`);
  });

  it("PF-OP-05 payables for 25 Purchases with 100 payables each; options", async () => {
    const ids = (await prisma.$queryRaw<{ id: string }[]>`SELECT md5('p' || (g * 10))::uuid::text AS "id" FROM generate_series(1, 25) g`).map((row) => row.id);
    await measure("payables 25 x 100", async (tx) => svc.mapOsPayableHistory(await tx.$queryRaw(svc.osPayableHistorySql(ids))), 100,
      (history) => `${history.items.length} purchases, ${history.items.reduce((acc, item) => acc + item.payables.length, 0)} lines, truncated ${history.items.filter((item) => item.truncated).length}`);
    const plan = await explain(svc.osPayableHistorySql(ids));
    say(`EXPLAIN payables:\n${plan.split("\n").filter((line) => /Scan|Execution Time|temp/.test(line)).slice(0, 12).join("\n")}`);
    expect(plan).toContain("payable_line_purchase_idx");
    await measure("options", async (tx) => svc.mapOsPayableOptions(await tx.$queryRaw(svc.osPayableOptionsSql())), 500, (value) => `${value.vendors.length} vendors, company ${value.companyCurrency}`);
  });

  it("PF-OP-08 migration 20261207100000_os_payable_due index build time on the seed", async () => {
    const migration = readFileSync(resolve(__dirname, "../../prisma/migrations/20261207100000_os_payable_due/migration.sql"), "utf8")
      .split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    await prisma.$executeRawUnsafe(`DROP INDEX IF EXISTS "partner"."purchase_os_payable_due_idx"`);
    const started = performance.now();
    await prisma.$executeRawUnsafe(migration.replace(/;\s*$/, ""));
    const [size] = await prisma.$queryRaw<{ s: string }[]>`SELECT pg_size_pretty(pg_relation_size('"partner"."purchase_os_payable_due_idx"'::regclass)) AS "s"`;
    say(`due index build ${Math.round(performance.now() - started)} ms on 200,000 approved Purchases, size ${size.s}`);
    await prisma.$executeRawUnsafe(`ANALYZE "partner"."purchase"`);
  });

  it("PF-OP-06/07 ranged rows / options p95 (< 1 s target), plan on purchase_os_payable_due_idx, unranged plan unchanged, no spill", async () => {
    const month = { dueFrom: "2026-11-01", dueTo: "2026-11-30" };
    const year = { dueFrom: "2026-01-01", dueTo: "2027-01-02" };
    // Vendor 40 owns g % 1000 IN (40, 540): due 2027-01-02 - 40 = 2026-11-23, inside `month`.
    const [first] = await prisma.$queryRaw<{ id: string }[]>`SELECT md5('v' || 40)::uuid::text AS "id"`;
    const cases: [string, Record<string, unknown>][] = [
      ["range month all", month], ["range month settled", { ...month, status: "settled" }], ["range month one vendor", { ...month, vendorIds: [first.id] }],
      ["range month q stone code", { ...month, q: "ST123" }], ["range month balance desc", { ...month, sort: "balance", dir: "desc" }],
      ["range 366 days all", year], ["range 366 days page 200", { ...year, page: 200 }],
    ];
    const results: number[] = [];
    for (const [name, query] of cases) {
      const params = rowsSchema.parse({ pageSize: 50, ...query });
      results.push(await measure(`rows ${name}`, async (tx) => svc.mapOsPayablePage(await tx.$queryRaw(svc.osPayableRowsSql(params)), params), 1000,
        (page) => `total ${page.total} (settled ${page.summary.counts.settled}), items ${page.items.length}`));
    }
    for (const [name, query] of [cases[0], cases[2], cases[5]]) {
      const plan = await explain(svc.osPayableRowsSql(rowsSchema.parse({ pageSize: 50, ...query })));
      const keep = plan.split("\n").filter((line) => /Scan|Execution Time|temp|Sort Method|loops=|Index Cond|Rows Removed/.test(line)).slice(0, 30);
      say(`EXPLAIN ${name}:\n${keep.join("\n")}`);
      expect(plan).not.toMatch(/temp (read|written)=/);
      if (name === "range month all") expect(plan).toContain("purchase_os_payable_due_idx");
    }
    const atDefault = await explain(svc.osPayableRowsSql(rowsSchema.parse({ pageSize: 50, ...year })), true);
    const spill = atDefault.split("\n").find((line) => /temp (read|written)=/.test(line));
    say(`366-day range at the database default work_mem: ${spill ? `spills (${spill.trim()})` : "no spill"}; ${atDefault.split("\n").find((line) => line.includes("Execution Time"))?.trim()}`);
    const unranged = await explain(svc.osPayableRowsSql(rowsSchema.parse({ pageSize: 50 })));
    expect(unranged).toContain("purchase_os_payable_idx");
    expect(unranged).not.toContain("purchase_os_payable_due_idx");
    for (const [name, range] of [["month", month], ["366 days", year]] as const) {
      const input = optionsSchema.parse(range);
      results.push(await measure(`options range ${name}`, async (tx) => svc.mapOsPayableOptions(await tx.$queryRaw(svc.osPayableOptionsSql(input))), 1000,
        (value) => `${value.vendors.length} vendors`));
      const plan = await explain(svc.osPayableOptionsSql(input));
      say(`EXPLAIN options range ${name}:\n${plan.split("\n").filter((line) => /Scan|Execution Time|temp/.test(line)).slice(0, 12).join("\n")}`);
      expect(plan).not.toMatch(/temp (read|written)=/);
    }
    say(`ranged p95 max ${Math.max(...results)} ms`);
  });
});
