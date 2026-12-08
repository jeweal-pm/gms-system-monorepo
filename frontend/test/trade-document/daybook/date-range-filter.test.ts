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
    expect(html).toContain("flex h-8 w-full items-center justify-between gap-1 rounded-lg border border-[#E3E6EA] bg-white px-3 text-sm");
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
    expect(source).toContain('aria-label="Doc date from"');
    expect(source).toContain('aria-label="Doc date to"');
    // The popover stays inside the 420 px panel (its calendars are 280 px, left-aligned).
    expect(source).toContain("absolute top-full left-0 z-40 mt-1 w-[248px]");
  });
});
