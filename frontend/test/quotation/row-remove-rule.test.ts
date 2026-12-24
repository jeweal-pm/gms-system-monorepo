import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MIN_ROWS, refillCountAfterRemove, refillsRowOnRemove } from "@/features/quotation/lib/defaults";
import { removeRowsConfirm } from "@/features/quotation/components/use-confirm";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const FORMS = [
  "src/features/quotation/components/QuotationForm.tsx",
  "src/features/memo-receive/components/MemoReceiveForm.tsx",
  "src/features/purchase-order/components/PurchaseOrderForm.tsx",
  "src/features/trade-document/document-form.tsx",
];

// Owner 2026-12-15: a removed row is deleted and the rows below move up.
// Owner 2026-12-24: a row with details asks first; the row is gone for good (no blank row added back), but one row always stays.
describe("item table row removal", () => {
  it("a blank row is added back only when the last row is removed", () => {
    expect(MIN_ROWS).toBe(1);
    expect(refillsRowOnRemove(1)).toBe(true);
    for (const count of [2, 5, 6, 20]) expect(refillsRowOnRemove(count)).toBe(false);
  });

  it("the confirm names the row(s) and is a red Remove; Thai has its own words", () => {
    expect(removeRowsConfirm([3])).toEqual({ title: "Remove row 3?", body: "The row and its details are removed from this document.", cancelLabel: "Cancel", confirmLabel: "Remove", confirmVariant: "danger" });
    expect(removeRowsConfirm([1, 4]).title).toBe("Remove 2 rows?");
    const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
    const th = docTextOf((key, values) => fill(MESSAGES.th.doc[key], values), (key) => MESSAGES.th.nav[key]);
    expect(th("Remove row 3?")).toBe("ลบแถวที่ 3 ใช่ไหม?");
    expect(th("Remove 2 rows?")).toBe("ลบ 2 แถวใช่ไหม?");
    expect(th("The row and its details are removed from this document.")).toBe("แถวนี้และรายละเอียดทั้งหมดจะถูกลบออกจากเอกสาร");
  });

  it.each(FORMS)("%s asks before removing a row with details, then deletes it (blank row only for the last one)", (path) => {
    const source = read(path);
    const body = source.slice(source.indexOf("const removeRow = async (index: number) => {"));
    expect(body).toMatch(/if \(target && isFilledLine\(target\) && !\(await confirm\(removeRowsConfirm\(\[index \+ 1\]\)\)\)\) return;/);
    expect(body).toContain("const refill = refillsRowOnRemove(lines.length);");
    expect(body).toMatch(/lineArray\.remove\(index\);\n\s+if \(refill\) lineArray\.append\(emptyLine\(\)( as never)?\);/);
  });
});

// Owner 2026-12-16: the selection bar Remove follows the same rule and never leaves the table empty.
describe("selection bar bulk remove", () => {
  it("keeps one row when every row is removed, otherwise adds none", () => {
    expect(refillCountAfterRemove(5, 5)).toBe(1);
    expect(refillCountAfterRemove(1, 1)).toBe(1);
    expect(refillCountAfterRemove(4, 1)).toBe(0);
    expect(refillCountAfterRemove(8, 5)).toBe(0);
    expect(refillCountAfterRemove(5, 0)).toBe(0);
  });

  it.each(FORMS)("%s asks when a ticked row has details, then removes and keeps one row", (path) => {
    const source = read(path);
    const body = source.slice(source.indexOf("const removeChecked = async () => {"));
    expect(body).toContain("if (indexes.some((i) => isFilledLine(lines[i] as QuotationLine)) && !(await confirm(removeRowsConfirm(indexes.map((i) => i + 1))))) return;");
    expect(body).toContain("const refill = refillCountAfterRemove(lines.length, indexes.length);");
    expect(body).toMatch(/lineArray\.remove\(indexes\);\n\s+for \(let i = 0; i < refill; i\+\+\) lineArray\.append\(emptyLine\(\)( as never)?\);/);
  });
});
