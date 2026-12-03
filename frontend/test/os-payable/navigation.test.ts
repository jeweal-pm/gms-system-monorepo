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
import { OS_PAYABLE_HREF, OS_PAYABLE_MENU_KEY, OS_PAYABLE_NAV_ID } from "@/features/os-payable/model";
import { OS_RECEIVABLE_HREF } from "@/features/os-receivable/model";

/** UT-OP-10 (FE-OP-011): Account › Account Outstanding › O/S Payable opens the real page, gated by `outstanding-payable`. */
const account = sidebarSections.find((section) => section.id === "account");
const outstanding = account?.items.find((item) => item.kind === "disclosure" && item.id === "account-outstanding") as NavDisclosure;
const payable = outstanding.children.find((item) => item.id === OS_PAYABLE_NAV_ID) as NavLink;
const receivable = outstanding.children.find((item) => item.id === "os-receivable") as NavLink;

describe("UT-OP-10 navigation", () => {
  it("O/S Payable opens its route; O/S Receivable link unchanged; order kept", () => {
    expect(OS_PAYABLE_HREF).toBe("/account/account-outstanding/payable");
    expect(REAL_PAGE_HREFS["os-payable"]).toBe(OS_PAYABLE_HREF);
    expect(payable.href).toBe(OS_PAYABLE_HREF);
    expect(navigationHref({ label: "O/S Payable", slug: "os-payable" })).toBe(OS_PAYABLE_HREF);
    expect(navigationLabelFor(OS_PAYABLE_HREF)).toBe("O/S Payable");
    expect(isNavItemActive(payable, OS_PAYABLE_HREF)).toBe(true);
    expect(isNavItemActive(payable, OS_RECEIVABLE_HREF)).toBe(false);
    expect(receivable.href).toBe(OS_RECEIVABLE_HREF);
    expect(outstanding.children.map((item) => item.id)).toEqual(["os-payable", "os-receivable"]);
  });

  it("gated by the outstanding-payable leaf (VIEW)", () => {
    expect(menuKeyFor(OS_PAYABLE_NAV_ID)).toBe(OS_PAYABLE_MENU_KEY);
    expect(payable.permission).toEqual([OS_PAYABLE_MENU_KEY]);
    const ids = (permissions: string[]) => visibleSections(sidebarSections, (permission) => canViewWith({ isSuperAdmin: false, permissions }, permission)).flatMap((section) => section.items.flatMap((item) => (item.kind === "disclosure" ? item.children.map((child) => child.id) : [item.id])));
    expect(ids(["outstanding-payable:VIEW"])).toContain("os-payable");
    expect(ids(["outstanding-payable:PRINT"])).not.toContain("os-payable");
    expect(ids(["outstanding-receivable:VIEW"])).not.toContain("os-payable");
  });

  it("Home Account card links the same page", () => {
    const all = visibleHomeCards(homeCards, (permission) => canViewWith({ isSuperAdmin: true, permissions: "ALL" }, permission));
    const blocks = all.find((entry) => entry.id === "account")?.blocks ?? [];
    const links = blocks.flatMap((block) => block.links.map((entry) => [entry.label, entry.href]));
    expect(links).toContainEqual(["O/S Payable", OS_PAYABLE_HREF]);
    expect(links).toContainEqual(["O/S Receivable", OS_RECEIVABLE_HREF]);
  });
});
