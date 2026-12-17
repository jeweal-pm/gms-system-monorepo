import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemEditorDock } from "@/features/quotation/components/items/ItemEditorPanel";

/**
 * UT-ITEM-DOCK-01/02 (owner design 2026-11-13): the row editor docks at the top right of the Item card in every
 * document form, so the header and info form keep their width, and it sticks to the top and reaches the window bottom.
 */
describe("item editor dock", () => {
  it("UT-ITEM-DOCK-01 renders a sticky box flush with the card's top/right edges, filling the visible height before measuring", () => {
    const html = renderToStaticMarkup(createElement(ItemEditorDock, null, createElement("aside", null, "editor")));
    expect(html).toContain("data-item-editor-dock");
    // The dock doesn't clip (the resize grip sits half outside the border); the editor keeps the rounded corner.
    // Owner design 2026-12-11: 24 px of white card before the editor (flex gap + ml-2), no grey strip.
    expect(html).toContain('class="sticky top-0 z-[3] -mt-4 -mb-6 -mr-6 ml-2 h-[calc(var(--app-vh)-84px)] shrink-0 self-start"');
    expect(html).not.toContain("border-l-gms-page");
    expect(readFileSync("src/features/quotation/components/items/ItemEditorPanel.tsx", "utf8")).toContain("flex-col overflow-hidden rounded-r-gms-md border-l");
    // Owner 2026-12-17: a soft shadow on its left edge, above the table's sticky columns (z-[3] on the dock).
    expect(readFileSync("src/features/quotation/components/items/ItemEditorPanel.tsx", "utf8")).toContain("bg-white shadow-[-8px_0_16px_-8px_rgb(16_40_40/0.18)]");
    expect(html).toContain("<aside>editor</aside>");
  });

  it("UT-ITEM-DOCK-02 every form opens the editor inside its Item card (ItemEditorDock), not beside the page", () => {
    for (const file of [
      "src/features/quotation/components/QuotationForm.tsx",
      "src/features/trade-document/document-form.tsx",
      "src/features/memo-receive/components/MemoReceiveForm.tsx",
      "src/features/purchase-order/components/PurchaseOrderForm.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      const card = source.indexOf("rounded-gms-md bg-gms-surface mt-4 mb-6 flex gap-4 px-6 pt-4 pb-6");
      const dock = source.indexOf("<ItemEditorDock>");
      expect(card, file).toBeGreaterThan(0);
      expect(dock, file).toBeGreaterThan(card);
      expect(source, file).not.toMatch(/<div className="h-full">\s*<ItemEditorPanel/);
    }
  });
});
