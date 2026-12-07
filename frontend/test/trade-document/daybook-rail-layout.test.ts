import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RailPanelSlot } from "@/features/trade-document/daybook/rail-layout";

/** Owner 2026-12-07: the Daybook / Summary panel is 637 px high (inline ≥ 1280 px; the overlay at most 637 px). */
describe("UT-DB-LAYOUT height", () => {
  const html = renderToStaticMarkup(createElement(RailPanelSlot, { onClose: () => undefined }, createElement("div")));

  it("inline at xl: fixed 637 px, no viewport cap", () => {
    expect(html).toContain("xl:h-[637px] xl:max-h-none");
    expect(html).not.toContain("100vh-160px");
  });

  it("overlay below xl: at most 637 px", () => {
    expect(html).toMatch(/class="absolute [^"]*max-h-\[637px\]/);
  });
});
