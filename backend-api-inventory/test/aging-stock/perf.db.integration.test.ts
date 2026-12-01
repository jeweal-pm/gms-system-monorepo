import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../../src/platform/db";
import { readAgingRows, type AgingParams } from "../../src/modules/stock/aging";
import { AGING_STOCK_CODES, ReportGuard, runReport } from "../../src/modules/reports/guard";

/**
 * PF-AG-01…04 (aging-stock testing.md, BE-AG-004): measurements on a dedicated disposable database with the inventory schema
 * migrated, seeded with 50,000 ACTIVE stocks (10,000 unpriced over 5,000 distinct stones), 20,000 approved Sales with 200,000 lines,
 * 2,000 applied Merge/Split documents and 5,000 transfer lines. Opt-in: `INVENTORY_PERF_DATABASE_URL` (loopback, non-5432, database
 * `f1_perf`). Results are printed as `[PF-AG]` lines. No claim is made without a run.
 */
const url = process.env.INVENTORY_PERF_DATABASE_URL;
const canRun = Boolean(url && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_perf$/.test(url));

let db: Db;
const guard = new ReportGuard();
const say = (text: string) => console.info(`[PF-AG] ${text}`);
const p95 = (values: number[]) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * 0.95) - 1)];

async function measure(name: string, params: Partial<AgingParams>, target: number) {
  const full: AgingParams = { sort: "aging", dir: "desc", page: 1, pageSize: 50, ...params };
  const latencies: number[] = [];
  let total = 0;
  for (let i = 0; i < 22; i += 1) {
    const started = performance.now();
    const page = await runReport(db, guard, { codes: AGING_STOCK_CODES, noJit: true }, (tx) => readAgingRows(tx, { ...full, page: 1 + (i % 3) }));
    if (i >= 2) latencies.push(performance.now() - started); // two warm-up calls
    total = page.total;
  }
  const value = Math.round(p95(latencies));
  say(`${name}: p95 ${value} ms (target <= ${target} ms), total ${total}, ${latencies.length} calls`);
  return value;
}

/** Statements of a migration file (comments dropped, `;` inside `$$` kept). */
function statements(sql: string): string[] {
  const text = sql.split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n");
  const out: string[] = [];
  let current = "";
  let dollar = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith("$$", i)) { dollar = !dollar; current += "$$"; i += 1; continue; }
    if (text[i] === ";" && !dollar) { if (current.trim()) out.push(current.trim()); current = ""; continue; }
    current += text[i];
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

describe.runIf(canRun)("PF-AG aging stock measurements", { timeout: 600_000 }, () => {
  beforeAll(async () => {
    db = createDb(url!, { pool: { max: 3 } });
    const started = performance.now();
    await db.$executeRawUnsafe(`TRUNCATE "inventory"."stock_movement", "inventory"."stock_transfer_line", "inventory"."stock_transfer", "inventory"."merge_split_result", "inventory"."merge_split_source", "inventory"."merge_split", "inventory"."sale_line", "inventory"."sale", "inventory"."stock" CASCADE`);
    // 50,000 ACTIVE stocks: every 5th unpriced (10,000 rows over 5,000 stones), 1/4 per piece, starts over 900 days.
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."stock" ("id", "stock_id", "load_id", "status", "location", "stone_code", "stone", "lot", "price_unit", "pcs", "weight_ct", "on_hand_pcs", "on_hand_weight_ct",
        "unit_cost_base", "cost_amount_base", "stock_price", "sale_price", "currency_code", "vendor_id", "vendor_name_snapshot", "ref_doc_date", "ref_doc_no", "aging_start_date", "aging_start_kind")
      SELECT gen_random_uuid(), 'A' || lpad(g::text, 9, '0'), gen_random_uuid(), 'ACTIVE', 'Safe ' || (g % 5),
        CASE WHEN g % 5 = 0 THEN 'UP' || ((g / 5) % 5000) ELSE 'PF' || (g % 20000) END, 'Sapphire', 'L' || (g % 7), CASE WHEN g % 4 = 0 THEN 'PER_PCS' ELSE 'PER_CT' END,
        2, 1.000, 2, 1.000, 10, 10, 0, CASE WHEN g % 5 = 0 THEN 0 ELSE 100 + (g % 900) END, 'THB', gen_random_uuid(), 'Vendor ' || (g % 40),
        DATE '2024-01-01' + (g % 900), 'LS-' || (g % 1000), DATE '2024-01-01' + (g % 900), 'LOAD'
      FROM generate_series(1, 50000) g`);
    // 20,000 approved Sales x 10 lines = 200,000 lines; lines 1..5,000 of the stones without a Price list.
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."sale" ("id", "numbering_id", "running_no", "doc_no", "status", "provisional", "doc_date", "due_date", "customer_id", "customer_code_snapshot", "customer_name_snapshot",
        "currency_code", "exchange_rate", "subtotal", "discount_amount", "price_before_tax", "tax_amount", "charges_amount", "labor_amount", "grand_total", "line_count", "total_pcs", "total_weight_ct", "created_by", "updated_by")
      SELECT gen_random_uuid(), NULL, 900000 + g, 'PF-SL-' || g, 'APPROVED', false, DATE '2025-01-01' + (g % 600), DATE '2025-01-01' + (g % 600), gen_random_uuid(), 'C', 'Customer',
        'THB', NULL, 0, 0, 0, 0, 0, 0, 0, 10, 10, 10, 'perf', 'perf' FROM generate_series(1, 20000) g`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."sale_line" ("id", "sale_id", "position", "source", "memo_stock_id", "stock_id", "stone_code", "stone", "price_unit", "pcs", "weight_ct", "cap_pcs", "cap_weight_ct", "unit_price", "amount")
      SELECT gen_random_uuid(), s."id", k, 'STOCK', gen_random_uuid(), '', CASE WHEN (s."running_no" * 10 + k) % 2 = 0 THEN 'UP' || ((s."running_no" * 10 + k) % 5000) ELSE 'PF' || ((s."running_no" * 10 + k) % 20000) END,
        'Sapphire', 'PER_CT', 1, 1.000, 1, 1.000, 500, 1
      FROM "inventory"."sale" s CROSS JOIN generate_series(1, 10) k`);
    // 5,000 transfer lines (one per document) whose new rows are stocks 1..5,000; 2,000 applied Splits whose results are stocks 5,001..7,000.
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."stock_transfer" ("id", "running_no", "doc_no", "doc_date", "status", "created_by", "updated_by", "applied_at")
      SELECT gen_random_uuid(), 900000 + g, 'PF-ST-' || g, DATE '2026-01-01' + (g % 300), 'APPROVED', 'perf', 'perf', now() FROM generate_series(1, 5000) g`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."stock_transfer_line" ("id", "transfer_id", "position", "from_stock_uuid", "from_location", "on_hand_pcs", "on_hand_weight_ct", "to_location", "pcs", "weight_ct", "new_stock_uuid", "applied_from_version")
      SELECT gen_random_uuid(), t."id", 1, src."id", src."location", 2, 1, s."location", 1, 0.5, s."id", 1
      FROM "inventory"."stock_transfer" t
      JOIN "inventory"."stock" s ON s."stock_id" = 'A' || lpad((t."running_no" - 900000)::text, 9, '0')
      JOIN "inventory"."stock" src ON src."stock_id" = 'A' || lpad((t."running_no" - 900000 + 10001)::text, 9, '0')`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."merge_split" ("id", "running_no", "doc_no", "doc_date", "mode", "status", "created_by", "updated_by", "applied_at")
      SELECT gen_random_uuid(), 900000 + g, 'PF-MS-' || g, DATE '2026-02-01' + (g % 200), 'SPLIT', 'APPROVED', 'perf', 'perf', now() - (2000 - g) * interval '1 minute' FROM generate_series(1, 2000) g`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."merge_split_source" ("id", "merge_split_id", "position", "client_key", "stock_uuid", "stock_id", "avail_pcs", "avail_weight_ct", "price_unit")
      SELECT gen_random_uuid(), m."id", 1, 'a', src."id", src."stock_id", 2, 1, 'PER_CT'
      FROM "inventory"."merge_split" m JOIN "inventory"."stock" src ON src."stock_id" = 'A' || lpad((m."running_no" - 900000 + 20001)::text, 9, '0')`);
    await db.$executeRawUnsafe(`
      INSERT INTO "inventory"."merge_split_result" ("id", "merge_split_id", "position", "source_id", "location", "price_unit", "pcs", "weight_ct", "stock_uuid", "stock_id", "applied_version")
      SELECT gen_random_uuid(), m."id", 1, ms."id", r."location", 'PER_CT', 2, 1, r."id", r."stock_id", 1
      FROM "inventory"."merge_split" m JOIN "inventory"."merge_split_source" ms ON ms."merge_split_id" = m."id"
      JOIN "inventory"."stock" r ON r."stock_id" = 'A' || lpad((m."running_no" - 900000 + 5000)::text, 9, '0')`);
    // A result keeps its source's Load date (ADR-0060 merge/split D6), as the writers do.
    await db.$executeRawUnsafe(`
      UPDATE "inventory"."stock" r SET "ref_doc_date" = src."ref_doc_date", "aging_start_date" = src."ref_doc_date"
      FROM "inventory"."merge_split_result" res JOIN "inventory"."merge_split_source" ms ON ms."id" = res."source_id" JOIN "inventory"."stock" src ON src."id" = ms."stock_uuid"
      WHERE r."id" = res."stock_uuid"`);
    for (const table of ["stock", "sale", "sale_line", "stock_transfer_line", "merge_split_result"]) await db.$executeRawUnsafe(`ANALYZE "inventory"."${table}"`);
    say(`seeded in ${Math.round(performance.now() - started)} ms`);
  }, 600_000);

  afterAll(async () => {
    if (db) await db.$disconnect();
  });

  it("PF-AG-01 default sort, PF-AG-02 search, PF-AG-03 amount sort", async () => {
    const pf1 = await measure("PF-AG-01 list default sort, no filter", {}, 300);
    const pf2 = await measure("PF-AG-02 list q = 3-char substring", { q: "F12" }, 400);
    const pf3 = await measure("PF-AG-03 amount sort (5,000 distinct unpriced stones, 200,000 sale lines)", { sort: "amount", dir: "desc" }, 700);
    expect(pf1 + pf2 + pf3).toBeGreaterThan(0);
  });

  it("PF-AG-04 migration backfill (rollback + migration in one transaction)", async () => {
    const dir = resolve(__dirname, "../../prisma");
    const started = performance.now();
    await db.$transaction(async (tx) => {
      for (const statement of statements(readFileSync(resolve(dir, "rollback/20261201100000_aging_stock.down.sql"), "utf8"))) await tx.$executeRawUnsafe(statement);
      for (const statement of statements(readFileSync(resolve(dir, "migrations/20261201100000_aging_stock/migration.sql"), "utf8"))) await tx.$executeRawUnsafe(statement);
    }, { timeout: 120_000 });
    const ms = Math.round(performance.now() - started);
    const [kinds] = await db.$queryRaw<{ transfer: number; ms: number }[]>`
      SELECT (count(*) FILTER (WHERE "aging_start_kind" = 'TRANSFER'))::int AS "transfer", (count(*) FILTER (WHERE "aging_start_kind" = 'MERGE_SPLIT'))::int AS "ms" FROM "inventory"."stock"`;
    say(`PF-AG-04 backfill 50,000 stocks / 2,000 Merge/Split / 5,000 transfer lines: ${ms} ms (target <= 30000 ms); TRANSFER ${kinds.transfer}, MERGE_SPLIT ${kinds.ms}`);
    expect(kinds.transfer).toBeGreaterThan(0);
  });
});
