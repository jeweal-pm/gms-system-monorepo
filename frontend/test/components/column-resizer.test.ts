import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ColumnResizer, MIN_RESIZE_WIDTH } from "@/components/ui/column-resizer";
import { SortTh } from "@/features/stock-card/components/parts";

/** Owner 2026-12-14: every outstanding report can resize its columns. */
describe("ColumnResizer", () => {
  it("is a keyboard-focusable vertical separator on the header's right edge", () => {
    const html = renderToStaticMarkup(createElement(ColumnResizer, { label: "Amount" }));
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-label="Resize Amount column"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain("cursor-col-resize");
    expect(MIN_RESIZE_WIDTH).toBe(56);
  });

  it("SortTh gets the handle (and a relative cell) only when resizable", () => {
    const sort = { key: "a", dir: "asc" as const };
    const on = renderToStaticMarkup(createElement("table", null, createElement("thead", null, createElement("tr", null, createElement(SortTh, { label: "Amount", sortKey: "a", sort, onSort: () => {}, resizable: true })))));
    const off = renderToStaticMarkup(createElement("table", null, createElement("thead", null, createElement("tr", null, createElement(SortTh, { label: "Amount", sortKey: "a", sort, onSort: () => {} })))));
    expect(on).toContain("data-column-resizer");
    expect(on).toMatch(/<th[^>]*class="[^"]*relative/);
    expect(off).not.toContain("data-column-resizer");
  });

  it("O/S Payable and O/S Receivable make every sortable column resizable and remount when columns change", () => {
    for (const file of ["src/features/os-payable/components/os-payable-table.tsx", "src/features/os-receivable/components/os-receivable-table.tsx"]) {
      const src = readFileSync(file, "utf8");
      const head = src.slice(src.indexOf("<thead"), src.indexOf("</thead>"));
      expect(head.match(/<SortTh resizable /g), file).toHaveLength(8);
      expect(head).not.toMatch(/<SortTh label=/);
      expect(src).toContain("<table key={JSON.stringify(prefs)} aria-label=");
    }
    expect(readFileSync("src/app/globals.css", "utf8")).toContain("table[data-resized] :is(th, td) { overflow: hidden; text-overflow: ellipsis; }");
  });
});
