import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { calendarLeft, MonthCalendar } from "@/components/ui/month-calendar";
import { RangeCalendar } from "@/components/ui/report-date-range";

// Owner 2026-12-15: one calendar card for every date field; Month / Year open the native dropdown.
describe("MonthCalendar (shared calendar)", () => {
  it("renders the 350 px card with native Month and Year selects and To day", () => {
    const html = renderToStaticMarkup(createElement(MonthCalendar, { from: "2026-12-11", onPick: () => {} }));
    expect(html).toContain("w-[350px]");
    expect(html).toContain("p-5");
    expect(html.match(/<select[^>]*data-native-picker/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Month"');
    expect(html).toContain('aria-label="Year"');
    expect(html).toContain("To day");
    expect(html).toContain('aria-label="11/12/2026" aria-pressed="true"');
  });

  it("greys out and disables days before min", () => {
    const html = renderToStaticMarkup(createElement(MonthCalendar, { from: "", anchor: "2026-12-01", min: "2026-12-10", onPick: () => {} }));
    expect(html).toMatch(/aria-label="09\/12\/2026" aria-pressed="false" disabled=""/);
    expect(html).not.toMatch(/aria-label="10\/12\/2026" aria-pressed="false" disabled=""/);
  });

  it("is the card the range picker uses", () => {
    const html = renderToStaticMarkup(createElement(RangeCalendar, { from: "2026-12-08", to: "2026-12-24", side: "from", onPick: () => {} }));
    expect(html).toContain("data-calendar");
  });

  it("DateInput, the modal picker and the Daybook use the shared calendar / range box", () => {
    expect(readFileSync("src/components/ui/date-input.tsx", "utf8")).toContain("<MonthCalendar");
    expect(readFileSync("src/features/trade-document/picker-ui.tsx", "utf8")).toContain("<ReportDateRange");
    expect(readFileSync("src/features/trade-document/daybook/daybook-filters.tsx", "utf8")).toContain("<ReportDateRange");
  });

  it("keeps data-native-picker selects out of the styled picker", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain("select:not([data-native-picker])::picker(select) { appearance: base-select; }");
  });
});

describe("floating calendar and hover clear (design 2026-12-15)", () => {
  it("floats in the top layer when anchored, so clipping panels cannot cut it", () => {
    const anchorRef = { current: null };
    const html = renderToStaticMarkup(createElement(MonthCalendar, { from: "", onPick: () => {}, anchorRef }));
    expect(html).toContain('popover="manual"');
    expect(html).toContain("fixed inset-auto z-50 m-0 overflow-visible");
  });

  it("the range box shows a half's × only on hover / while editing, over the text", () => {
    const source = readFileSync("src/components/ui/report-date-range.tsx", "utf8");
    expect(source).toContain("opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-[active]:opacity-100");
    expect(source).toContain("anchorRef={box}");
    expect(readFileSync("src/components/ui/date-input.tsx", "utf8")).toContain("anchorRef={boxRef}");
  });
});

/** Owner 2026-12-16: a calendar opened from a modal stays inside the modal. */
describe("calendarLeft", () => {
  const modal = { left: 480, right: 1120 };
  it("starts under the anchor when it fits", () => {
    expect(calendarLeft({ left: 600, right: 900 }, 350, modal)).toBe(600);
  });
  it("lines up with the anchor's right edge when the left edge would overflow", () => {
    expect(calendarLeft({ left: 900, right: 1100 }, 350, modal)).toBe(750);
  });
  it("stays 8 px inside the bounds", () => {
    expect(calendarLeft({ left: 400, right: 450 }, 350, modal)).toBe(488);
    expect(calendarLeft({ left: 1000, right: 1300 }, 350, modal)).toBe(1120 - 8 - 350);
  });
});

/** Owner 2026-12-16 (Add Memo Stock reference): in a modal the card's right edge lines up with the open half. */
describe("calendarLeft in a modal", () => {
  const modal = { left: 100, right: 1500 };
  it("ends under Start while Start is open, under Due while Due is open", () => {
    expect(calendarLeft({ left: 1200, right: 1400 }, 350, modal, 1300)).toBe(950);
    expect(calendarLeft({ left: 1200, right: 1400 }, 350, modal, 1400)).toBe(1050);
  });
  it("still stays inside the modal", () => {
    expect(calendarLeft({ left: 120, right: 300 }, 350, modal, 200)).toBe(108);
  });
});
