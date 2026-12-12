import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MOBILE_TEXT, MOBILE_TITLE, ScreenSizeGuard } from "@/components/ui/screen-size-guard";

/** Owner 2026-12-11 / 2026-12-12: phones are blocked on every page; no "rotate to landscape" notice. */
describe("UT-SCREEN-GUARD", () => {
  it("covers the page below 768 px only, with the 'not available on mobile' notice", () => {
    const html = renderToStaticMarkup(createElement(ScreenSizeGuard));
    expect(html).toContain("fixed inset-0 z-[80] flex items-center justify-center bg-gms-page p-6 md:hidden");
    expect(html).not.toContain("lg:hidden");
    expect(html).toContain(MOBILE_TITLE);
    expect(html).toContain(MOBILE_TEXT);
    expect(html).toContain('role="alertdialog"');
    expect(html).not.toContain("Turn your device to landscape");
  });

  it("the app shell renders it on every page", () => {
    const shell = readFileSync("src/features/home/app-shell.tsx", "utf8");
    expect(shell).toContain("<ScreenSizeGuard />");
    expect(shell).not.toContain("isScreenGuarded");
  });
});
