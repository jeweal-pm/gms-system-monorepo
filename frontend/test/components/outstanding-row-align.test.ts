import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportSelect } from "@/components/ui/report-select";
import { pickerCell, pickerCheckCell, pickerIndexCell } from "@/features/trade-document/picker-ui";

// Owner 2026-12-14: report / outstanding rows centre every cell vertically (equal space above and below).
const REPORT_TABLES = [
  "src/features/os-payable/components/os-payable-table.tsx",
  "src/features/os-payable/components/payable-rows.tsx",
  "src/features/os-receivable/components/os-receivable-table.tsx",
  "src/features/os-receivable/components/receivable-rows.tsx",
  "src/features/memo-outstanding-vendor/components/outstanding-table.tsx",
  "src/features/stock-value/components/stock-value-table.tsx",
  "src/features/aging-stock/components/aging-stock-table.tsx",
  "src/features/stock-card/components/stock-card-table.tsx",
  "src/features/trade-document/picker-ui.tsx",
];

describe.each(REPORT_TABLES)("%s", (file) => {
  it("has no top-aligned cells", () => {
    const source = readFileSync(file, "utf8");
    expect(source).not.toContain("align-top");
    expect(source).not.toContain("py-[18px]");
  });
});

describe("report row cells", () => {
  it("O/S tables: text, number, expand, checkbox, # and document cells are vertically centred", () => {
    for (const file of ["src/features/os-payable/components/os-payable-table.tsx", "src/features/os-receivable/components/os-receivable-table.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain('const cell = "px-3 py-2.5 align-middle";');
      expect(source).toContain('const numCell = "px-3 py-2.5 text-right align-middle tabular-nums whitespace-nowrap";');
      expect(source).toContain('<td className="w-10 px-1.5 py-2.5 align-middle">');
      expect(source).toContain('<td className="w-12 px-3 py-2.5 align-middle leading-none">');
    }
  });
  it("shared picker / report cells (Stock Card, Stock Value, Aging, pickers) are centred", () => {
    expect(pickerCell).toBe("px-3 py-2 align-middle");
    expect(pickerCheckCell).toBe("w-14 px-4 py-2 align-middle leading-none");
    expect(pickerIndexCell).toBe("w-8 py-2 align-middle text-gms-text-muted");
  });
});

describe("report dropdowns (Status, Location)", () => {
  it("36 px, padding 8, own 16 px chevron 8 from the right, no browser arrow; tinted when applied", () => {
    const html = renderToStaticMarkup(createElement(ReportSelect, { "aria-label": "Status", value: "a", onChange: () => {}, active: true }, createElement("option", { value: "a" }, "A")));
    expect(html).toContain("h-9 max-w-[220px] cursor-pointer appearance-none");
    expect(html).toContain("pr-8 pl-2 text-sm");
    expect(html).toContain("text-gms-primary");
    expect(html).toContain("absolute top-1/2 right-2 -translate-y-1/2");
  });
  it("is used by O/S Status and the Stock Card / Stock Value / Aging Location filter", () => {
    for (const file of ["src/features/os-payable/components/filters.tsx", "src/features/os-receivable/components/filters.tsx"]) expect(readFileSync(file, "utf8"), file).toContain('<ReportSelect aria-label={tx("Status")}');
    expect(readFileSync("src/features/stock-card/components/parts.tsx", "utf8")).toContain('<ReportSelect aria-label={tx("Location")}');
  });
});

describe("outstanding sticky header (owner 2026-12-14)", () => {
  it("header cells are painted and their divider lines are shadows, so they stay with the sticky header when rows scroll", () => {
    const src = readFileSync("src/features/memo-outstanding-vendor/components/outstanding-table.tsx", "utf8");
    const head = src.slice(src.indexOf("<thead"), src.indexOf("</thead>"));
    expect(head).toContain('className={cx("relative", headCell, headBg, "gms-th-start text-center")}');
    expect(head).toContain('className={cx("relative", headCell, headBg, "gms-th-start text-right")}');
    expect(head).toContain('className={cx("relative gms-th-start px-3 py-2');
    expect(head).not.toContain("border-l");
    expect(head).not.toContain("border-b");
    expect(src).toContain('const stickyTh = frozen.map((c) => cx(c, "z-[3]"));'); // owner 2026-12-17: edge via gms-lock-start
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(".gms-head th.gms-th-start { --gms-th-start: inset 1px 0 0 #E9EDED; }");
    expect(css).toContain(".gms-head > tr:not(:last-child) > th:not([rowspan]) { --gms-th-bottom: inset 0 -1px 0 #E9EDED; }");
    expect(css).toContain("--gms-th-drop: 0 4px 6px -4px rgb(28 37 46 / 0.14);");
  });
});
