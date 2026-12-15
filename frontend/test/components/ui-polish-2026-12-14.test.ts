import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SHOW_DELAY_MS, TIP_CLASS, TIP_GAP, tipPosition } from "@/lib/quick-tooltip";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe("quick tooltip (owner 2026-12-14)", () => {
  it("shows fast", () => {
    expect(SHOW_DELAY_MS).toBeLessThanOrEqual(150);
  });

  it("sits to the left of the target, 8 px away, vertically centred", () => {
    const at = tipPosition(box(500, 100, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 });
    expect(at).toEqual({ left: 500 - TIP_GAP - 100, top: 100 + 14 - 12, side: "left" });
  });

  it("goes right only when there is no room on the left; stays inside the window", () => {
    expect(tipPosition(box(20, 100, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 })).toMatchObject({ left: 48 + TIP_GAP, side: "right" });
    expect(tipPosition(box(500, 1070, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 }).top).toBe(1080 - 4 - 24);
    expect(tipPosition(box(500, -20, 28, 10), { width: 100, height: 24 }, { width: 1920, height: 1080 }).top).toBe(4);
  });

  it("dark bubble like the Figma tooltip; installed once for the whole app", () => {
    expect(TIP_CLASS).toContain("bg-[#1C252E]");
    expect(TIP_CLASS).toContain("text-white");
    expect(read("src/providers/app-providers.tsx")).toContain("useEffect(() => installQuickTooltip(document), []);");
    const lib = read("src/lib/quick-tooltip.ts");
    expect(lib).toContain('element.removeAttribute("title")');
    expect(lib).toContain('current.setAttribute("title", text)');
  });
});

describe("dropdown lists (owner 2026-12-14)", () => {
  it("native lists use the grey hover of the Vendor popover instead of the OS blue", () => {
    const css = read("src/app/globals.css");
    expect(css).toContain("@supports (appearance: base-select) {");
    expect(css).toContain("select:not([data-native-picker])::picker(select) { appearance: base-select; }");
    expect(css).toContain("select:not([data-native-picker]) option:focus-visible { background: var(--color-gms-surface-sunken); outline: none; }");
    expect(css).toContain("select:not([data-native-picker]).appearance-none::picker-icon { display: none; }");
  });

  it("vertically centres the selected label in customizable selects", () => {
    expect(read("src/app/globals.css")).toContain("select:not([data-native-picker]) { align-items: center; }");
  });
});

describe("inventory transaction checkboxes match the other tables (20 px)", () => {
  it.each([
    "src/features/load-to-stock/components/load-table.tsx",
    "src/features/merge-split/components/result-table.tsx",
    "src/features/stock-adjustment/components/adjustment-table.tsx",
    "src/features/stock-transfer-location/components/transfer-table.tsx",
  ])("%s", (file) => {
    const source = read(file);
    expect(source).toMatch(/type="checkbox"[^>]*className="size-5 accent-\[#0E5E63\]"/);
    expect(source).not.toMatch(/type="checkbox"[^>]*size-4/);
  });
});

describe("outstanding sub rows are indented (owner 2026-12-14)", () => {
  it("item rows leave the expand column empty and start the checkbox under Doc Number", () => {
    const source = read("src/features/memo-outstanding-vendor/components/outstanding-table.tsx");
    expect(source).toContain('<td style={left[0]} className={cx(sticky[0], "bg-inherit px-2 py-2.5")} />');
    expect(source).toContain('<div className="flex items-center gap-3">\n          <span className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center" data-item-check>');
  });
});
