import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { comparePickerValues, nextPickerSort, PickerGroupSubTh, PickerTh, sortPickerRows } from "@/features/trade-document/picker-ui";

/** Owner 2026-12-07: every sort in the item-picker modals works (rows loaded so far, asc → desc → list order). */
describe("UT-PICKER-SORT", () => {
  type Row = { lot: string; pcs: number | null };
  const rows: Row[] = [
    { lot: "LOT-10", pcs: 5 },
    { lot: "lot-2", pcs: null },
    { lot: "LOT-1", pcs: 12 },
    { lot: "", pcs: 3 },
  ];
  const accessors = { lot: (row: Row) => row.lot, pcs: (row: Row) => row.pcs };

  it("text sorts naturally and case-insensitively; numbers by value; blanks last both ways", () => {
    expect(sortPickerRows(rows, { key: "lot", dir: "asc" }, accessors).map((row) => row.lot)).toEqual(["LOT-1", "lot-2", "LOT-10", ""]);
    expect(sortPickerRows(rows, { key: "lot", dir: "desc" }, accessors).map((row) => row.lot)).toEqual(["LOT-10", "lot-2", "LOT-1", ""]);
    expect(sortPickerRows(rows, { key: "pcs", dir: "asc" }, accessors).map((row) => row.pcs)).toEqual([3, 5, 12, null]);
    expect(sortPickerRows(rows, { key: "pcs", dir: "desc" }, accessors).map((row) => row.pcs)).toEqual([12, 5, 3, null]);
    expect(comparePickerValues(2, 10)).toBeLessThan(0);
  });

  it("no sort (or an unknown column) keeps the list's own order and never mutates the input", () => {
    expect(sortPickerRows(rows, null, accessors)).toEqual(rows);
    expect(sortPickerRows(rows, { key: "nope", dir: "asc" }, accessors)).toEqual(rows);
    sortPickerRows(rows, { key: "lot", dir: "asc" }, accessors);
    expect(rows[0]!.lot).toBe("LOT-10");
  });

  it("a click cycles asc → desc → off; another column starts at asc", () => {
    expect(nextPickerSort(null, "lot")).toEqual({ key: "lot", dir: "asc" });
    expect(nextPickerSort({ key: "lot", dir: "asc" }, "lot")).toEqual({ key: "lot", dir: "desc" });
    expect(nextPickerSort({ key: "lot", dir: "desc" }, "lot")).toBeNull();
    expect(nextPickerSort({ key: "lot", dir: "desc" }, "pcs")).toEqual({ key: "pcs", dir: "asc" });
  });

  it("a sortable header is a button with aria-sort and the direction lit", () => {
    const table = (cell: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement("table", null, createElement("thead", null, createElement("tr", null, cell))));
    const off = table(createElement(PickerTh, { title: "Lot", sub: "Stone Code", sort: { onSort: () => undefined } }));
    expect(off).toContain('aria-sort="none"');
    expect(off).toContain('aria-label="Sort by Lot"');
    const asc = table(createElement(PickerTh, { title: "Pcs", right: true, sort: { direction: "asc", onSort: () => undefined } }));
    expect(asc).toContain('aria-sort="ascending"');
    expect(asc).toMatch(/<path d="M0\.649902 3\.00256[^"]*" class="stroke-gms-primary"/);
    const sub = table(createElement(PickerGroupSubTh, { title: "Weight", tone: "orange", sort: { direction: "desc", onSort: () => undefined } }));
    expect(sub).toContain('aria-sort="descending"');
    expect(sub).toContain('aria-label="Sort by Weight"');
  });

  it("every picker header in the modals is wired to a sort", () => {
    const files = [
      "src/features/trade-document/memo-stock-modal.tsx",
      "src/features/memo-out-return/components/MemoOutstandingModal.tsx",
      "src/features/load-to-stock/components/purchase-line-picker.tsx",
      "src/features/merge-split/components/own-stock-picker.tsx",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const headers = source.match(/<Picker(Group)?(Sub)?Th(?! title="(Pending|Outstanding)")[^>]*\/>/g) ?? [];
      const unsorted = headers.filter((tag) => !tag.includes("PickerGroupTh") && !tag.includes("sort={sortProps("));
      expect(unsorted, file).toEqual([]);
    }
    for (const file of ["src/features/purchase/components/purchase-pickers.tsx", "src/features/sale/components/sale-pickers.tsx"]) {
      const source = readFileSync(file, "utf8");
      const columnLines = source.split("\n").filter((line) => /^\s*\{ title: /.test(line));
      expect(columnLines.length, file).toBeGreaterThan(0);
      expect(columnLines.filter((line) => !line.includes("sortValue")), file).toEqual([]);
    }
  });
});
