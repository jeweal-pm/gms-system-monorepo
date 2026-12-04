import { describe, expect, it } from "vitest";
import { APPROVE_MENUS, APPROVE_PERMISSIONS, approveBreadcrumbs, approveMenuFor, approveMenuHref, items, searchPlaceholder } from "@/features/approve-center/menus";

/** UT-AP-01 (FE-AP-002) registry and UT-AP-10 (FE-AP-001) routes / breadcrumbs. */
describe("UT-AP-01 menu registry", () => {
  it("lists 15 items in the sidebar order (owner Q-AP-03; Stock Adjustment FE-SAJ-007; Payable FE-PA-014; Receivable FE-RC-009)", () => {
    expect(APPROVE_MENUS.map((menu) => menu.label)).toEqual([
      "Quotation",
      "Reserve",
      "Memo Receive",
      "Memo Return",
      "Memo Out",
      "Memo Out Return",
      "Purchase Order (PO)",
      "Purchase",
      "Load to Stock",
      "Merge/Split Stock",
      "Transfer Location",
      "Sale",
      "Stock Adjustment",
      "Payable",
      "Receivable",
    ]);
  });

  it("the eight document types, Load to Stock (FE-LS-011), Merge/Split (FE-MS-007), Transfer Location (FE-STL-005) and Sale are available with their procedures", () => {
    const by = Object.fromEntries(APPROVE_MENUS.map((menu) => [menu.slug, menu]));
    const merge = by["merge-split"];
    expect(merge.availability).toBe("available");
    if (merge.availability === "available") expect(merge.documentBase).toBe("/inventory/merge-split");
    const transfer = by["transfer-location"];
    expect(transfer.availability).toBe("available");
    if (transfer.availability === "available") {
      expect(transfer.type).toBe("stock-transfer-location");
      expect(transfer.documentBase).toBe("/inventory/stock-transfer-location");
      expect(transfer.consequence(2)).toContain("2 items move to the new locations");
    }
    const procs = APPROVE_MENUS.flatMap((menu) => (menu.availability === "available" ? [[menu.slug, menu.proc]] : []));
    expect(procs).toEqual([
      ["quotation", "quotation"],
      ["reserve", "reserve"],
      ["memo-receive", "memoReceive"],
      ["memo-return", "memoReturn"],
      ["memo-out", "memoOut"],
      ["memo-out-return", "memoOutReturn"],
      ["purchase-order", "purchaseOrder"],
      ["purchase", "purchase"],
      ["load-to-stock", "loadToStock"],
      ["merge-split", "mergeSplit"],
      ["transfer-location", "stockTransferLocation"],
      ["sale", "sale"],
      ["stock-adjustment", "stockAdjustment"],
      ["payable", "payable"],
      ["receivable", "receivable"],
    ]);
  });

  it("uses the kebab-case approval setting keys as types (G13)", () => {
    expect(APPROVE_MENUS.map((menu) => menu.type)).toEqual([
      "quotation", "reserve", "memo-receive", "memo-return", "memo-out", "memo-out-return", "purchase-order", "purchase", "load-to-stock", "merge-split", "stock-transfer-location", "sale", "stock-adjustment", "payable", "receivable",
    ]);
  });

  it("uses the catalog leaves and parties of the documents", () => {
    expect(APPROVE_MENUS.map((menu) => menu.leaf)).toEqual([
      "quotation", "reserve", "memo-receive", "memo-return", "memo-out", "memo-out-return", "purchase-order", "purchase", "load-to-stock", "merge-split", "stock-transfer-location", "sale", "stock-adjustment", "payable", "receivable",
    ]);
    expect(APPROVE_PERMISSIONS).toContain("stock-transfer-location:APPROVE");
    expect(APPROVE_MENUS.filter((menu) => menu.party === "vendor").map((menu) => menu.slug)).toEqual(["memo-receive", "memo-return", "purchase-order", "purchase", "load-to-stock", "payable"]);
    expect(approveMenuFor("sale")).toMatchObject({ party: "customer", leaf: "sale", type: "sale", proc: "sale" });
    expect(approveMenuFor("stock-adjustment")).toMatchObject({ party: "none", leaf: "stock-adjustment", type: "stock-adjustment", proc: "stockAdjustment", documentBase: "/inventory/stock-adjustment" });
    // lot-based-stock (UT-LOT-FE-09, owner Q3): Quotation, Reserve, Memo Out, Purchase, Memo Return search by Lot; the rest keep the Stock ID.
    expect(searchPlaceholder(approveMenuFor("reserve")!)).toBe("Search no., customer, stone, Lot");
    expect(searchPlaceholder(approveMenuFor("quotation")!)).toBe("Search no., customer, stone, Lot");
    expect(searchPlaceholder(approveMenuFor("memo-out")!)).toBe("Search no., customer, stone, Lot");
    expect(searchPlaceholder(approveMenuFor("memo-return")!)).toBe("Search no., vendor, stone, Lot");
    expect(searchPlaceholder(approveMenuFor("sale")!)).toBe("Search no., customer, stone, Stock ID");
    expect(searchPlaceholder(approveMenuFor("purchase")!)).toBe("Search no., vendor, stone, Lot");
    expect(searchPlaceholder(approveMenuFor("memo-receive")!)).toBe("Search no., vendor, stone, Stock ID");
    expect(searchPlaceholder(approveMenuFor("merge-split")!)).toBe("Search no., stone, Stock ID");
  });

  it("links each document number to its document page", () => {
    const base = (slug: string) => {
      const menu = approveMenuFor(slug);
      return menu && "documentBase" in menu ? menu.documentBase : null;
    };
    expect(base("reserve")).toBe("/pre-sale/reserve");
    expect(base("purchase-order")).toBe("/purchase/purchase-order");
    expect(base("purchase")).toBe("/purchase-order/purchase");
    expect(base("memo-out-return")).toBe("/memo/memo-out-return");
    expect(base("quotation")).toBe("/pre-sale/quotation");
    expect(base("sale")).toBe("/sale/sale");
    expect(base("stock-adjustment")).toBe("/inventory/stock-adjustment");
  });
});

describe("UT-AP-10 routes and breadcrumbs", () => {
  it("builds /approve/<slug> and Home › Approve › {Menu}", () => {
    expect(approveMenuHref("memo-out")).toBe("/approve/memo-out");
    expect(approveBreadcrumbs("reserve")).toEqual([{ label: "Home", href: "/" }, { label: "Approve", href: "/approve" }, { label: "Reserve" }]);
  });

  it("an unknown slug ends with Menu not found", () => {
    expect(approveMenuFor("no-such-menu")).toBeUndefined();
    expect(approveBreadcrumbs("no-such-menu").at(-1)).toEqual({ label: "Menu not found" });
  });
});

describe("UT-AP-01b approve confirm counts (INV-20261204-002 E-1 / E-7)", () => {
  it("one / many / unknown count", () => {
    expect(items(1, "item is", "items are")).toBe("1 item is");
    expect(items(3, "item is", "items are")).toBe("3 items are");
    expect(items(0, "item is", "items are")).toBe("items are");
  });

  it("Sale, Purchase, Payable and Receivable confirms agree in number", () => {
    const consequence = (slug: string) => {
      const menu = approveMenuFor(slug)!;
      if (menu.availability !== "available") throw new Error(slug);
      return menu.consequence;
    };
    expect(consequence("sale")(1)).toBe("Its 1 item is recorded as sold to the customer, and it can no longer be edited.");
    expect(consequence("sale")(0)).toBe("Its items are recorded as sold to the customer, and it can no longer be edited.");
    expect(consequence("purchase")(2)).toBe("Its 2 items are recorded as bought, and it can no longer be edited.");
    expect(consequence("payable")(1)).toBe("Its 1 purchase payment reduces the purchase's outstanding, and it can no longer be edited.");
    expect(consequence("payable")(3)).toBe("Its 3 purchase payments reduce the purchases' outstanding, and it can no longer be edited.");
    expect(consequence("receivable")(1)).toBe("Its 1 sale receipt reduces the sale's outstanding, and it can no longer be edited.");
    expect(consequence("receivable")(2)).toBe("Its 2 sale receipts reduce the sales' outstanding, and it can no longer be edited.");
  });
});
