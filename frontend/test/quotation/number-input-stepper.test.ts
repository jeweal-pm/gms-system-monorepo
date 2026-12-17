import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NumberInput, stepNumber, ViewModeProvider } from "@/features/quotation/components/ui";

/** Owner 2026-12-01: number fields carry ↑ / ↓ arrows inside the box. */
describe("UT-NUM-STEP NumberInput arrows", () => {
  it("steps by 1, keeps the typed places, clamps at 0 / max", () => {
    expect(stepNumber("", 1, { decimals: 0 })).toBe("1");
    expect(stepNumber("2", -1, { decimals: 0 })).toBe("1");
    expect(stepNumber("0", -1, { decimals: 0 })).toBe("0");
    expect(stepNumber("1.25", 1, { decimals: 3 })).toBe("2.25");
    expect(stepNumber("1,000.5", 1, { decimals: 2 })).toBe("1001.5");
    expect(stepNumber("99", 1, { decimals: 0, max: 99 })).toBe("99");
    expect(stepNumber("1", 1, { decimals: 2, step: "0.25" })).toBe("1.25");
  });
  it("renders the arrows right of the value and the unit; none in view mode", () => {
    const html = renderToStaticMarkup(createElement(NumberInput, { suffix: "THB", placeholder: "Amount" }));
    expect(html).toContain('aria-label="Increase"');
    expect(html).toContain('aria-label="Decrease"');
    expect(html).toContain("peer-disabled:hidden peer-read-only:hidden");
    expect(html).toContain("pr-[68px]"); // owner 2026-12-17: a 3-letter code needs 68 px, not 80
    expect(html).toContain("right-9");
    // Owner 2026-12-15: a one-character unit (%) keeps only 56 px on the right, so typed digits stay visible.
    const percent = renderToStaticMarkup(createElement(NumberInput, { suffix: "%", placeholder: "0" }));
    expect(percent).toContain("pr-14");
    expect(percent).not.toContain("pr-[68px]");
    const view = renderToStaticMarkup(createElement(ViewModeProvider, { value: true }, createElement(NumberInput)));
    expect(view).not.toContain("data-number-stepper");
  });
});

/** Owner 2026-12-17: a read-only or view box has no arrows, so it drops the 36 px kept for them (narrow table cells). */
describe("NumberInput padding without arrows", () => {
  it("editable: pr-9 for the arrows; read-only or view: pr-3", () => {
    const cls = (html: string) => html.match(/<input[^>]*class="([^"]*)"/)![1].split(" ");
    expect(cls(renderToStaticMarkup(createElement(NumberInput, { placeholder: "0" })))).toContain("pr-9");
    const readOnly = cls(renderToStaticMarkup(createElement(NumberInput, { readOnly: true, value: "3" })));
    expect(readOnly).toContain("pr-3");
    expect(readOnly).not.toContain("pr-9");
    const view = cls(renderToStaticMarkup(createElement(ViewModeProvider, { value: true }, createElement(NumberInput, { value: "3", readOnly: true }))));
    expect(view).not.toContain("pr-9");
    // A unit keeps its own room either way.
    expect(cls(renderToStaticMarkup(createElement(NumberInput, { readOnly: true, suffix: "THB" })))).toContain("pr-[68px]");
  });
});

/** Owner 2026-12-16 (item 16): the arrows show only while the field is hovered or focused. */
describe("NumberInput arrows show only while in use", () => {
  it("hides the arrows until the field is hovered or focused", () => {
    const html = renderToStaticMarkup(createElement(NumberInput, { placeholder: "0" }));
    expect(html).toContain('class="group/number relative w-full"');
    expect(html).toMatch(/data-number-stepper="[^"]*" class="invisible [^"]*group-focus-within\/number:visible group-hover\/number:visible/);
  });
});

/** Owner 2026-12-17: no clear button (ⓧ) in number fields — only the arrows, while the field is in use. */
describe("NumberInput has no clear button", () => {
  it("renders no ⓧ, with or without a unit", () => {
    for (const props of [{ suffix: "%" }, { suffix: "kg" }, {}]) {
      const html = renderToStaticMarkup(createElement(NumberInput, props));
      expect(html).not.toContain('aria-label="Clear"');
      expect(html).not.toContain("lucide-circle-x");
    }
  });
});
