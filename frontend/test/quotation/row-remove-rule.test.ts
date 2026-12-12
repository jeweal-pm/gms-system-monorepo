import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_EMPTY_ROWS, keepsRowOnRemove } from "@/features/quotation/lib/defaults";

const read = (path: string) => readFileSync(path, "utf8");

describe("item table row removal", () => {
  it("rows 1-5 are kept (cleared), row 6+ is deleted", () => {
    expect(DEFAULT_EMPTY_ROWS).toBe(5);
    for (const index of [0, 1, 2, 3, 4]) expect(keepsRowOnRemove(index)).toBe(true);
    for (const index of [5, 6, 20]) expect(keepsRowOnRemove(index)).toBe(false);
  });

  it.each([
    "src/features/quotation/components/QuotationForm.tsx",
    "src/features/memo-receive/components/MemoReceiveForm.tsx",
    "src/features/purchase-order/components/PurchaseOrderForm.tsx",
    "src/features/trade-document/document-form.tsx",
  ])("%s clears kept rows instead of removing them", (path) => {
    const source = read(path).replace(/\r\n/g, "\n");
    const body = source.slice(source.indexOf("const removeRow = (index: number) => {"));
    const keep = body.indexOf("if (keepsRowOnRemove(index)) {");
    expect(keep).toBeGreaterThan(-1);
    expect(keep).toBeLessThan(body.indexOf("lineArray.remove(index)"));
    expect(body.slice(keep, body.indexOf("lineArray.remove(index)"))).toMatch(/lineArray\.update\(index, emptyLine\(\)( as never)?\);\n\s+return;/);
  });
});
