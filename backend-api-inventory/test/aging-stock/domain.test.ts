import { describe, expect, it } from "vitest";
import { agingRowsQuerySchema } from "../../src/modules/reports/aging-stock/schemas";
import { AGING_STOCK_CODES, ReportGuard, STOCK_CARD_CODES, STOCK_VALUE_CODES, runReport } from "../../src/modules/reports/guard";
import { AGING_SORTS, agingOrderBy, agingRowsSql, mapAgingRow } from "../../src/modules/stock/aging";
import { inheritAging, type ConversionSource, type StockFact } from "../../src/modules/stock/convert";
import { lastSaleJoin } from "../../src/modules/stock/value";
import { AppError } from "../../src/platform/errors";
import type { Db } from "../../src/platform/db";

/** aging-stock SA rev 1 testing.md: UT-AG-S1 (schema), UT-AG-S2 (SQL builders), UT-AG-G1 (shared guard), writer rule (ADR-0061 D3/D5). */
describe("UT-AG-S1 agingRowsQuerySchema", () => {
  const ok = (query: Record<string, string | undefined>) => agingRowsQuerySchema.safeParse(query);
  it("defaults: sort aging desc, page 1, pageSize 25", () => {
    expect(agingRowsQuerySchema.parse({})).toEqual({ q: undefined, location: undefined, from: undefined, to: undefined, sort: "aging", dir: "desc", page: 1, pageSize: 25 });
  });
  it("dir defaults to asc for every other sort; explicit dir wins", () => {
    for (const sort of AGING_SORTS.filter((key) => key !== "aging")) expect(agingRowsQuerySchema.parse({ sort }).dir).toBe("asc");
    expect(agingRowsQuerySchema.parse({ sort: "aging", dir: "asc" }).dir).toBe("asc");
    expect(agingRowsQuerySchema.parse({ sort: "amount", dir: "desc" }).dir).toBe("desc");
  });
  it("rejects unknown sort, dir, pageSize, page > 200, bad dates, from > to, long q / location and unknown keys", () => {
    for (const bad of [{ sort: "price" }, { dir: "up" }, { pageSize: "20" }, { page: "201" }, { page: "0" }, { from: "2026-13-01" }, { q: "x".repeat(101) }, { location: "x".repeat(41) }, { extra: "1" }]) {
      expect(ok(bad).success, JSON.stringify(bad)).toBe(false);
    }
    const range = ok({ from: "2026-02-01", to: "2026-01-01" });
    expect(range.success).toBe(false);
    expect(range.error?.issues[0]).toMatchObject({ path: ["to"] });
  });
  it("accepts every contract value; blank text is absent", () => {
    for (const pageSize of ["10", "25", "50"]) expect(ok({ pageSize }).success).toBe(true);
    expect(agingRowsQuerySchema.parse({ q: "  ", location: "", page: "200", from: "2026-01-01", to: "2026-01-01" })).toMatchObject({ q: undefined, location: undefined, page: 200 });
  });
});

describe("UT-AG-S2 SQL builders", () => {
  it("sort map is enumerated; aging desc = start ASC; amount NULLS LAST both ways; stock_id tie-break", () => {
    expect(agingOrderBy("aging", "desc")).toBe('s."aging_start_date" ASC, s."stock_id" ASC');
    expect(agingOrderBy("aging", "asc")).toBe('s."aging_start_date" DESC, s."stock_id" ASC');
    expect(agingOrderBy("amount", "asc")).toBe('s."amount" ASC NULLS LAST, s."stock_id" ASC');
    expect(agingOrderBy("amount", "desc")).toBe('s."amount" DESC NULLS LAST, s."stock_id" ASC');
    expect(agingOrderBy("stockId", "desc")).toBe('s."stock_id" DESC');
    for (const sort of AGING_SORTS.filter((key) => key !== "stockId")) expect(agingOrderBy(sort, "asc")).toMatch(/s\."stock_id" ASC$/);
  });
  it("binds user values and never inlines them; LIKE metacharacters escaped", () => {
    const sql = agingRowsSql({ q: "a%_\\'; DROP", location: "Vault'", from: "2026-01-01", to: "2026-02-01", sort: "loadNo", dir: "asc", page: 2, pageSize: 10 });
    expect(sql.sql).not.toContain("DROP");
    expect(sql.sql).not.toContain("Vault");
    expect(sql.values).toEqual(expect.arrayContaining(["%a\\%\\_\\\\'; DROP%", "Vault'", "2026-01-01", "2026-02-01", 10, 10]));
    expect(sql.sql).toContain('s."ref_doc_no" ILIKE');
  });
  it("page-first plan for non-amount sorts (probe after LIMIT); amount values the whole set from one latest line per distinct unpriced stone", () => {
    const page = agingRowsSql({ sort: "aging", dir: "desc", page: 1, pageSize: 25 }).sql;
    expect(page.indexOf("LIMIT")).toBeLessThan(page.indexOf('NOT (p."sale_price" > 0)'));
    expect(page).toContain('NOT (p."sale_price" > 0)');
    const amount = agingRowsSql({ sort: "amount", dir: "desc", page: 1, pageSize: 25 }).sql;
    expect(amount).toContain('SELECT DISTINCT ON (sl."item_key")');
    expect(amount.indexOf('sa2."provisional"')).toBeLessThan(amount.indexOf("LIMIT"));
  });
  it("the shared Last sale fragment keeps Stock Value's SQL (refactor without behaviour change)", () => {
    const sql = lastSaleJoin('v."pl_price" IS NULL', 'v."item_key"', 'v."is_pcs"').sql;
    expect(sql).toContain('WHERE v."pl_price" IS NULL AND v."item_key" IS NOT NULL AND sl."item_key" = v."item_key"');
    expect(sql).toContain(`CASE WHEN sl."price_unit" = CASE WHEN v."is_pcs" THEN 'PER_PCS' ELSE 'PER_CT' END THEN sl."unit_price"`);
    expect(sql).toContain('ORDER BY sa2."doc_date" DESC, sa2."created_at" DESC, sl."position" DESC');
  });
  it("mapAgingRow: decimals, restarted flag, NONE without price, priceRef only for LAST_SALE", () => {
    const base = {
      total: 1, as_of: "2026-12-01", stock_uuid: "u", stock_id: "250001", load_id: "l", load_date: "2025-01-10", ref_doc_no: "LS-1", vendor_name_snapshot: "V",
      location: "Vault", lot: "L", stoneCode: "RB", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "",
      aging_start_date: "2026-11-01", aging_start_kind: "TRANSFER" as const, aging_days: 30, bal_p: 2, bal_w: "1.24", price_unit: "PER_CT",
      price_t: "12500.5", source: "LAST_SALE" as const, sale_id: "s", ref_no: "IV-1", ref_date: "2026-10-01", amount_t: "15500.62",
    };
    expect(mapAgingRow(base)).toMatchObject({ agingRestarted: true, balanceWeightCt: "1.240", price: "12500.5000", amount: "15500.62", priceUnit: "CT", priceRef: { docType: "sale", docId: "s", docNo: "IV-1", docDate: "2026-10-01" } });
    expect(mapAgingRow({ ...base, aging_start_kind: "LOAD", price_t: null, amount_t: null, source: "LAST_SALE", price_unit: "PER_PCS", aging_days: -3 }))
      .toMatchObject({ agingRestarted: false, priceSource: "NONE", price: null, amount: null, priceRef: null, priceUnit: "PCS", agingDays: 0 });
  });
});

describe("UT-AG-G1 shared guard", () => {
  it("Aging Stock uses its own codes on the shared instance: with 2 in flight (any reports) the third gets AGING_STOCK_BUSY", async () => {
    expect(AGING_STOCK_CODES).toEqual({ busy: "AGING_STOCK_BUSY", timeout: "AGING_STOCK_TIMEOUT" });
    const guard = new ReportGuard(2, 20);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const first = guard.run(() => hold, STOCK_CARD_CODES.busy);
    const second = guard.run(() => hold, STOCK_VALUE_CODES.busy);
    await expect(guard.run(async () => 1, AGING_STOCK_CODES.busy)).rejects.toMatchObject({ status: 503, code: "AGING_STOCK_BUSY", details: { retryAfterSeconds: 2 } });
    release();
    await Promise.all([first, second]);
  });
  it("a 57014 becomes AGING_STOCK_TIMEOUT", async () => {
    const db = { $transaction: async () => { throw Object.assign(new Error("canceled"), { code: "57014" }); } } as unknown as Db;
    const error = await runReport(db, new ReportGuard(), { codes: AGING_STOCK_CODES }, async () => 1).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 503, code: "AGING_STOCK_TIMEOUT", details: { limitSeconds: 5 } });
  });
});

describe("Merge/Split aging inheritance (ADR-0061 D3/D5, SQ-AG-02)", () => {
  const fact = (id: string, stockId: string, location: string, start: string, kind: StockFact["aging_start_kind"]) => [id, { stock_id: stockId, location, aging_start_date: start, aging_start_kind: kind }] as const;
  const facts = new Map([fact("a", "S1", "Vault", "2025-01-10", "LOAD"), fact("b", "S2", " vault ", "2026-11-20", "MERGE_SPLIT"), fact("c", "S3", "Showroom", "2026-11-01", "TRANSFER")]);
  const src = (sourceId: string, stockUuid: string): ConversionSource => ({ sourceId, key: sourceId, stockUuid, availPcs: 1, availWeightCt: "1" });
  it("Split at the same location inherits the source start and kind; elsewhere restarts (null)", () => {
    expect(inheritAging("SPLIT", [src("x", "c")], facts, { sourceId: "x", location: "SHOWROOM " })).toEqual({ date: "2026-11-01", kind: "TRANSFER" });
    expect(inheritAging("SPLIT", [src("x", "c")], facts, { sourceId: "x", location: "Vault" })).toBeNull();
  });
  it("Merge inherits the earliest same-location start; a new location restarts", () => {
    const sources = [src("1", "a"), src("2", "b"), src("3", "c")];
    expect(inheritAging("MERGE", sources, facts, { sourceId: null, location: "Vault" })).toEqual({ date: "2025-01-10", kind: "LOAD" });
    expect(inheritAging("MERGE", sources, facts, { sourceId: null, location: "Showroom" })).toEqual({ date: "2026-11-01", kind: "TRANSFER" });
    expect(inheritAging("MERGE", sources, facts, { sourceId: null, location: "Office" })).toBeNull();
  });
});
