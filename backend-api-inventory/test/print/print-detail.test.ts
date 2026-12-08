import { describe, expect, it } from "vitest";
import { AppError } from "../../src/platform/errors";
import { assemblePrintDetail, lineTotals, PRINT_DETAIL_LINES_MAX, printDetailQuerySchema, settlementLine, stoneLine } from "../../src/platform/print-detail";
import { EXPORT_ROWS_MAX, exportLimit, exportOf, exportPage } from "../../src/platform/report-export";
import { cardsExportQuerySchema, cardsQuerySchema, transactionsExportQuerySchema } from "../../src/modules/reports/stock-card/schemas";
import { valueCardsExportQuerySchema, valueTransactionsExportQuerySchema } from "../../src/modules/reports/stock-value/schemas";
import { agingRowsExportQuerySchema } from "../../src/modules/reports/aging-stock/schemas";
import { osReceivableRowsExportQuerySchema } from "../../src/modules/reports/os-receivable/schemas";

/** export-print SA rev 1 unit tests (inventory): UT-EPS-02 (comma ids), UT-EPS-03 (assembly, normalizer, totals), UT-EPS-04 (export queries). */
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const header = (id: string) => ({ id, docNo: "D", docDate: "2026-12-01", status: "APPROVED" as const, partyName: null, currency: null, createdAt: "x", submittedByName: null, totals: { pcs: null, weightCt: null, amount: null, grandTotal: null } });

describe("UT-EPS-02 print-detail ids query", () => {
  const parse = (ids: string) => printDetailQuerySchema.safeParse({ ids });
  it("comma list, trimmed, 1..100 uuids", () => {
    expect(parse(` ${A} , ${B}`).data).toEqual({ ids: [A, B] });
    expect(parse(Array.from({ length: 100 }, (_, i) => uuid(i)).join(",")).success).toBe(true);
  });
  it.each([
    ["", "required"], [",", "required"], ["nope", "invalid"], [`${A},${A.toUpperCase()}`, "duplicate"],
    [Array.from({ length: 101 }, (_, i) => uuid(i)).join(","), "too_many"],
  ])("refuses %j with %s", (ids, code) => {
    const result = parse(ids);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain(code);
  });
  it("strict: unknown keys and a missing ids are refused", () => {
    expect(printDetailQuerySchema.safeParse({ ids: A, x: "1" }).success).toBe(false);
    expect(printDetailQuerySchema.safeParse({}).success).toBe(false);
  });
});

describe("UT-EPS-03 assembly and normalizer", () => {
  it("ids order, missing ids, line grouping; 2,001 lines -> 422 PRINT_TOO_LARGE {limit 2000}", () => {
    const result = assemblePrintDetail([B, uuid(1), A], [header(A), header(B)], [{ documentId: A, line: stoneLine({ position: 1, side: "SOURCE" }) }, { documentId: A, line: stoneLine({ position: 1, side: "RESULT" }) }]);
    expect(result.documents.map((doc) => doc.id)).toEqual([B, A]);
    expect(result.documents[1].lines.map((line) => line.side)).toEqual(["SOURCE", "RESULT"]);
    expect(result.missingIds).toEqual([uuid(1)]);
    const many = Array.from({ length: PRINT_DETAIL_LINES_MAX + 1 }, (_, i) => ({ documentId: A, line: stoneLine({ position: i }) }));
    try {
      assemblePrintDetail([A], [header(A)], many);
      throw new Error("expected a failure");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ status: 422, code: "PRINT_TOO_LARGE", details: { limit: 2000 } });
    }
  });
  it("settlement lines share the stone line keys; totals sum pcs and 3-dp weight", () => {
    const settle = settlementLine({ position: 1, refDocNo: "SL-1", refCurrency: "USD", exchangeRate: "1.000000", paidAmountDoc: "1.00", paidAmount: "35.00", remark: "" });
    expect(Object.keys(settle).sort()).toEqual(Object.keys(stoneLine({ position: 1 })).sort());
    expect(settle).toMatchObject({ kind: "SETTLEMENT", pcs: null, unitPrice: null });
    expect(lineTotals([stoneLine({ position: 1, pcs: 2, weightCt: "1.125" }), stoneLine({ position: 2, pcs: 3, weightCt: "0.900" })])).toEqual({ pcs: 5, weightCt: "2.025" });
    expect(lineTotals([])).toEqual({ pcs: 0, weightCt: "0.000" });
  });
});

describe("UT-EPS-04 export queries", () => {
  it("limit 1..5,000 (default 5,000), digits only; page / pageSize refused; page queries unchanged", () => {
    expect(exportLimit.parse(undefined)).toBe(EXPORT_ROWS_MAX);
    expect(exportLimit.parse("25")).toBe(25);
    for (const bad of ["0", "5001", "-1", "1.5", "abc"]) expect(exportLimit.safeParse(bad).success).toBe(false);
    for (const schema of [cardsExportQuerySchema, transactionsExportQuerySchema, valueCardsExportQuerySchema, valueTransactionsExportQuerySchema, agingRowsExportQuerySchema, osReceivableRowsExportQuerySchema]) {
      expect(schema.safeParse({}).success).toBe(true);
      expect(schema.safeParse({ page: "1" }).success).toBe(false);
      expect(schema.safeParse({ pageSize: "10" }).success).toBe(false);
      expect(schema.safeParse({ from: "2026-02-01", to: "2026-01-01" }).success).toBe(false);
    }
    expect(agingRowsExportQuerySchema.parse({ limit: "9" })).toMatchObject({ limit: 9, sort: "aging", dir: "desc" });
    expect(osReceivableRowsExportQuerySchema.parse({ sort: "docDate" })).toMatchObject({ limit: 5000, dir: "desc", status: "all" });
    // os-receivable rev 2 (merged from dev 2026-12-08): the export takes the due range, both or neither, like the rows read.
    expect(osReceivableRowsExportQuerySchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })).toMatchObject({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(osReceivableRowsExportQuerySchema.safeParse({ dueFrom: "2026-12-01" }).success).toBe(false);
    expect(cardsQuerySchema.safeParse({ pageSize: "100" }).success).toBe(false);
  });
  it("export result cuts the limit + 1 page", () => {
    expect(exportPage(10)).toEqual({ page: 1, pageSize: 11 });
    expect(exportOf([1, 2, 3], 3, 3)).toEqual({ rows: [1, 2, 3], total: 3, truncated: false });
    expect(exportOf([1, 2, 3], 7, 2)).toEqual({ rows: [1, 2], total: 7, truncated: true });
  });
});
