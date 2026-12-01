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
    expect(form).toContain('<h2 className="text-base font-medium text-[#20252B]">Item</h2>');
    expect(form).toContain('<h2 className="mb-2 text-base font-semibold text-[#1C252E]">Summary Value</h2>');
    expect(read("src/features/quotation/components/items/ItemTable.tsx")).toContain('<tr className="h-10 bg-[#F9F9F9] font-semibold">');
    expect(read("src/features/quotation/components/note/DocumentNote.tsx")).toContain('text-sm font-medium text-[#1C252E]">Document Note');
    const summary = read("src/features/quotation/components/summary/SummaryValue.tsx");
    expect(summary).toContain("text-[#DF1016]");
    expect(summary).toContain('label="Service Charge"');
    expect(summary).toContain("h-20 items-center justify-between rounded-lg bg-[#1C252E]");
  });
});

describe("UT-QA-1130b owner answers (TC-26, TC-36)", () => {
  it("TC-26: headings in sentence case, abbreviations kept", async () => {
    const { headCase } = await import("@/features/trade-document/table-row");
    expect(headCase("Color · Clarity")).toBe("Color · clarity");
    expect(headCase("STOCK ID · LOT")).toBe("Stock ID · lot");
    expect(headCase("PU No.")).toBe("PU no.");
    expect(headCase("Weight (ct)")).toBe("Weight (ct)");
    expect(headCase("NEW LOCATION")).toBe("New location");
  });
  it("TC-36: document note up to 250 characters", async () => {
    const { MAX_DOCUMENT_NOTE } = await import("@/features/quotation/schema");
    expect(MAX_DOCUMENT_NOTE).toBe(250);
  });
});
