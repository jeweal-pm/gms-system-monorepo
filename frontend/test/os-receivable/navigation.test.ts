import { describe, expect, it } from "vitest";
import {
  canViewWith,
  homeCards,
  isNavItemActive,
  menuKeyFor,
  navigationHref,
  navigationLabelFor,
  REAL_PAGE_HREFS,
  sidebarSections,
  visibleHomeCards,
  visibleSections,
  type NavDisclosure,
  type NavLink,
} from "@/features/home/navigation";
import { OS_RECEIVABLE_HREF, OS_RECEIVABLE_MENU_KEY, OS_RECEIVABLE_NAV_ID } from "@/features/os-receivable/model";

/** UT-OR-10 (FE-OR-010): Account › Account Outstanding › O/S Receivable opens the real page, gated by `outstanding-receivable`. */
const account = sidebarSections.find((section) => section.id === "account");
const outstanding = account?.items.find((item) => item.kind === "disclosure" && item.id === "account-outstanding") as NavDisclosure;
const receivable = outstanding.children.find((item) => item.id === OS_RECEIVABLE_NAV_ID) as NavLink;
const payable = outstanding.children.find((item) => item.id === "os-payable") as NavLink;

describe("UT-OR-10 navigation", () => {
  it("O/S Receivable opens its route; O/S Payable opens its own page", () => {
    expect(OS_RECEIVABLE_HREF).toBe("/account/account-outstanding/receivable");
    expect(REAL_PAGE_HREFS["os-receivable"]).toBe(OS_RECEIVABLE_HREF);
    expect(receivable.href).toBe(OS_RECEIVABLE_HREF);
    expect(navigationHref({ label: "O/S Receivable", slug: "os-receivable" })).toBe(OS_RECEIVABLE_HREF);
    expect(navigationLabelFor(OS_RECEIVABLE_HREF)).toBe("O/S Receivable");
    expect(isNavItemActive(receivable, OS_RECEIVABLE_HREF)).toBe(true);
    // os-payable FE-OP-011: O/S Payable now opens its own page.
    expect(payable.href).toBe("/account/account-outstanding/payable");
  });

  it("gated by the outstanding-receivable leaf (VIEW)", () => {
    expect(menuKeyFor(OS_RECEIVABLE_NAV_ID)).toBe(OS_RECEIVABLE_MENU_KEY);
    expect(receivable.permission).toEqual([OS_RECEIVABLE_MENU_KEY]);
    const ids = (permissions: string[]) => visibleSections(sidebarSections, (permission) => canViewWith({ isSuperAdmin: false, permissions }, permission)).flatMap((section) => section.items.flatMap((item) => (item.kind === "disclosure" ? item.children.map((child) => child.id) : [item.id])));
    expect(ids(["outstanding-receivable:VIEW"])).toContain("os-receivable");
    expect(ids(["outstanding-receivable:PRINT"])).not.toContain("os-receivable");
  });

  it("Home Account card links the same page", () => {
    const all = visibleHomeCards(homeCards, (permission) => canViewWith({ isSuperAdmin: true, permissions: "ALL" }, permission));
    const blocks = all.find((entry) => entry.id === "account")?.blocks ?? [];
    const links = blocks.flatMap((block) => block.links.map((entry) => [entry.label, entry.href]));
    expect(links).toContainEqual(["O/S Receivable", OS_RECEIVABLE_HREF]);
  });
});
