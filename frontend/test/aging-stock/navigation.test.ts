import { describe, expect, it } from "vitest";
import { AGING_STOCK_HREF, AGING_STOCK_MENU_KEY } from "@/features/aging-stock/model";
import {
  canViewWith,
  homeCards,
  isNavItemActive,
  menuKeyFor,
  moduleBreadcrumbs,
  navigationHref,
  navigationLabelFor,
  REAL_PAGE_HREFS,
  retiredModuleHref,
  sidebarSections,
  visibleHomeCards,
  visibleSections,
  type NavLink,
} from "@/features/home/navigation";

/** UT-AG-06 (FE-AG-009): Report › Closing Stock becomes Aging Stock with its own page and the `aging-stock` leaf. */
const report = sidebarSections.find((section) => section.id === "report");
const aging = report?.items.find((item) => item.kind === "link" && item.id === "aging-stock") as NavLink;

describe("UT-AG-06 menu", () => {
  it("Report holds Stock Movement, Aging Stock, Sale Report; no Closing Stock left", () => {
    expect(report?.items.map((item) => item.label)).toEqual(["Stock Movement", "Aging Stock", "Sale Report"]);
    const text = JSON.stringify(sidebarSections);
    expect(text).not.toMatch(/closing-stock|Closing Stock/);
  });

  it("Aging Stock opens its real page and is gated by the aging-stock leaf", () => {
    expect(AGING_STOCK_MENU_KEY).toBe("aging-stock");
    expect(aging.href).toBe(AGING_STOCK_HREF);
    expect(REAL_PAGE_HREFS["aging-stock"]).toBe("/report/aging-stock");
    expect(navigationHref({ label: "Aging Stock", slug: "aging-stock" })).toBe(AGING_STOCK_HREF);
    expect(navigationLabelFor(AGING_STOCK_HREF)).toBe("Aging Stock");
    expect(aging.permission).toEqual(["aging-stock"]);
    expect(menuKeyFor("aging-stock")).toBe("aging-stock");
    expect(menuKeyFor("closing-stock-primary")).toBeUndefined();
    expect(isNavItemActive(aging, AGING_STOCK_HREF)).toBe(true);
  });

  it("visibility follows aging-stock VIEW only", () => {
    const mine = (permissions: string[]) => ({ isSuperAdmin: false, permissions });
    const ids = (permissions: string[]) => visibleSections(sidebarSections, (permission) => canViewWith(mine(permissions), permission)).flatMap((section) => section.items).map((item) => item.id);
    expect(ids(["aging-stock:VIEW"])).toContain("aging-stock");
    expect(ids(["aging-stock:PRINT"])).not.toContain("aging-stock");
    expect(ids(["closing-stock-primary:VIEW", "closing-stock-consignment:VIEW"])).not.toContain("aging-stock");
  });

  it("Home Report card shows Aging Stock as its own block with the same link", () => {
    const all = visibleHomeCards(homeCards, (permission) => canViewWith({ isSuperAdmin: true, permissions: "ALL" }, permission));
    const blocks = all.find((entry) => entry.id === "report")?.blocks ?? [];
    expect(blocks.map((block) => block.links.map((entry) => [entry.label, entry.href]))).toContainEqual([["Aging Stock", AGING_STOCK_HREF]]);
  });

  it("the old /modules/closing-stock placeholder redirects to the real page", () => {
    expect(retiredModuleHref("closing-stock")).toBe(AGING_STOCK_HREF);
    expect(retiredModuleHref("toString")).toBeUndefined();
    expect(retiredModuleHref("aging-stock")).toBeUndefined();
    expect(moduleBreadcrumbs("aging-stock").label).toBeNull();
  });
});
