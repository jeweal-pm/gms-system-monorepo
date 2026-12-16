import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DateRangeFilter } from "@/features/trade-document/daybook/daybook-filters";

const noop = () => undefined;

/** Owner 2026-12-07: a small Doc date range button in the old "This month" place, with Start / End in a popover. */
describe("UT-DB-RANGE compact date range", () => {
  it("a dropdown-sized button with the short range, closed until clicked", () => {
    const html = renderToStaticMarkup(createElement(DateRangeFilter, { from: "2026-11-01", to: "2026-11-30", onChange: noop, className: "w-[124px] shrink-0" }));
    expect(html).toContain('aria-label="Doc date: 01/11 – 30/11/26"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("flex h-8 min-w-0 items-center justify-between gap-1 rounded-lg border border-[#E3E6EA] bg-white px-3 text-sm");
    expect(html).toContain("w-[124px] shrink-0");
    expect(html).not.toContain('role="dialog"');
  });

  it("empty = All dates", () => {
    const html = renderToStaticMarkup(createElement(DateRangeFilter, { from: "", to: "", onChange: noop }));
    expect(html).toContain(">All dates</span>");
  });

  it("the filter row puts it first, beside Party and Sort; invalid ranges are held back", () => {
    const source = readFileSync("src/features/trade-document/daybook/daybook-filters.tsx", "utf8");
    expect(source).toMatch(/<div className="flex items-center gap-2">\s*<DateRangeFilter from=\{filters\.from\} to=\{filters\.to\}/);
    expect(source).toContain("if (!rangeError(next.from, next.to)) onChange(next);");
  });

  // Design 2026-12-15: clicking turns the row into the Start → Due box with the calendar open; Party / Sort step aside.
  it("open: only the Start → Due box, calendar floating on Start", () => {
    const html = renderToStaticMarkup(createElement(DateRangeFilter, { from: "", to: "", onChange: noop, open: true }));
    expect(html).toContain('aria-label="Doc date from"');
    expect(html).toContain('aria-label="Doc date to"');
    expect(html).toContain("data-calendar");
    expect(html).toContain('popover="manual"');
    expect(html).not.toContain("Doc date: All dates");
    const source = readFileSync("src/features/trade-document/daybook/daybook-filters.tsx", "utf8");
    expect(source).toContain("{!picking && kind && (");
    expect(source).toContain('defaultSide="from"');
  });
});
