import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cssRect, pageZoom } from "@/lib/viewport";

/**
 * Owner 2026-12-12 (1280 × 800 and 1024 × 768 designs): the content is the 1920 layout scaled to the window width
 * (1280 = × 2/3, 1024 = × 0.533); the sidebar shrinks half as much (owner 2026-12-12: in proportion to the window).
 */
const STEPS = [
  // [min, max, content zoom, sidebar zoom relative to it, sidebar effective zoom = halfway between content and 1]
  ["768px", "1279.98px", "0.875", "1.071429", "0.9375"], // owner 2026-12-14: iPad (both orientations) ~12–13 px text
  ["1280px", "1439.98px", "0.666667", "1.25", "0.833333"],
  ["1440px", "1599.98px", "0.75", "1.166667", "0.875"],
  ["1600px", "1919.98px", "0.833333", "1.1", "0.916667"],
] as const;

describe("UT-ZOOM content scale", () => {
  it("globals.css zooms <html> per width step, keeps full-height / full-width boxes filling the window, and un-zooms the sidebar", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(":root { --app-zoom: 1; --app-vh: 100dvh; --app-vw: 100vw; }");
    for (const [min, max, zoom, unzoom, sidebar] of STEPS) {
      expect(css).toContain(
        `@media (min-width: ${min}) and (max-width: ${max}) { html { zoom: ${zoom}; } :root { --app-zoom: ${zoom}; --app-vh: calc(100dvh / ${zoom}); --app-vw: calc(100vw / ${zoom}); } .gms-unzoom { zoom: ${unzoom}; --app-zoom: ${sidebar}; --app-vh: calc(100dvh / ${sidebar}); --app-vw: calc(100vw / ${sidebar}); } }`,
      );
      expect(Number(zoom) * Number(unzoom)).toBeCloseTo(Number(sidebar), 4);
      expect(Number(sidebar)).toBeCloseTo((Number(zoom) + 1) / 2, 4);
    }
  });

  it("1280 is the 1920 layout × 2/3 (Summary 440 → 293, gap 80 → 53.33); iPad body text 14 px shows at ~12 px", () => {
    expect(440 * Number(STEPS[1][2])).toBeCloseTo(293.33, 1);
    expect(80 * Number(STEPS[1][2])).toBeCloseTo(53.33, 1);
    expect(14 * Number(STEPS[0][2])).toBeCloseTo(12.25, 2);
    expect(16 * Number(STEPS[0][2])).toBeGreaterThanOrEqual(14);
  });

  it("both sidebar containers (shell and skeleton) carry gms-unzoom; rail tooltips use their own effective zoom", () => {
    const shell = readFileSync("src/features/home/app-shell.tsx", "utf8");
    expect(shell.split("<aside").filter((part) => part.includes("gms-unzoom")).length).toBe(2);
    expect(readFileSync("src/features/home/sidebar-rail.tsx", "utf8")).toContain("pageZoom(tip)");
  });

  it("no raw viewport units left in components (they would shrink under the zoom)", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    // Any vh / vw / dvh value (90vh, calc(100vw - …), max-w-[85vw]) and the *-screen utilities (w-screen, min-h-screen);
    // the zoom-aware var(--app-vh) / var(--app-vw) are the allowed form.
    const raw = /\d(\.\d+)?d?v[hw]\b|(^|[\s"'`:])(min-|max-)?[wh]-screen\b/m;
    const offenders = walk("src").filter((file) => raw.test(readFileSync(file, "utf8").replace(/var\(--app-v[hw]\)/g, "")));
    expect(offenders).toEqual([]);
  });

  it("no per-width max-xl: overrides are left (one zoom scales everything; overrides would be scaled twice)", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(name) ? [path] : [];
      });
    expect(walk("src").filter((file) => readFileSync(file, "utf8").includes("max-xl:"))).toEqual([]);
  });

  it("screen measurements become CSS pixels by dividing by the zoom", () => {
    expect(pageZoom()).toBe(1); // no window under vitest (node)
    expect(cssRect({ top: 80, bottom: 160, left: 8, width: 40 }, 0.8)).toEqual({ top: 100, bottom: 200, left: 10, width: 50 });
    const same = { top: 5 };
    expect(cssRect(same, 1)).toBe(same);
  });
});

describe("UT-ZOOM design values at the 1920 base (design ÷ 2/3)", () => {
  it("photo box: 272 wide (181.33), padding 12 (8), gap 8 (5.33), radius 10 (6.67), 1 px #EDEDED (0.67), vertical", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemPhotoBox.tsx", "utf8");
    expect(source).toContain('className="relative w-[272px] shrink-0"');
    expect(source).toContain('className="flex flex-col items-start gap-2 rounded-[10px] border border-[#EDEDED] bg-white p-3"');
  });

  it("item editor: 20 between sections (13.33)", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemEditorPanel.tsx", "utf8");
    expect(source).toContain('className="border-b border-[#EEF0F2] py-2.5 first:pt-0 last:border-b-0"');
  });

  it("footer: Summary 440 (293) with an 80 gap (53.33), 24 below Add row (16); wraps under the note when narrow", () => {
    for (const file of ["src/features/quotation/components/QuotationForm.tsx", "src/features/trade-document/document-form.tsx", "src/features/memo-receive/components/MemoReceiveForm.tsx", "src/features/purchase-order/components/PurchaseOrderForm.tsx"]) {
      const source = readFileSync(file, "utf8");
      // Owner 2026-12-14: side by side only when the note keeps 280 px; otherwise Summary drops below (right-aligned).
      expect(source, file).toContain("mt-6 flex flex-wrap gap-x-20 gap-y-10 pb-6");
      expect(source, file).toContain('"ml-auto min-w-0 flex-[0_1_440px]"');
    }
    expect(readFileSync("src/features/quotation/components/note/DocumentNote.tsx", "utf8")).toContain('"min-w-0 flex-[1_1_280px]"');
  });

  it("Add row: 32 high, padding 4 / 8, gap 4, radius 8, 1 px #EDEDED on #F3F3F3 (1024: 17.07 / 2.13 / 4.27 …)", () => {
    const source = readFileSync("src/features/quotation/components/items/ItemTable.tsx", "utf8");
    expect(source).toContain('className="mt-3 h-8 gap-1 rounded-lg border border-[#EDEDED] bg-[#F3F3F3] px-2 py-1 text-xs font-normal"');
  });
});
