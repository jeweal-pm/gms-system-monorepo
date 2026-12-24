import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { sidebarSections, type NavDisclosure, type NavEntry, type NavLink } from "@/features/home/navigation";
import { NavLabel } from "@/features/home/sidebar-disclosure";

const all = (): NavEntry[] => sidebarSections.flatMap((section) => section.items);
const find = (id: string) => all().find((item) => item.id === id);

/** Owner 2026-12-18: upcoming menus read grey; menus being built carry a red * after the label. */
describe("sidebar menu stages", () => {
  it("Sale Report and its three reports are upcoming", () => {
    const report = find("sale-report") as NavDisclosure;
    expect(report.stage).toBe("upcoming");
    expect(report.children.map((child) => [child.label, child.stage])).toEqual([
      ["Compare With Costing", "upcoming"],
      ["Shareholder Report", "upcoming"],
      ["Commission Report", "upcoming"],
    ]);
  });

  it("Sale and Dashboard are being built; other menus carry no stage", () => {
    expect((find("sale") as NavLink).stage).toBe("building");
    expect((find("dashboard") as NavLink).stage).toBe("building");
    expect((find("home") as NavLink).stage).toBeUndefined();
    expect((find("quotation") as NavLink | undefined)?.stage).toBeUndefined();
  });

  it("a building label gets a red * (hidden from screen readers, which hear 'in development'); upcoming says 'coming soon'", () => {
    const building = renderToStaticMarkup(createElement(NavLabel, { label: "Sale", stage: "building" }));
    expect(building).toContain('<span aria-hidden="true" class="ml-0.5 align-top text-[length:calc(13px+var(--gms-text-step))] leading-[14px] font-semibold text-[#DF1016]">*</span>');
    expect(building).toContain('<span class="sr-only"> (in development)</span>');
    const upcoming = renderToStaticMarkup(createElement(NavLabel, { label: "Sale Report", stage: "upcoming" }));
    expect(upcoming).toContain("(coming soon)");
    expect(upcoming).not.toContain("#DF1016");
    expect(renderToStaticMarkup(createElement(NavLabel, { label: "Home" }))).toBe('<span class="">Home</span>');
  });
});

describe("upcoming grey wins over the row colour", () => {
  it("UPCOMING_TEXT is important", async () => {
    const { UPCOMING_TEXT } = await import("@/features/home/sidebar-disclosure");
    expect(UPCOMING_TEXT).toBe("text-[#A9A9A9]!");
  });
});
