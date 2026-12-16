import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ITEM_SECTION_HEAD, ITEM_SECTION_TITLE } from "@/features/trade-document/table-row";

// Owner 2026-12-15: the item section heading is identical on every transaction / inventory page (title size and a 36 px
// row height with or without a From Stock / PU button); inventory photo boxes match the transaction one.
describe("item section heading and photo box", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("one heading style", () => {
    expect(ITEM_SECTION_HEAD).toBe("relative mb-4 flex min-h-9 flex-wrap items-center gap-4");
    expect(ITEM_SECTION_TITLE).toBe("text-lg font-medium text-[#1C252E]");
  });

  it.each([
    ["src/features/quotation/components/QuotationForm.tsx", 1],
    ["src/features/memo-receive/components/MemoReceiveForm.tsx", 1],
    ["src/features/purchase-order/components/PurchaseOrderForm.tsx", 1],
    ["src/features/trade-document/document-form.tsx", 1],
    ["src/features/load-to-stock/components/LoadToStockPage.tsx", 2],
    ["src/features/merge-split/components/MergeSplitPage.tsx", 2],
    ["src/features/stock-adjustment/components/StockAdjustmentPage.tsx", 1],
    ["src/features/stock-transfer-location/components/StockTransferLocationPage.tsx", 1],
  ] as const)("%s uses it", (path, count) => {
    const source = read(path);
    expect(source.split("<div className={ITEM_SECTION_HEAD}>").length - 1).toBe(count);
    expect(source.split("<h2 className={ITEM_SECTION_TITLE}>").length - 1).toBe(count);
  });

  it("the Load to Stock / Merge-Split photo box is the transaction box (272 px, 4:3, dashed, 14 px)", () => {
    const box = read("src/features/load-to-stock/components/load-row-panel.tsx");
    expect(box).toContain('className="relative hidden w-[272px] shrink-0 lg:block"');
    expect(box).toContain("rounded-[10px] border border-[#DCE1E2] bg-white p-3");
    expect(box).toContain("aspect-[4/3] w-full flex-col items-center justify-center gap-4 rounded-lg border border-dashed");
    expect(box).not.toContain("w-[200px]");
  });

  it("the Tax % box is wide enough for its digits", () => {
    expect(read("src/features/quotation/components/summary/SummaryValue.tsx")).toContain('<span className="block w-32 shrink-0">');
  });

  it("Stock Transfer Location / Stock Adjustment empty rows are 56 px like the others (8 + 40 + 8)", () => {
    for (const path of ["src/features/stock-transfer-location/components/transfer-table.tsx", "src/features/stock-adjustment/components/adjustment-table.tsx"]) {
      const table = read(path);
      expect(table).toContain('className="block h-10 w-full px-3 text-left text-sm text-[#95A0A9]"');
      expect(table).toContain('<span className="block h-10" />');
      expect(table).not.toContain("block h-14");
    }
  });
});

// Owner 2026-12-16: columns locked to the right have a 1 px #C3CCCC line and a soft shadow on their left edge.
describe("locked column edge", () => {
  it("one shadow for every right-locked column", async () => {
    const { LOCKED_COLUMN_EDGE } = await import("@/features/trade-document/table-row");
    const { readFileSync: read } = await import("node:fs");
    expect(LOCKED_COLUMN_EDGE).toBe("shadow-[inset_1px_0_0_#C3CCCC,-6px_0_8px_-4px_rgb(16_40_40/0.10)]");
    expect(read("src/features/stock-transfer-location/components/transfer-table.tsx", "utf8")).toContain("const LOCK_EDGE = LOCKED_COLUMN_EDGE;");
    const approve = read("src/features/approve-center/components/ApprovalTable.tsx", "utf8");
    expect(approve.match(/LOCKED_COLUMN_EDGE/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
