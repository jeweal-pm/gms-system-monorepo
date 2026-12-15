import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { PrintExcel } from "@/features/memo-outstanding-vendor/components/filter-bar";

/** Owner Figma 2026-12-03: report toolbar details (date range box, calendar before the text, Excel mark). */
describe("UT-RPT-FIGMA report toolbar", () => {
  it("Start → Due is one box; each half has its calendar before the text", () => {
    const markup = renderToStaticMarkup(createElement(ReportDateRange, { label: "Doc date range", from: "", to: "", onFrom: () => {}, onTo: () => {} }));
    expect(markup.match(/role="group"/g)).toHaveLength(1);
    expect(markup.indexOf('aria-label="Open calendar"')).toBeLessThan(markup.indexOf('placeholder="Start"'));
    expect(markup).toContain("data-[active]:border-[#1C252E] data-[active]:bg-[#E3F0F0]");
    expect(markup).not.toContain("pr-10");
  });
  it("placeholders default to Start / Due; O/S reports rename them via props", () => {
    const plain = renderToStaticMarkup(createElement(ReportDateRange, { label: "Doc date range", from: "", to: "", onFrom: () => {}, onTo: () => {} }));
    expect(plain).toContain('placeholder="Due"');
    const due = renderToStaticMarkup(createElement(ReportDateRange, { label: "Due date", fromLabel: "Due from", toLabel: "Due to", fromPlaceholder: "Due from", toPlaceholder: "Due to", from: "", to: "", onFrom: () => {}, onTo: () => {} }));
    expect(due).toContain('placeholder="Due from"');
    expect(due).toContain('placeholder="Due to"');
    expect(due).not.toContain('placeholder="Start"');
  });
  it("Excel uses the one website Excel mark (owner 2026-12-15: the page-header PNG, not a separate vector)", () => {
    const markup = renderToStaticMarkup(createElement(PrintExcel, { canPrint: true, printDisabled: false, onPrint: () => {}, printLabel: "Print", excel: { onExcel: () => {} } }));
    expect(markup).toContain('src="/icons/excel.png"');
    expect(markup).not.toContain("#107C41");
  });
});

describe("UT-RPT-FIGMA table colours (owner table guide 2026-12-03)", () => {
  it("header #E9EDED / sub-header #F2F4F4; rows use the shared 56 px row with active (open) and ticked states", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/features/memo-outstanding-vendor/components/outstanding-table.tsx", "utf8");
    expect(src).toContain("const headBg = COLUMN_TONE.neutral.sub;");
    expect(src).toContain('const ROW = TABLE_ROW.replace("border-[#EEF0F2]", "border-[#E9EDED]");');
    expect(src).not.toMatch(/border-gms-border(?! bg-gms-surface)/);
    expect(src).toContain("const subHeadBg = COLUMN_TONE.neutral.sub;");
    expect(src).toContain("<tr className={ROW} {...rowState({ active: open })} data-group-head=\"\" data-group-open={open ? \"\" : undefined}>");
    expect(src).toContain("<tr className={ROW} {...rowState({ checked })}>");
    expect(readFileSync("src/app/globals.css", "utf8")).toContain(".gms-row > th { background-image:");
  });
});
