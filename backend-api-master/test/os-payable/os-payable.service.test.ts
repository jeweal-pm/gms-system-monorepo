import { describe, expect, it, vi } from "vitest";
import { ReportGuard } from "../../src/common/report-guard";
import {
  mapOsPayableHistory, mapOsPayableOptions, mapOsPayablePage, osPayableFilter, osPayableHistorySql, osPayableOrderBy, osPayableRowsSql,
  osPayableStatusFilter, OsPayableService, OS_PAYABLE_HISTORY_MAX, type OsPayableDbRow as DbRow,
} from "../../src/os-payable/os-payable.service";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

/** UT-OP-B02 (os-payable SA rev 1 testing.md): pure mappers and the enumerated SQL fragments; the service is one statement per call. */
const P1 = "11111111-1111-4111-8111-111111111111";
const V1 = "33333333-3333-4333-8333-333333333333";

const head = {
  c_not_settled: 3, c_overdue: 1, c_open: 2, c_due7: 1, total: 2, excluded_no_rate: 1,
  t_amount: "35000", t_paid: "14000", t_pending: "3500.5", t_balance: "21000", as_of: "2026-12-03", company: "THB",
};
const pageRow = (patch: Partial<DbRow> = {}): DbRow => ({
  ...head, purchase_id: P1, doc_no: "PU2612-0004", doc_date: "2026-12-01", due_date: "2026-12-31", ref: null, overdue_days: -28,
  vendor_id: V1, vendor_code_snapshot: "V001", vendor_name_snapshot: "Bangkok Gems", line_count: 3, currency_code: "USD",
  rate: "35.000000", amount_doc: "1000.00", paid_doc: "400.00", pending_doc: "100.00", balance_doc: "600.00",
  amount: "35000.00", balance: "21000.00", paid: "14000.00", pending: "3500.00",
  first_stone_code: "RB-OV-1", extra_stone_codes: 1, payable_count: 2, ...patch,
});

describe("UT-OP-B02 mappers", () => {
  it("maps a row to the contract (2 dp money, 6 dp rate, signed overdueDays, status, no syncPending)", () => {
    const page = mapOsPayablePage([pageRow({ rate: "35", amount: "35000" })], { page: 1, pageSize: 25 });
    expect(page.items).toEqual([{
      purchaseId: P1, docNo: "PU2612-0004", docDate: "2026-12-01", dueDate: "2026-12-31", ref: "", overdueDays: -28, status: "OPEN",
      vendorId: V1, vendorCode: "V001", vendorName: "Bangkok Gems", lineCount: 3, firstStoneCode: "RB-OV-1", extraStoneCodes: 1,
      currency: "USD", rate: "35.000000", amountDoc: "1000.00", paidDoc: "400.00", pendingDoc: "100.00", balanceDoc: "600.00",
      amount: "35000.00", balance: "21000.00", paid: "14000.00", pending: "3500.00", payableCount: 2,
    }]);
    expect(page.items[0]).not.toHaveProperty("syncPending");
    expect(page.summary).toEqual({
      asOf: "2026-12-03", companyCurrency: "THB", counts: { notSettled: 3, overdue: 1, open: 2, dueIn7Days: 1 },
      totals: { amount: "35000.00", paid: "14000.00", pending: "3500.50", balance: "21000.00" }, excludedNoRate: 1,
    });
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 25 });
  });

  it("overdue > 0 → OVERDUE, 0 → OPEN; no rate → company values null; char(3) currency trimmed", () => {
    const [overdue, today] = mapOsPayablePage([
      pageRow({ overdue_days: 1, rate: null, amount: null, balance: null, paid: null, pending: null, currency_code: "EUR" }),
      pageRow({ overdue_days: 0, currency_code: "THB", first_stone_code: null, extra_stone_codes: null, payable_count: null }),
    ], { page: 1, pageSize: 25 }).items;
    expect(overdue).toMatchObject({ status: "OVERDUE", overdueDays: 1, rate: null, amount: null, balance: null, paid: null, pending: null });
    expect(today).toMatchObject({ status: "OPEN", overdueDays: 0, currency: "THB", firstStoneCode: "", extraStoneCodes: 0, payableCount: 0 });
  });

  it("an empty page (or a page past the end) keeps the real total and summary", () => {
    const empty = mapOsPayablePage([{ ...pageRow(), purchase_id: null }], { page: 9, pageSize: 10 });
    expect(empty).toMatchObject({ items: [], total: 2, page: 9, pageSize: 10, summary: { companyCurrency: "THB", counts: { notSettled: 3 } } });
    expect(mapOsPayablePage([], { page: 1, pageSize: 25 })).toMatchObject({ items: [], total: 0, summary: { companyCurrency: null, totals: { amount: "0.00" } } });
  });

  it("history: groups per Purchase in row order, keeps Purchases without payables, truncates at 100", () => {
    const line = (purchase: string, n: number) => ({
      purchase_id: purchase, ord: 1, payable_id: `p-${n}`, doc_no: `PY${n}`, doc_date: "2026-12-01", status: "APPROVED" as const,
      paid_amount: "10", paid_amount_doc: "0.285714", remark: null,
    });
    const many = Array.from({ length: OS_PAYABLE_HISTORY_MAX + 1 }, (_, n) => line("A", n));
    const result = mapOsPayableHistory([
      ...many,
      { purchase_id: "B", ord: 2, payable_id: null, doc_no: "", doc_date: "", status: "APPROVED", paid_amount: "", paid_amount_doc: "", remark: null },
    ]);
    expect(result.items.map((item) => [item.purchaseId, item.payables.length, item.truncated])).toEqual([["A", 100, true], ["B", 0, false]]);
    expect(result.items[0].payables[0]).toEqual({ payableId: "p-0", docNo: "PY0", docDate: "2026-12-01", status: "APPROVED", paidAmount: "10.00", paidAmountDoc: "0.29", remark: "" });
  });

  it("options: company currency from the one row; vendors without NULL padding", () => {
    expect(mapOsPayableOptions([{ company: "THB", id: null, code: null, name: null }])).toEqual({ companyCurrency: "THB", vendors: [] });
    expect(mapOsPayableOptions([{ company: null, id: V1, code: "V001", name: "Bangkok Gems" }])).toEqual({ companyCurrency: null, vendors: [{ id: V1, code: "V001", name: "Bangkok Gems" }] });
  });
});

describe("UT-OP-B02 SQL fragments", () => {
  it("orders by an enumerated key, doc_no, id in one direction; company values NULLS LAST", () => {
    expect(osPayableOrderBy("dueDate", "asc")).toBe('"due_date" ASC, "doc_no" ASC, "id" ASC');
    expect(osPayableOrderBy("docNo", "desc")).toBe('"doc_no" DESC, "id" DESC');
    expect(osPayableOrderBy("vendor", "asc", "x.")).toBe('x."vendor_name_snapshot" ASC, x."doc_no" ASC, x."id" ASC');
    expect(osPayableOrderBy("balance", "desc")).toBe('"balance" DESC NULLS LAST, "doc_no" DESC, "id" DESC');
    expect(osPayableOrderBy("paid", "asc")).toContain('"paid" ASC NULLS LAST');
  });

  it("status filters", () => {
    expect(osPayableStatusFilter("notSettled")).toBe("true");
    expect(osPayableStatusFilter("overdue")).toBe('"overdue_days" > 0');
    expect(osPayableStatusFilter("open")).toBe('"overdue_days" <= 0');
    expect(osPayableStatusFilter("dueIn7Days")).toBe('"overdue_days" BETWEEN -7 AND 0');
  });

  it("binds q (LIKE-escaped), vendor ids and dates; never inlines them", () => {
    const filter = osPayableFilter({ q: "50%_\\", vendorIds: [V1], from: "2026-01-01", to: "2026-12-31" });
    expect(filter.values).toEqual(["%50\\%\\_\\\\%", "%50\\%\\_\\\\%", "%50\\%\\_\\\\%", "%50\\%\\_\\\\%", "%50\\%\\_\\\\%", [V1], "2026-01-01", "2026-12-31"]);
    expect(filter.sql).toContain('"stone_code_snapshot" ILIKE');
    expect(filter.sql).not.toContain("50%");
    expect(osPayableFilter({}).sql).toBe("");
    const rows = osPayableRowsSql({ status: "overdue", sort: "amount", dir: "desc", page: 3, pageSize: 10, q: "x" });
    expect(rows.sql).toContain(`p."paid_amount" < p."grand_total"`);
    expect(rows.sql).toContain('"company_profile"');
    expect(rows.values.slice(-2)).toEqual([10, 20]);
    expect(osPayableHistorySql([P1]).values).toEqual([[P1], 101]);
  });
});

describe("UT-OP-B02 service: one statement per call inside runReport", () => {
  function fakeDb(rows: unknown[]) {
    const statements: string[] = [];
    const tx = { $queryRaw: vi.fn(async (sql: { sql?: string } | readonly string[]) => {
      const text = Array.isArray(sql) ? sql.join("?") : (sql as { sql?: string }).sql ?? "";
      statements.push(text);
      return text.includes("set_config") ? [{}] : rows;
    }) };
    const db = { $transaction: vi.fn(async (work: (client: unknown) => Promise<unknown>) => work(tx)) };
    return { db, statements };
  }

  it("rows / payables / options: set_config first, then exactly one data statement", async () => {
    for (const [call, rows] of [
      [(service: InstanceType<typeof OsPayableService>) => service.rows({ status: "notSettled", sort: "dueDate", dir: "asc", page: 1, pageSize: 50 }), [pageRow(), pageRow()]],
      [(service: InstanceType<typeof OsPayableService>) => service.payables({ purchaseIds: [P1] }), []],
      [(service: InstanceType<typeof OsPayableService>) => service.options(), [{ company: "THB", id: null, code: null, name: null }]],
    ] as const) {
      const { db, statements } = fakeDb(rows as unknown as unknown[]);
      const service = new OsPayableService({ guard: new ReportGuard(), db: db as never });
      await call(service);
      expect(statements).toHaveLength(2);
      expect(statements[0]).toContain("set_config('statement_timeout'");
      expect(statements[0]).toContain("set_config('jit', 'off', true)");
    }
  });
});
