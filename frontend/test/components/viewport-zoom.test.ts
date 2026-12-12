import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cssRect, pageZoom } from "@/lib/viewport";

/** Owner 2026-12-11: at 1024–1279 px the app is the 1280 layout at 0.8 (the 1024 × 768 design's sizes are 0.8×). */
describe("UT-ZOOM-1024", () => {
  it("globals.css zooms <html> to 0.8 between 1024 and 1279 px and keeps full-height / full-width boxes filling the window", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(":root { --app-zoom: 1; --app-vh: 100dvh; --app-vw: 100vw; }");
    expect(css).toContain("@media (min-width: 1024px) and (max-width: 1279.98px) { html { zoom: 0.8; } :root { --app-zoom: 0.8; --app-vh: calc(100dvh / 0.8); --app-vw: calc(100vw / 0.8); } }");
  });

  it("no raw viewport units left in components (they would shrink under the zoom)", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    const raw = /\[[^\]"\s]*100d?v[hw]|["\s`]h-screen["\s`]/;
    expect(walk("src").filter((file) => raw.test(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("screen measurements become CSS pixels by dividing by the zoom", () => {
    expect(pageZoom()).toBe(1); // no window under vitest (node)
    expect(cssRect({ top: 80, bottom: 160, left: 8, width: 40 }, 0.8)).toEqual({ top: 100, bottom: 200, left: 10, width: 50 });
    const same = { top: 5 };
    expect(cssRect(same, 1)).toBe(same);
  });
});

describe("UT-ZOOM-1024 photo box (owner design 1024 × 768)", () => {
  it("below 1280 px: 181.33 px wide (145.07 on screen), padding 8, gap 5.33, radius 6.67, 0.67 px #DCE1E2 border; 300 px from 1280", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemPhotoBox.tsx", "utf8");
    expect(source).toContain('className="relative w-[300px] shrink-0 max-xl:w-[181.33px]"');
    expect(source).toContain("max-xl:flex max-xl:flex-col max-xl:items-start max-xl:gap-[5.33px] max-xl:rounded-[6.67px] max-xl:border-[0.67px] max-xl:border-[#DCE1E2] max-xl:p-2");
  });
});

describe("UT-ZOOM-1024 item footer and Add row (owner design 1024 × 768)", () => {
  it("below 1280 px: Summary 292 px (234 on screen) with a 53.33 px gap (42.67), so Document Note keeps the rest", () => {
    for (const file of ["src/features/quotation/components/QuotationForm.tsx", "src/features/trade-document/document-form.tsx", "src/features/memo-receive/components/MemoReceiveForm.tsx", "src/features/purchase-order/components/PurchaseOrderForm.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("lg:flex-row lg:gap-20 max-xl:gap-[53.33px]");
      expect(source, file).toContain('"w-full shrink-0 lg:w-[440px] max-xl:w-[292px]"');
    }
  });

  it("Add row: 21.33 high (17.07 on screen), padding 2.67 / 5.33, gap 2.67, radius 5.33, 0.67 px #EDEDED on #F3F3F3", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemTable.tsx", "utf8");
    expect(source).toContain("bg-[#F3F3F3] px-2.5 text-xs font-normal max-xl:h-[21.33px] max-xl:gap-[2.67px] max-xl:rounded-[5.33px] max-xl:border-[0.67px] max-xl:border-[#EDEDED] max-xl:px-[5.33px] max-xl:py-[2.67px]");
  });
});
