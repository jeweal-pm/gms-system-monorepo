import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { detailsTitle, ViewDetails } from "@/features/trade-document/view-details";

/** UT-TX-VIEW-01 (owner design 2026-11-30, "View Only"): the header fields become a "<Doc> Details" card. */
describe("view mode details card", () => {
  it("titles come from the number label", () => {
    expect(detailsTitle("Quotation No.:")).toBe("Quotation Details");
    expect(detailsTitle("Memo Out No.")).toBe("Memo Out Details");
  });

  it("wraps the fields in a titled card only while viewing", () => {
    const child = createElement("span", null, "fields");
    expect(renderToStaticMarkup(createElement(ViewDetails, { view: false, title: "Quotation Details" }, child))).toBe("<span>fields</span>");
    const html = renderToStaticMarkup(createElement(ViewDetails, { view: true, title: "Quotation Details", inset: true }, child));
    expect(html).toContain('<div class="p-6"><section aria-label="Quotation Details" class="rounded-[8px] border border-[#E3E6EA]">');
    expect(html).toContain('class="border-b border-[#E3E6EA] px-5 py-5 text-gms-body font-semibold text-[#1C252E]">Quotation Details</h2>');
    expect(html).toContain('<div class="gms-view-body px-5 pt-3 pb-[18px]"><span>fields</span></div>');
  });

  it("restyles the disabled fields as label / value text", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(".gms-view-body .grid { display: flex; flex-wrap: wrap; column-gap: 24px; row-gap: 16px; }");
    expect(css).toMatch(/\.gms-view-body label > span:first-child \{[^}]*font-size: calc\(12px \+ var\(--gms-text-step\)\);[^}]*color: #656B71;/);
    expect(css).toMatch(/\.gms-view-body :is\(input, textarea, button, \[aria-readonly="true"\]\) \{[^}]*border: 0;[^}]*font-size: calc\(14px \+ var\(--gms-text-step\)\);[^}]*color: #1C252E;/);
  });

  it("every transaction page uses it on its header", () => {
    for (const file of [
      "src/features/quotation/components/QuotationForm.tsx",
      "src/features/trade-document/document-form.tsx",
      "src/features/memo-receive/components/MemoReceiveForm.tsx",
      "src/features/purchase-order/components/PurchaseOrderForm.tsx",
      "src/features/load-to-stock/components/LoadToStockPage.tsx",
      "src/features/merge-split/components/MergeSplitPage.tsx",
      "src/features/stock-adjustment/components/StockAdjustmentPage.tsx",
      "src/features/stock-transfer-location/components/StockTransferLocationPage.tsx",
    ]) expect(readFileSync(file, "utf8")).toContain("<ViewDetails view={readOnly}");
  });

  it("the item table drops the checkbox / remove columns while viewing; the photo box falls back to the first row", () => {
    const table = readFileSync("src/features/quotation/components/items/ItemTable.tsx", "utf8");
    expect(table).toContain("{!readOnly && (");
    expect(table).toContain("<td colSpan={readOnly ? 1 : 3} />");
    expect(readFileSync("src/features/quotation/components/items/ItemPhotoBox.tsx", "utf8")).toContain("const line = lines[index ?? 0];");
  });
});

describe("UT-VIEW-PANEL (owner design 2026-11-30): view mode row side panel", () => {
  it("restyles the panel fields as label / value text", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.gms-view-panel h3 \{[^}]*font-size: calc\(12px \+ var\(--gms-text-step\)\);[^}]*font-weight: 600;/);
    expect(css).toMatch(/\.gms-view-panel label :is\(input, textarea, button, \[aria-readonly="true"\]\) \{[^}]*border: 0;[^}]*font-size: calc\(16px \+ var\(--gms-text-step\)\);/);
  });
});

describe("UT-VIEW-EMPTY (owner 2026-11-30): empty values in view mode read as - or 0", () => {
  it("text, number, read-only box and select show - / 0 inside the view provider; edit mode unchanged", async () => {
    const ui = await import("@/features/quotation/components/ui");
    const inView = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(ui.ViewModeProvider, { value: true }, el));
    expect(inView(createElement(ui.TextInput, { placeholder: "e.g. L-1" }))).toContain('placeholder="-"');
    expect(inView(createElement(ui.NumberInput, { placeholder: "0.00", suffix: "USD" }))).toContain('placeholder="0"');
    expect(inView(createElement(ui.ReadonlyBox, { placeholder: "Auto" }))).toContain(">-</span>");
    expect(inView(createElement(ui.SelectMenu, { value: "", options: [], onChange: () => {} }))).toContain(">-</span>");
    expect(renderToStaticMarkup(createElement(ui.TextInput, { placeholder: "e.g. L-1" }))).toContain('placeholder="e.g. L-1"');
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(".gms-view-panel label :is(input, textarea)::placeholder { color: #1C252E;");
  });
});
