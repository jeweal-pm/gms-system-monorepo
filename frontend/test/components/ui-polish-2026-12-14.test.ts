import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { arrowPosition, SHOW_DELAY_MS, TIP_CLASS, TIP_GAP, tipHost, tipPosition, wantsTip } from "@/lib/quick-tooltip";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height });

describe("quick tooltip (owner 2026-12-14)", () => {
  it("is mounted inside an open dialog / popover (top layer, e.g. the photo viewer arrows), else on body (owner 2026-12-24)", () => {
    const body = { tag: "body" };
    const at = (host: unknown) => ({ closest: (selector: string) => { expect(selector).toBe("dialog[open], [popover]"); return host; }, ownerDocument: { body } }) as unknown as Element;
    const viewer = { tag: "popover" };
    expect(tipHost(at(viewer))).toBe(viewer);
    expect(tipHost(at(null))).toBe(body);
  });

  it("shows fast", () => {
    expect(SHOW_DELAY_MS).toBeLessThanOrEqual(150);
  });

  // Owner 2026-12-16: tooltips sit below the target (navbar, filter / search toolbars and everywhere else).
  it("sits below the target, 8 px away, horizontally centred", () => {
    const at = tipPosition(box(500, 100, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 });
    expect(at).toEqual({ left: 500 + 14 - 50, top: 128 + TIP_GAP, side: "bottom" });
  });

  it("goes above only when there is no room below; stays inside the window", () => {
    expect(tipPosition(box(500, 1050, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 })).toMatchObject({ top: 1050 - TIP_GAP - 24, side: "top" });
    expect(tipPosition(box(1900, 10, 28, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 }).left).toBe(1920 - 4 - 100);
    expect(tipPosition(box(0, 10, 20, 28), { width: 100, height: 24 }, { width: 1920, height: 1080 }).left).toBe(4);
  });

  // Owner 2026-12-16: a tooltip can ask for another side (data-tip-side) and has a pointer arrow.
  it("honours a preferred side and falls back to the opposite one", () => {
    const vp = { width: 1920, height: 1080 };
    expect(tipPosition(box(1880, 300, 32, 32), { width: 70, height: 24 }, vp, "left")).toEqual({ left: 1880 - TIP_GAP - 70, top: 316 - 12, side: "left" });
    expect(tipPosition(box(10, 300, 32, 32), { width: 70, height: 24 }, vp, "left")).toMatchObject({ left: 42 + TIP_GAP, side: "right" });
  });

  it("points the arrow at the target centre from the facing edge", () => {
    const target = box(500, 100, 28, 28);
    const tip = { width: 100, height: 24 };
    expect(arrowPosition(target, { ...tipPosition(target, tip, { width: 1920, height: 1080 }) }, tip)).toEqual({ left: 50, top: 0 });
    const left = tipPosition(target, tip, { width: 1920, height: 1080 }, "left");
    expect(arrowPosition(target, left, tip)).toEqual({ left: 100, top: 12 });
  });

  it("the Daybook / Summary rail shows its tooltips on the left", () => {
    expect(readFileSync("src/features/quotation/components/rail/RightRail.tsx", "utf8")).toContain('data-tip-side="left"');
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

// Owner 2026-12-16: tooltips only on icon-only controls, cut-off text and disabled controls — not on labelled fields.
describe("which elements get a tooltip", () => {
  type Fake = { text?: string; always?: boolean; overflow?: boolean; truncatedChild?: boolean; disabled?: boolean; disabledChild?: boolean };
  const el = ({ text = "", always = false, overflow = false, truncatedChild = false, disabled = false, disabledChild = false }: Fake) =>
    ({
      hasAttribute: (name: string) => name === "data-tip-always" && always,
      textContent: text,
      scrollWidth: overflow ? 200 : 100,
      clientWidth: 100,
      matches: () => disabled,
      querySelector: (selector: string) =>
        selector.includes("truncate") ? (truncatedChild ? { scrollWidth: 300, clientWidth: 100 } : null) : disabledChild ? {} : null,
    }) as unknown as Element;

  it("icon-only controls get one", () => expect(wantsTip(el({ text: " " }))).toBe(true));
  it("labelled fields and buttons do not (e.g. Shipping Address select)", () => expect(wantsTip(el({ text: "Select" }))).toBe(false));
  it("text cut off with … gets one", () => {
    expect(wantsTip(el({ text: "Antwerp Diamond Polishing BV", overflow: true }))).toBe(true);
    expect(wantsTip(el({ text: "Antwerp Diamond Polishing BV", truncatedChild: true }))).toBe(true);
  });
  it("disabled controls say why", () => {
    expect(wantsTip(el({ text: "Pay Now", disabled: true }))).toBe(true);
    expect(wantsTip(el({ text: "Pay Now", disabledChild: true }))).toBe(true);
  });
  it("data-tip-always forces one", () => expect(wantsTip(el({ text: "Help", always: true }))).toBe(true));
});
