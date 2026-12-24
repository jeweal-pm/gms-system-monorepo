import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CustomizeViewLayout, CustomizeViewPanelShell } from "@/components/ui/customize-view";

/** Customize view docked panel (owner 2026-12-11, design 392): one shared shell + layout for every report. */
const noop = () => {};
const shell = (props: Partial<Parameters<typeof CustomizeViewPanelShell<"a" | "b">>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(CustomizeViewPanelShell<"a" | "b">, {
      open: true,
      onClose: noop,
      returnFocus: { current: null },
      locked: ["Doc Number"],
      shown: [{ key: "a", label: "Alpha" }],
      hidden: [],
      onToggle: vi.fn(),
      onHideAll: noop,
      onShowAll: noop,
      ...props,
    }),
  );

describe("CustomizeViewPanelShell", () => {
  it("renders nothing while closed so the table keeps the full width", () => {
    expect(shell({ open: false })).toBe("");
  });

  it("is a non-modal docked aside: no <dialog>, no backdrop, left border token and ~440 px width from lg", () => {
    const markup = shell();
    expect(markup).toContain("<aside");
    expect(markup).not.toContain("<dialog");
    expect(markup).not.toContain("backdrop:");
    expect(markup).toContain("lg:static");
    expect(markup).toContain("lg:border-l lg:border-gms-table-head");
    expect(markup).toContain("lg:w-[min(440px,40%)]");
    expect(markup).toContain("lg:sticky lg:top-0");
    expect(markup).toContain("px-6 py-5");
  });

  it("shows the header, the Hide all link and locked rows greyed with a light switch", () => {
    const markup = shell();
    expect(markup).toContain(">Customize view</h2>");
    expect(markup).toContain("text-[length:calc(16px+var(--gms-text-step))] leading-6 font-medium text-gms-text");
    expect(markup).toContain('aria-label="Close"');
    expect(markup).toContain(">Shown in table<");
    expect(markup).toContain(">Hide all<");
    expect(markup).toContain(">Doc Number<");
    expect(markup).toContain(">Alpha<");
    expect(markup.match(/aria-disabled="true"/g)).toHaveLength(1);
    expect(markup).toContain("text-gms-text-placeholder");
    expect(markup).toContain("h-[35px]");
  });

  it("shows Hidden in table with Show all only when a column is hidden", () => {
    expect(shell()).not.toContain("Hidden in table");
    const markup = shell({ shown: [], hidden: [{ key: "b", label: "Beta" }] });
    expect(markup).toContain(">Hidden in table<");
    expect(markup).toContain(">Show all<");
    expect(markup).toContain(">Beta<");
    expect(markup).toMatch(/disabled="">Hide all</);
  });
});

describe("CustomizeViewLayout", () => {
  it("puts the report body in a shrinking column beside the panel", () => {
    const markup = renderToStaticMarkup(createElement(CustomizeViewLayout, { panel: createElement("aside", null, "P") }, createElement("p", null, "Body")));
    expect(markup).toBe('<div class="flex items-start"><div class="min-w-0 flex-1 space-y-4"><p>Body</p></div><aside>P</aside></div>');
  });
});

describe("every report with Customize view uses the shared docked panel", () => {
  const read = (path: string) => readFileSync(resolve(__dirname, "../../src/features", path), "utf8");
  const pages = [
    ["memo-outstanding-vendor/components/memo-outstanding-vendor-page.tsx", "memo-outstanding-vendor/components/customize-view-panel.tsx"],
    ["os-payable/components/os-payable-list-page.tsx", "os-payable/components/view-panel.tsx"],
    ["os-receivable/components/os-receivable-list-page.tsx", "os-receivable/components/view-panel.tsx"],
    ["aging-stock/components/aging-stock-list-page.tsx", "aging-stock/components/view-panel.tsx"],
    ["stock-card/components/stock-card-list-page.tsx", "stock-card/components/view-panel.tsx"],
    ["stock-value/components/stock-value-list-page.tsx", "stock-value/components/view-panel.tsx"],
  ] as const;

  it.each(pages)("%s docks its panel through CustomizeViewLayout", (page, panel) => {
    expect(read(page)).toMatch(/<CustomizeViewLayout panel=\{<\w+ open=\{customizeOpen\}/);
    const panelSource = read(panel);
    expect(panelSource).toContain("CustomizeViewPanelShell");
    expect(panelSource).not.toContain("showModal");
    expect(panelSource).not.toContain("<dialog");
  });
});
