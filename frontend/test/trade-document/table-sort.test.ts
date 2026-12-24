import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { itemColumns, itemSortAccessors } from "@/features/quotation/components/items/ItemTable";
import { emptyLine } from "@/features/quotation/lib/defaults";
import type { QuotationLine } from "@/features/quotation/schema";
import { loadSortAccessors } from "@/features/load-to-stock/components/cells";
import { sortPickerRows } from "@/features/trade-document/picker-ui";

/** Owner 2026-12-24 ("ปุ่ม sort ไม่สามารถใช้งานได้", item table in documents): the column headers sort the rows on screen. */

const line = (patch: Partial<QuotationLine>): QuotationLine => ({ ...emptyLine(), ...patch });
const entries = (lines: QuotationLine[]) => lines.map((value, index) => ({ line: value, index }));
const order = (rows: { index: number }[]) => rows.map((row) => row.index);
const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("document item table sort", () => {
  const columns = itemColumns(true);
  const accessors = itemSortAccessors(columns);
  const rows = entries([line({ stoneCode: "B", pcs: "10", weightCt: "2", unitPrice: "5" }), emptyLine(), line({ stoneCode: "A", pcs: "2", weightCt: "1.5", unitPrice: "50" }), line({ stoneCode: "C", pcs: "9", weightCt: "3", unitPrice: "1" })]);

  it("every column sorts; numbers by value, text naturally; empty rows stay last both ways", () => {
    expect(columns.every((column) => typeof column.sort === "function")).toBe(true);
    expect(order(sortPickerRows(rows, { key: "Stone Code", dir: "asc" }, accessors))).toEqual([2, 0, 3, 1]);
    expect(order(sortPickerRows(rows, { key: "Stone Code", dir: "desc" }, accessors))).toEqual([3, 0, 2, 1]);
    expect(order(sortPickerRows(rows, { key: "Pcs", dir: "asc" }, accessors))).toEqual([2, 3, 0, 1]);
    expect(order(sortPickerRows(rows, { key: "Amount", dir: "desc" }, accessors))).toEqual([2, 0, 3, 1]);
  });

  it("no sort keeps the document order; the table renders sort buttons, not the old static icon", () => {
    expect(order(sortPickerRows(rows, null, accessors))).toEqual([0, 1, 2, 3]);
    for (const file of ["src/features/quotation/components/items/ItemTable.tsx", "src/features/trade-document/return-item-table.tsx", "src/features/load-to-stock/components/cells.tsx"]) {
      const text = src(file);
      expect(text).not.toContain("ChevronsUpDown");
      expect(text).toContain("SortIcon");
      expect(text).toContain("Sort by");
    }
  });

  it("Load to Stock rows sort by the same columns", () => {
    const attrs = { stoneCodeId: null, stoneCode: "", stone: "", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "", cerType: "", cerNo: "" };
    const load = [
      { attrs: { ...attrs, stoneCode: "Z" }, location: "B", pcs: "3", weightCt: "1", price: "10", amount: "30" },
      { attrs: { ...attrs, stoneCode: "Y" }, location: "A", pcs: "1", weightCt: "4", price: "5", amount: "5" },
    ].map((row, index) => ({ row, index }));
    const sort = loadSortAccessors<(typeof load)[number]>(({ row }) => row);
    expect(order(sortPickerRows(load, { key: "Stone Code", dir: "asc" }, sort))).toEqual([1, 0]);
    expect(order(sortPickerRows(load, { key: "Amount", dir: "desc" }, sort))).toEqual([0, 1]);
    expect(order(sortPickerRows(load, { key: "Location", dir: "asc" }, sort))).toEqual([1, 0]);
  });
});

describe("read-only Exchange Rate and picker Weight label", () => {
  it("the Exchange Rate box cannot be clicked into (owner 2026-12-24: grey and not editable, but it took a click)", () => {
    for (const file of ["src/features/trade-document/vendor-info-form.tsx", "src/features/quotation/components/info/QuotationInfoForm.tsx", "src/features/memo-receive/components/MemoReceiveInfoForm.tsx"]) {
      expect(src(file)).toMatch(/readOnly tabIndex=\{-1\} aria-readonly className="pointer-events-none select-none caret-transparent" placeholder="Exchange Rate"/);
    }
  });

  it("the From Stock / Memo Stock pickers say Weight (Cts)", () => {
    const modal = src("src/features/trade-document/memo-stock-modal.tsx");
    expect(modal).toContain('title="Weight (Cts)"');
    expect(modal).not.toContain('title="Weight (cts)"');
    expect(src("src/features/sale/components/sale-pickers.tsx")).toContain('sub: "Cts"');
  });
});
