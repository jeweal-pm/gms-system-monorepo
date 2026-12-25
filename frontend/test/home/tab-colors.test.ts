import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** UT-TAB-07 (owner 2026-11-05): tab strip colours, no line under the active tab, and the page background. */
describe("tab strip colours and body background", () => {
  const source = readFileSync("src/features/home/tabs/tab-bar.tsx", "utf8");

  it("every tab keeps its right border, the last one too (owner 2026-11-27: the last tab blended into the page)", () => {
    expect(source).toContain("border-r border-gms-border-header px-3");
    expect(source).not.toContain("last:border-r-0");
  });

  it("active #F9F9F9 (owner 2026-11-27), inactive #EDEDED, hover #F9F9F9", () => {
    expect(source).toContain('? "bg-[#F9F9F9] text-gms-text"');
    expect(source).toContain('"bg-[#EDEDED] text-gms-text-muted shadow-[inset_0_-1px_0_var(--color-gms-border-header)] hover:bg-[#F9F9F9]"');
  });

  it("the strip overlaps the topbar border so the active tab has no bottom line; inactive tabs keep one", () => {
    expect(source).toMatch(/role="tablist"[^>]*className="-mb-px /);
    expect(source).not.toMatch(/"bg-\[#FFFFFF\] text-gms-text[^"]*shadow/);
  });

  it("UT-TAB-10 (owner 2026-11-13, replaces 2026-11-09): tab labels are 14/20; the shown tab is bold (600), the others regular", () => {
    expect(source).toContain("min-w-0 truncate rounded-gms-sm py-1 text-gms-body tracking-normal ${active ? \"font-semibold!\" : \"font-normal!\"}");
    expect(readFileSync("src/app/globals.css", "utf8")).toMatch(/--text-gms-body:\s*calc\(14px \+ var\(--gms-text-step\)\);[\s\S]*--text-gms-body--line-height:\s*calc\(20px \+ var\(--gms-text-step\)\);/);
  });

  it("UT-TAB-11 (owner 2026-11-13): the shown tab always shows its ×; another tab shows it on hover or keyboard focus", () => {
    // i18n FE-I18N-002: `title` is the tab title in the chosen language.
    expect(source).toContain("<CloseButton title={title} alwaysVisible={active} onClick={() => onClose(tab.id)} />");
    expect(source).toContain('alwaysVisible ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100"');
  });

  it("UT-TAB-08 (owner 2026-11-07): the tab shell is 40px high and each tab 36px, bottom-aligned", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/--spacing-gms-topbar:\s*40px;/);
    expect(source).toMatch(/role="tablist"[^>]*className="-mb-px flex min-w-0 flex-1 items-end /);
    expect(source).toContain("group flex h-9 max-w-[220px]");
  });

  it("the body uses the #F9F9F9 page colour", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/--color-gms-page:\s*#f9f9f9;/i);
    expect(css).toMatch(/^body \{ margin: 0; background: var\(--color-gms-page\);/m);
  });
});

/** UT-TAB-HOME-PIN (owner 2026-11-30): Home is a pinned first tab with the pin icon, no ×, linking to Home. */
describe("pinned Home tab", () => {
  it("renders first, links to Home, shows the pin and has no close button", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { TabBar } = await import("@/features/home/tabs/tab-bar");
    const noop = () => undefined;
    const html = renderToStaticMarkup(createElement(TabBar, { tabs: [{ id: "t1", title: "Quotation", path: "/q", url: "/q", dirty: false } as never], activeId: "", onSelect: noop, onClose: noop, onCloseAll: noop }));
    expect(html.indexOf("data-pinned-home")).toBeLessThan(html.indexOf("Quotation"));
    expect(html).toMatch(/data-pinned-home="" aria-current="page"[^>]*bg-\[#F9F9F9\] font-semibold/);
    expect(html).toContain('d="M8 10.6667V14" stroke="currentColor"');
    expect(html).not.toContain('#656B71');
    expect(html).not.toContain('aria-label="Close Home"');
  });
});

/** UT-TAB-CENTER (owner 2026-11-30): no ← → arrows; the selected tab slides smoothly to the centre; flush left. */
describe("tab strip centring", () => {
  it("scrolls the selected tab to the middle, smoothly", async () => {
    const { centerTab } = await import("@/features/home/tabs/tab-bar");
    const calls: ScrollToOptions[] = [];
    const strip = { clientWidth: 600, scrollTo: (options: ScrollToOptions) => calls.push(options) } as unknown as HTMLElement;
    centerTab(strip, { offsetLeft: 900, offsetWidth: 200 } as HTMLElement);
    centerTab(strip, { offsetLeft: 50, offsetWidth: 200 } as HTMLElement);
    expect(calls).toEqual([{ left: 700, behavior: "smooth" }, { left: 0, behavior: "smooth" }]);
  });

  it("has no arrow buttons and the topbar has no left padding", () => {
    const bar = readFileSync("src/features/home/tabs/tab-bar.tsx", "utf8");
    expect(bar).not.toContain("Scroll tabs");
    expect(readFileSync("src/features/home/topbar.tsx", "utf8")).toContain("bg-gms-page pr-4 md:pr-6");
  });
});
