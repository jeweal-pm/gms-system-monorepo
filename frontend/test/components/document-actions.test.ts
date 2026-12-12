import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ACTION_BUTTON_CLASS, ACTION_ROW_CLASS, ActionDivider, DuplicateIcon, EXCEL_BUTTON_CLASS, PrintIcon, RefreshIcon } from "@/components/ui/document-actions";

/** Owner design 2026-12-12: Print · Excel | Duplicate · Refresh, the same on every page header that has them. */
describe("document header actions", () => {
  it("28 px buttons with radius 8, 8 px apart; #1C252E, disabled solid #A9A9A9", () => {
    expect(ACTION_ROW_CLASS).toBe("flex items-center gap-2");
    expect(ACTION_BUTTON_CLASS).toContain("!size-7 !rounded-lg !text-[#1C252E]");
    expect(ACTION_BUTTON_CLASS).toContain("disabled:!text-[#A9A9A9] disabled:!opacity-100");
    expect(EXCEL_BUTTON_CLASS).toContain("!size-7 !rounded-lg disabled:!opacity-100");
    expect(EXCEL_BUTTON_CLASS).toContain("[&:disabled_img]:grayscale");
    expect(EXCEL_BUTTON_CLASS).toContain("[&[aria-disabled=true]_img]:grayscale");
  });

  it("stroke icons are 16 px (10.67 at 1280) with a 1 px stroke and follow currentColor; the divider is a 1.5 × 15 bar", () => {
    for (const icon of [PrintIcon, DuplicateIcon, RefreshIcon]) {
      const html = renderToStaticMarkup(createElement(icon));
      expect(html).toContain('width="16" height="16"');
      expect(html).toContain('stroke="currentColor"');
      expect(html).toContain('stroke-width="0.666667"');
      expect(html).toMatch(/viewBox="(0|4) (0|4) 10.6667 10.6667"/);
    }
    expect(renderToStaticMarkup(createElement(ActionDivider))).toContain("h-[15px] w-[1.5px] shrink-0 rounded-full bg-[#EDEDED]");
  });

  it("every page header with these actions uses the shared set", () => {
    for (const file of [
      "src/features/quotation/components/header/QuotationHeader.tsx",
      "src/features/company-profile/company-profile-page.tsx",
      "src/features/partner/components/partner-page-header.tsx",
      "src/features/user-permission/components/page-header.tsx",
    ]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("<div className={ACTION_ROW_CLASS}>");
      expect(source, file).toContain("<PrintIcon />");
      expect(source, file).toContain("<ExcelIcon />");
      expect(source, file).toContain("<ActionDivider />");
      expect(source, file).toMatch(/<RefreshIcon/);
      expect(source, file).not.toMatch(/<(Printer|FileSpreadsheet|RotateCw|RefreshCw|CopyPlus|Copy)\b/);
    }
  });
});

describe("Excel mark (owner design PNG)", () => {
  it("is the 64 px design PNG shown at 16 px, decorative (the button carries the label)", async () => {
    const { ExcelIcon } = await import("@/components/ui/document-actions");
    const html = renderToStaticMarkup(createElement(ExcelIcon));
    expect(html).toContain('src="/icons/excel.png"');
    expect(html).toContain('alt=""');
    expect(html).toContain('width="16" height="16"');
    const png = readFileSync("public/icons/excel.png");
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([64, 64]);
  });
});
