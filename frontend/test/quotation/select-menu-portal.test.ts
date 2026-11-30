import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { menuPlace, SelectMenu } from "@/features/quotation/components/ui";

/**
 * UT-SELECT-PORTAL-01/02 (Load to Stock, owner 2026-11-24): a portalled SelectMenu list is fixed under its button, or
 * above it when the window has less room below, so a table's scroll box never hides the last row's menu.
 */
describe("SelectMenu portal placement", () => {
  const rect = (top: number, height = 40) => ({ top, bottom: top + height, left: 120, width: 170 });

  it("UT-SELECT-PORTAL-01 opens below with room, capped at 256 px, aligned to the button", () => {
    expect(menuPlace(rect(100), 900)).toEqual({ placement: "below", left: 120, width: 170, top: 148, maxHeight: 256 });
    // Less than 256 px below but still more than above: stays below, shorter.
    expect(menuPlace(rect(60), 300)).toEqual({ placement: "below", left: 120, width: 170, top: 108, maxHeight: 184 });
  });

  it("UT-SELECT-PORTAL-02 flips above when the last row sits near the window bottom", () => {
    expect(menuPlace(rect(800), 900)).toEqual({ placement: "above", left: 120, width: 170, bottom: 108, maxHeight: 256 });
    expect(menuPlace(rect(200), 300)).toEqual({ placement: "above", left: 120, width: 170, bottom: 108, maxHeight: 184 });
  });

  it("UT-SELECT-PORTAL-03 renders closed exactly like the in-place menu (no list until opened)", () => {
    const props = { value: "", options: [{ value: "A", label: "A" }], onChange: vi.fn() };
    const portal = renderToStaticMarkup(createElement(SelectMenu, { ...props, portal: true }));
    expect(portal).toBe(renderToStaticMarkup(createElement(SelectMenu, props)));
    expect(portal).not.toContain('role="listbox"');
  });
});

/** UT-QT-PANEL-FOOT (owner 2026-11-30): a narrow side panel never breaks Remove row / Next row across lines. */
describe("item editor footer", () => {
  it("keeps button labels on one line and wraps the buttons instead", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/quotation/components/items/ItemEditorPanel.tsx", "utf8");
    expect(source).toContain('<footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E6EA] px-5 py-4 [&_button]:whitespace-nowrap [&_button]:px-4">');
    expect(source).toContain('<div className="ml-auto flex gap-2">');
  });
});

/** UT-QT-PHOTOS-NARROW (owner 2026-11-30): a narrow panel stacks the main photo tile over four small ones. */
describe("line photos in a narrow panel", () => {
  it("uses a container query: 4 columns below 360 px, the 3fr / 1fr / 1fr layout above", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/quotation/components/items/LinePhotosField.tsx", "utf8");
    expect(source).toContain('<div className="@container">');
    expect(source).toContain('className="grid grid-cols-4 gap-2.5 @[360px]:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)]"');
    expect(source).toContain('"relative col-span-4 aspect-[2/1] min-w-0 @[360px]:col-span-1 @[360px]:row-span-2 @[360px]:aspect-auto"');
  });
});

describe("UT-QT-READONLY-HEIGHT (owner 2026-11-30)", () => {
  it("a compact ReadonlyBox is as tall as the compact inputs beside it (h-12)", async () => {
    const { ReadonlyBox } = await import("@/features/quotation/components/ui");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const html = renderToStaticMarkup(createElement(ReadonlyBox, { compact: true, value: "per ct" }));
    expect(html).toContain("h-12");
    expect(html).not.toContain("h-10");
  });
});
