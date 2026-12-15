import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_EMPTY_ROWS, refillsRowOnRemove } from "@/features/quotation/lib/defaults";

const read = (path: string) => readFileSync(path, "utf8");

// Owner 2026-12-15: a removed row is deleted and the rows below move up; the table is topped up to five rows.
describe("item table row removal", () => {
  it("a blank row is added back only while the table has five rows or fewer", () => {
    expect(DEFAULT_EMPTY_ROWS).toBe(5);
    for (const count of [1, 2, 5]) expect(refillsRowOnRemove(count)).toBe(true);
    for (const count of [6, 7, 20]) expect(refillsRowOnRemove(count)).toBe(false);
  });

  it.each([
    "src/features/quotation/components/QuotationForm.tsx",
    "src/features/memo-receive/components/MemoReceiveForm.tsx",
    "src/features/purchase-order/components/PurchaseOrderForm.tsx",
    "src/features/trade-document/document-form.tsx",
  ])("%s deletes the row, then appends a blank one at the end", (path) => {
    const source = read(path).replace(/\r\n/g, "\n");
    const body = source.slice(source.indexOf("const removeRow = (index: number) => {"));
    expect(body).toContain("const refill = refillsRowOnRemove(lines.length);");
    expect(body).toMatch(/lineArray\.remove\(index\);\n\s+if \(refill\) lineArray\.append\(emptyLine\(\)( as never)?\);/);
    expect(body.slice(0, body.indexOf("lineArray.remove(index)"))).not.toContain("lineArray.update(index");
  });
});
