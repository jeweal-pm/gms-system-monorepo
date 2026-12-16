import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dayClasses, dayRole, weekGrid, RangeCalendar, ReportDateRange } from "@/components/ui/report-date-range";

/** Owner Figma 2026-12-14: report filter + date range sizes, range calendar (350 px, padding 20) and day states. */
describe("report date range (Figma 2026-12-14)", () => {
  it("box is 36 px high, hugs its content, padding 4 and 8 between the parts; each half 28 px, padding 8, gap 8", () => {
    const html = renderToStaticMarkup(createElement(ReportDateRange, { label: "Doc date range", from: "", to: "", onFrom: () => {}, onTo: () => {} }));
    expect(html).toContain("relative flex h-9 w-fit items-center gap-2 rounded-gms-md border border-gms-border bg-gms-surface px-1");
    expect(html).toContain("flex h-7 items-center gap-2 rounded-gms-md border border-transparent px-2");
    expect(html).not.toContain('aria-label="Clear');
  });

  it("a filled half shows its date and a clear ×", () => {
    const html = renderToStaticMarkup(createElement(ReportDateRange, { label: "Doc date range", from: "2026-12-08", to: "2026-12-08", onFrom: () => {}, onTo: () => {} }));
    expect(html.match(/value="08\/12\/2026"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Clear Doc date range from"');
    expect(html).toContain('aria-label="Clear Doc date range to"');
  });

  it("calendar: 350 wide, padding 20, Month / Year selects and To day, 16 below the header, Sunday first", () => {
    const html = renderToStaticMarkup(createElement(RangeCalendar, { from: "2026-12-08", to: "2026-12-24", side: "from", onPick: () => {} }));
    expect(html).toContain("w-[350px] rounded-2xl border border-[#EDEDED] bg-white p-5");
    expect(html).toContain('class="mb-4 flex items-center gap-2"');
    expect(html).toContain('aria-label="Month"');
    expect(html).toContain('aria-label="Year"');
    expect(html).toContain(">To day</button>");
    expect(html).toContain('class="grid grid-cols-7 gap-y-[22px]"');
    expect([...html.matchAll(/<span>(\w{3})<\/span>/g)].map((m) => m[1]).join(" ")).toBe("Sun Mon Tue Wed Thu Fri Sat");
  });

  it("grid starts on Sunday (owner 2026-12-15) and marks weekends", () => {
    const grid = weekGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(grid[0]).toMatchObject({ iso: "2026-11-29", inMonth: false, weekend: true });
    expect(grid[2]).toMatchObject({ iso: "2026-12-01", inMonth: true, weekend: false });
    expect(grid[6].weekend).toBe(true);
    expect(grid).toHaveLength(35); // 5 weeks, no spare trailing week (Figma)
    expect(weekGrid(2026, 1)).toHaveLength(28); // Feb 2026 starts on Sunday: 4 weeks
    expect(weekGrid(2026, 7)).toHaveLength(42); // Aug 2026 starts on Saturday: 6 weeks
  });

  it("range roles: start / middle / end; one end only is single", () => {
    expect(dayRole("2026-12-08", "2026-12-08", "2026-12-24")).toBe("start");
    expect(dayRole("2026-12-15", "2026-12-08", "2026-12-24")).toBe("middle");
    expect(dayRole("2026-12-24", "2026-12-08", "2026-12-24")).toBe("end");
    expect(dayRole("2026-12-25", "2026-12-08", "2026-12-24")).toBeNull();
    expect(dayRole("2026-12-08", "2026-12-08", "")).toBe("single");
    expect(dayRole("2026-12-08", "2026-12-08", "2026-12-08")).toBe("single");
  });

  it("day states: selected teal circle, start/end half band, middle band, today ring, weekend / other month greys", () => {
    const plain = { inMonth: true, weekend: false };
    expect(dayClasses("single", plain, false).circle).toContain("size-9");
    expect(dayClasses("single", plain, false).circle).toContain("bg-[#006A70] text-white");
    expect(dayClasses("start", plain, false).cell).toContain("to_right,transparent_50%,#E3F0F0_50%");
    expect(dayClasses("end", plain, false).cell).toContain("to_left,transparent_50%,#E3F0F0_50%");
    expect(dayClasses("middle", plain, false).cell).toContain("bg-[#E3F0F0]");
    expect(dayClasses(null, plain, true).circle).toContain("bg-[#DF1016] text-white");
    expect(dayClasses("single", plain, false).circle).toContain("rounded-[10px]");
    expect(dayClasses(null, { inMonth: true, weekend: true }, false).circle).toContain("text-[#1C252E]");
    expect(dayClasses(null, { inMonth: false, weekend: false }, false).circle).toContain("text-[#A9A9A9]");
    expect(dayClasses(null, plain, false).circle).toContain("group-hover:bg-[#F3F3F3]");
  });

  it("report toolbars: 8 between filters; Vendor / Customer button padding 8", () => {
    for (const file of ["src/features/os-payable/components/os-payable-list-page.tsx", "src/features/os-receivable/components/os-receivable-list-page.tsx", "src/features/memo-outstanding-vendor/components/filter-bar.tsx"]) {
      expect(readFileSync(file, "utf8"), file).toContain('<div className="flex flex-wrap items-start gap-2">');
    }
    for (const file of ["src/features/os-payable/components/filters.tsx", "src/features/os-receivable/components/filters.tsx"]) {
      expect(readFileSync(file, "utf8"), file).toContain('control.replace("px-3", "px-2")');
    }
    expect(readFileSync("src/features/memo-outstanding-vendor/components/filter-bar.tsx", "utf8")).toContain('"inline-flex h-9 items-center gap-2 rounded-gms-md border px-2 text-gms-body"');
  });
});

describe("date range halves (owner 2026-12-14)", () => {
  it("an empty half shows no blinking caret and a pointer; a typed date gets the caret back", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/ui/report-date-range.tsx", "utf8");
    expect(src).toContain('${text ? "cursor-text" : "cursor-pointer caret-transparent"}');
  });
});

describe("date range half width (owner 2026-12-14)", () => {
  it("each half is sized by an invisible copy of its text, not a per-character estimate", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/ui/report-date-range.tsx", "utf8");
    expect(src).toContain('data-date-sizer className="inline-grid shrink-0"');
    expect(src).toContain("invisible col-start-1 row-start-1 pr-px text-gms-body whitespace-pre");
    expect(src).toContain("col-start-1 row-start-1 h-7 w-full min-w-0");
    expect(src).not.toContain("* 0.56}em");
  });
});
