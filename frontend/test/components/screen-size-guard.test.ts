import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { isScreenGuarded, MOBILE_TITLE, ROTATE_TITLE, ScreenSizeGuard } from "@/components/ui/screen-size-guard";

/** Owner 2026-12-11: transaction and report pages are blocked on phones and on an upright iPad (< 1024 px). */
describe("UT-SCREEN-GUARD", () => {
  it("guards transaction and report pages only", () => {
    for (const path of [
      "/pre-sale/quotation",
      "/memo/memo-receive/abc",
      "/memo/memo-outstanding/vendor",
      "/purchase-order/purchase-outstanding",
      "/purchase/x",
      "/inventory/load-to-stock",
      "/sale",
      "/account/account-outstanding/payable",
      "/report/aging-stock",
    ])
      expect(isScreenGuarded(path), path).toBe(true);
    for (const path of ["/", "/setup", "/setup/company-profile", "/approve/quotation", "/settings", "/modules/x", "/presale", null, undefined])
      expect(isScreenGuarded(path), String(path)).toBe(false);
  });

  it("covers the page below 1024 px only; phones read 'not available', 768–1023 px reads 'rotate to landscape'", () => {
    const html = renderToStaticMarkup(createElement(ScreenSizeGuard));
    expect(html).toContain("fixed inset-0 z-[80]");
    expect(html).toContain("lg:hidden");
    expect(html).toContain(`<span class="md:hidden">${MOBILE_TITLE}</span>`);
    expect(html).toContain(`<span class="max-md:hidden">${ROTATE_TITLE}</span>`);
    expect(html).toContain('role="alertdialog"');
  });

  it("phones are blocked on every page: other pages use the mobile-only notice (hidden from 768 px)", () => {
    const html = renderToStaticMarkup(createElement(ScreenSizeGuard, { mobileOnly: true }));
    expect(html).toContain("p-6 md:hidden");
    expect(html).not.toContain("lg:hidden");
    expect(html).toContain(MOBILE_TITLE);
    const shell = readFileSync("src/features/home/app-shell.tsx", "utf8");
    expect(shell).toContain("<ScreenSizeGuard mobileOnly={!isScreenGuarded(pathname)} />");
  });
});
