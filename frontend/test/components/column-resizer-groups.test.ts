import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Owner 2026-12-18: Stock Movement (Stock Card / Stock Value) and Aging Stock resize their columns like the other reports. */
describe("report column resizing on two-row headers", () => {
  it("the resizer measures one-column header cells into a generated <colgroup> (group headers follow)", () => {
    const source = readFileSync("src/components/ui/column-resizer.tsx", "utf8");
    expect(source).toContain('.filter((cell) => cell.colSpan === 1)');
    expect(source).toContain('colgroup.dataset.resizeCols = "";');
    expect(source).toContain('table.style.tableLayout = "fixed";');
    expect(source).toContain('table.querySelector(":scope > colgroup[data-resize-cols]")?.remove();');
    // Owner 2026-12-18: never shorter than the card — the last column takes the room that is left.
    expect(source).toContain("const slack = Math.max(0, room - total);");
    expect(source).toContain("index === state.wanted.length - 1 ? slack : 0");
    expect(source).toContain("new ResizeObserver(() => apply(table))");
  });

  it("every sortable header (tall and group sub cells) of the five tables is resizable", () => {
    for (const file of [
      "src/features/stock-card/components/stock-card-table.tsx",
      "src/features/stock-card/components/stock-card-transactions-table.tsx",
      "src/features/stock-value/components/stock-value-table.tsx",
      "src/features/stock-value/components/stock-value-transactions-table.tsx",
      "src/features/aging-stock/components/aging-stock-table.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      const headers = source.match(/<(SortTh|GroupSortTh)(<\w+>)? /g) ?? [];
      expect(headers.length, file).toBeGreaterThan(0);
      expect(source.match(/<(SortTh|GroupSortTh)(<\w+>)? resizable /g)?.length, file).toBe(headers.length);
    }
    expect(readFileSync("src/features/stock-card/components/parts.tsx", "utf8")).toContain("{resizable && <ColumnResizer label={shown} />}");
  });
});
