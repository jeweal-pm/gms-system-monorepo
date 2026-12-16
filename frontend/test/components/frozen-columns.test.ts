import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Owner 2026-12-15: Select all → Remove must not move or resize the item table's columns.
describe("item tables keep their columns when emptied", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("the hook remembers header widths while filled and fixes them once empty", () => {
    const hook = read("src/features/trade-document/use-frozen-columns.ts");
    expect(hook).toContain("table.dataset.columnWidths =");
    expect(hook).toContain('table.style.tableLayout = "fixed";');
    expect(hook).toContain("cell.style.width = `${remembered[index]}px`;");
    // Filled again: the lock is released.
    expect(hook).toContain('table.style.tableLayout = "";');
  });

  it("document item tables use fixed column widths, so long cell text never moves the columns", () => {
    const items = read("src/features/quotation/components/items/ItemTable.tsx");
    expect(items).toContain("table-fixed");
    expect(items).toContain("[&_td:not(:has(input,button))]:overflow-hidden [&_td:not(:has(input,button))]:text-ellipsis [&_td>div]:truncate");
    expect(items).toContain("[scrollbar-gutter:stable]");
    expect(items).not.toContain("useFrozenColumns");
    // With Location shown the widths add up to the table minimum: 44+36+36 + 158+100+120+140+100+56+108+120+140+56 = 1210.
    for (const width of ["w-[158px]", "w-[100px]", "w-[120px]", "w-[140px]", "w-[56px]", "w-[108px]"]) expect(items).toContain(width);
    expect(items).toContain("min-w-[1210px]");
  });

  it("return tables keep the remembered widths once empty", () => {
    const returns = read("src/features/trade-document/return-item-table.tsx");
    expect(returns).toContain("useFrozenColumns(tableRef, filledLines.length === 0);");
    expect(returns).toContain("<table ref={tableRef}");
  });
});
