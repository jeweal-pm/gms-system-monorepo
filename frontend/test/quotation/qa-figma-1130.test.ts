import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Button, TextInput } from "@/features/quotation/components/ui";

/** QA report 2026-11-30 (Quotation body vs Figma): fixes for the failed items. */
describe("UT-QA-1130 Quotation body matches Figma", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  it("TC-50: button / field font classes apply (font: inherit is in the base layer)", () => {
    expect(read("src/app/globals.css")).toContain("@layer base { button, input, select, textarea { font: inherit; } }");
  });
  it("TC-07…09: primary #006A70; disabled Edit / Delete / Cancel colours", () => {
    expect(renderToStaticMarkup(createElement(Button, { variant: "primary" }, "Save"))).toContain("bg-[#006A70]");
    expect(renderToStaticMarkup(createElement(Button, { variant: "danger" }, "Delete"))).toContain("disabled:bg-[#F8F8F8] disabled:text-[#A9A9A9]");
    expect(renderToStaticMarkup(createElement(Button, {}, "Cancel"))).toContain("border-[#EDEDED]");
  });
  it("TC-13: form fields 52 px / radius 12; compact fields 48 px", () => {
    expect(renderToStaticMarkup(createElement(TextInput))).toContain("h-[52px] rounded-[12px] px-4 text-sm");
    expect(renderToStaticMarkup(createElement(TextInput, { compact: true }))).toContain("h-12 rounded-gms-md px-3 text-sm");
  });
  it("TC-19/21/24/31/33/35/39/42/43/45/47 sizes, totals, summary", () => {
    const form = read("src/features/quotation/components/QuotationForm.tsx");
    expect(form).toContain("<h2 className={ITEM_SECTION_TITLE}>Item</h2>"); // owner 2026-12-15: same heading as every item section
    expect(form).toContain('<h2 className="mb-2 text-base font-semibold text-[#1C252E]">Summary Value</h2>');
    expect(read("src/features/quotation/components/items/ItemTable.tsx")).toContain('<tr className="h-10 bg-[#F9F9F9] font-semibold">');
    expect(read("src/features/quotation/components/note/DocumentNote.tsx")).toContain('text-sm font-medium text-[#1C252E]">{tx("Document Note")}');
    const summary = read("src/features/quotation/components/summary/SummaryValue.tsx");
    expect(summary).toContain("text-[#DF1016]");
    expect(summary).toContain('label={tx("Service Charge")}'); // FE-I18N-004: shown in the chosen language
    expect(summary).toContain("h-20 items-center justify-between rounded-lg bg-[#1C252E]");
  });
});

describe("UT-QA-1130b owner answers (TC-26, TC-36)", () => {
  it("TC-26: headings in sentence case, abbreviations kept", async () => {
    const { headCase } = await import("@/features/trade-document/table-row");
    expect(headCase("Color · Clarity")).toBe("Color · clarity");
    expect(headCase("STOCK ID · LOT")).toBe("Stock ID · lot");
    expect(headCase("PU No.")).toBe("PU no.");
    expect(headCase("Weight (cts)")).toBe("Weight (cts)");
    expect(headCase("NEW LOCATION")).toBe("New location");
  });
  it("TC-36: document note up to 250 characters", async () => {
    const { MAX_DOCUMENT_NOTE } = await import("@/features/quotation/schema");
    expect(MAX_DOCUMENT_NOTE).toBe(250);
  });
});

describe("UT-QA-1201 Quotation QA fixes carried to the other transaction pages", () => {
  const read = (f: string) => readFileSync(`src/features/${f}`, "utf8");
  it("item tool buttons are size md (px-4), not sm", () => {
    for (const f of ["trade-document/document-form.tsx", "load-to-stock/components/LoadToStockPage.tsx", "merge-split/components/MergeSplitPage.tsx", "stock-adjustment/components/StockAdjustmentPage.tsx", "stock-transfer-location/components/StockTransferLocationPage.tsx"]) {
      const src = read(f);
      expect(src, f).not.toContain('variant="dark" size="sm"');
      // px-4 first; Load to Stock adds its disabled look after it (INV-20261223-001 item 6).
      expect(src, f).toMatch(/variant="dark" className="px-4[" ]/);
    }
  });
  it("Totals rows 40 px #F9F9F9 semibold; Add row 12 / 400 on #F3F3F3", () => {
    const ret = read("trade-document/return-item-table.tsx");
    expect(ret).toContain('<tr className="h-10 bg-[#F9F9F9] font-semibold">');
    expect(ret).toContain('className="mt-3 gap-1 bg-[#F3F3F3] px-2.5 text-xs font-normal"');
    expect(read("merge-split/components/result-table.tsx")).toContain('<tr className="h-10 bg-[#F9F9F9] font-semibold">');
  });
});

describe("UT-ROW-MORE More opens the row panel (owner 2026-12-02)", () => {
  it("the item table's More is one button to the row panel, no dropdown menu", () => {
    const src = readFileSync("src/features/quotation/components/items/ItemTable.tsx", "utf8");
    expect(src).toContain("onClick={() => onSelectRow(index)}>");
    expect(src).not.toContain("function RowMenu");
    expect(src).not.toContain('"Clear row"');
  });
});

/** Owner 2026-12-17: in every Summary Value, Other Charge amounts must not be covered by the currency code. */
describe("Summary Value Other Charge boxes keep room for the amount", () => {
  const summary = readFileSync("src/features/quotation/components/summary/SummaryValue.tsx", "utf8");
  it("Labor: a fixed narrow quantity box and a flexible rate box (both bases, active and disabled)", () => {
    expect(summary).toContain('const laborQty = "w-20 shrink-0";');
    expect(summary).toContain('const laborRate = "min-w-0 flex-1";');
    expect(summary.match(/<div className=\{laborQty\}>/g)).toHaveLength(2);
    expect(summary.match(/<div className=\{laborRate\}>/g)).toHaveLength(2);
  });
  it("Service Charge amount box is w-44 (176 px) so the amount shows beside the unit and arrows", () => {
    expect(summary).toMatch(/<div className="w-44">\s*<NumberInput compact decimals=\{nf\.priceInputDecimals\} placeholder="0\.00" suffix=\{currency \|\| undefined\}/);
    expect(summary).not.toContain('<div className="w-36">');
  });
});
