import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RAIL_PANEL_BOTTOM_GAP, RAIL_PANEL_MAX_HEIGHT, RAIL_PANEL_MIN_HEIGHT, RailPanelSlot, railPanelHeight } from "@/features/trade-document/daybook/rail-layout";

/** Owner 2026-12-11 (replaces the fixed 637 px): the panel ends 24 px above the window's bottom so Print report shows. */
describe("UT-DB-LAYOUT height", () => {
  const html = renderToStaticMarkup(createElement(RailPanelSlot, { onClose: () => undefined }, createElement("div")));

  it("height = window height − 24 px − the panel's top, never below the minimum", () => {
    expect(RAIL_PANEL_BOTTOM_GAP).toBe(24);
    expect(railPanelHeight(460, 1080)).toBe(596);
    expect(railPanelHeight(200.4, 900)).toBe(676);
    // Owner 2026-12-11: at most 713 px on a tall window.
    expect(RAIL_PANEL_MAX_HEIGHT).toBe(713);
    expect(railPanelHeight(200, 1440)).toBe(713);
    expect(railPanelHeight(800, 900)).toBe(RAIL_PANEL_MIN_HEIGHT);
  });

  it("no fixed 637 px any more; a viewport-based fallback until measured", () => {
    expect(html).not.toContain("637px");
    expect(html).toContain("h-[min(713px,calc(var(--app-vh)-160px))]");
    expect(html).toContain("xl:sticky xl:top-4");
  });
});

/** Owner 2026-12-11 (design): the Daybook / Summary icons stay beside an open row editor; an icon closes the editor. */
describe("UT-DB-LAYOUT rail icons with the row editor", () => {
  it.each([
    ["src/features/quotation/components/QuotationForm.tsx", "editorIndex === null ? railPanel : null", "setEditorOpen(false);"],
    ["src/features/memo-receive/components/MemoReceiveForm.tsx", "editorIndex === null ? railPanel : null", "setEditorOpen(false);"],
    ["src/features/purchase-order/components/PurchaseOrderForm.tsx", "editorIndex === null ? railPanel : null", "setEditorOpen(false);"],
    ["src/features/trade-document/document-form.tsx", "editorIndex === null ? railPanel : null", "setEditorOpen(false);"],
    ["src/features/load-to-stock/components/LoadToStockPage.tsx", "panelOpen ? null : rail", "setPanelOpen(false);"],
    ["src/features/merge-split/components/MergeSplitPage.tsx", "panelOpen ? null : rail", "setPanelOpen(false);"],
  ])("%s renders the icons whether or not the editor is open", async (file, active, close) => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(file, "utf8");
    expect(source).not.toMatch(/(editorIndex === null|!panelOpen) && <RailButtons/);
    expect(source).toContain(`active={${active}}`);
    const handler = /onChange=\{\(panel\) => \{\s*(set(?:EditorOpen|PanelOpen)\(false\);)/.exec(source);
    expect(handler?.[1]).toBe(close);
  });
});

describe("UT-DB-LAYOUT docked rail and editor gap (owner design 2026-12-11)", () => {
  it("docked icons are a 32 px column right against the table; free icons keep 40 px", async () => {
    const { RailButtons } = await import("@/features/quotation/components/rail/RightRail");
    const docked = renderToStaticMarkup(createElement(RailButtons, { active: null, onChange: () => undefined, docked: true }));
    expect(docked).toContain('class="flex shrink-0 flex-col items-center gap-2 pt-4 -ml-4 w-8"');
    const free = renderToStaticMarkup(createElement(RailButtons, { active: null, onChange: () => undefined }));
    expect(free).toContain('class="flex shrink-0 flex-col items-center gap-2 pt-4 w-10"');
  });

  it("the editor's border is 24 px of white card after the docked icons (no grey strip)", async () => {
    const { readFileSync } = await import("node:fs");
    const dock = readFileSync("src/features/quotation/components/items/ItemEditorPanel.tsx", "utf8");
    expect(dock).toContain("-mr-6 ml-2 h-[calc(var(--app-vh)-84px)] shrink-0 self-start\"");
    expect(dock).not.toContain("border-l-gms-page");
  });
});
