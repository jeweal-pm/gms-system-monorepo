import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ItemSelectionBar } from "@/features/trade-document/item-selection-bar";

type Props = Parameters<typeof ItemSelectionBar>[0];
const html = (props: Props) => renderToStaticMarkup(createElement(ItemSelectionBar, props));
const text = (props: Props) => html(props).replace(/<[^>]+>/g, "");

/** Collects the buttons of the bar's element tree (label → onClick). */
function buttons(props: Props) {
  const found = new Map<string, () => void>();
  const textOf = (node: ReactNode): string =>
    typeof node === "string" || typeof node === "number" ? String(node) : Array.isArray(node) ? node.map(textOf).join("") : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "";
  const walk = (node: ReactNode) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!isValidElement<{ children?: ReactNode; onClick?: () => void; "aria-label"?: string }>(node)) return;
    if (node.type === "button") found.set((node.props["aria-label"] ?? textOf(node.props.children)).trim(), node.props.onClick!);
    walk(node.props.children);
  };
  walk(ItemSelectionBar(props));
  return found;
}

// Owner 2026-12-16: once every row is ticked, "Select all" turns into "Clear selection" so one click clears it.
describe("ItemSelectionBar", () => {
  it("renders nothing while no row is ticked", () => {
    expect(html({ count: 0, total: 5, onSelectAll: vi.fn(), onClear: vi.fn() })).toBe("");
  });

  it("offers Select all while only some rows are ticked", () => {
    const props = { count: 1, total: 5, onSelectAll: vi.fn(), onClear: vi.fn(), onRemove: vi.fn() };
    expect(text(props)).toContain("1 selected");
    const b = buttons(props);
    b.get("Select all (5)")!();
    expect(props.onSelectAll).toHaveBeenCalledOnce();
    b.get("Clear selection")!(); // the ✕ button
    expect(props.onClear).toHaveBeenCalledOnce();
  });

  it("switches to Clear selection when every row is ticked", () => {
    const props = { count: 5, total: 5, onSelectAll: vi.fn(), onClear: vi.fn(), onRemove: vi.fn() };
    expect(text(props)).toContain("All 5 selected");
    expect(text(props)).not.toContain("Select all");
    const b = buttons(props);
    expect([...b.keys()]).toEqual(["Clear selection", "Remove"]);
    b.get("Remove")!();
    expect(props.onRemove).toHaveBeenCalledOnce();
  });

  it("hides Remove when the page cannot remove rows", () => {
    expect(text({ count: 2, total: 5, onSelectAll: vi.fn(), onClear: vi.fn() })).not.toContain("Remove");
  });

  it.each([
    "src/features/quotation/components/QuotationForm.tsx",
    "src/features/memo-receive/components/MemoReceiveForm.tsx",
    "src/features/purchase-order/components/PurchaseOrderForm.tsx",
    "src/features/trade-document/document-form.tsx",
    "src/features/load-to-stock/components/LoadToStockPage.tsx",
    "src/features/merge-split/components/MergeSplitPage.tsx",
    "src/features/stock-transfer-location/components/StockTransferLocationPage.tsx",
    "src/features/stock-adjustment/components/StockAdjustmentPage.tsx",
  ])("%s uses the selection bar", (path) => {
    const src = readFileSync(path, "utf8");
    expect(src).toContain("<ItemSelectionBar");
    expect(src).not.toMatch(/Remove \{\w+\.size\} selected/);
  });
});

// Owner 2026-12-16: report pages use the same bar inline, with Print / Excel after the link and no Remove.
describe("ItemSelectionBar on report pages", () => {
  it("allSelected overrides the count check and actions render after the link", () => {
    const props = { count: 4, total: 3, allSelected: false, onSelectAll: vi.fn(), onClear: vi.fn(), inline: true, actions: createElement("span", null, "PRINT-EXCEL") };
    const out = html(props);
    expect(out).toContain("Select all (3)");
    expect(out).toContain("PRINT-EXCEL");
    expect(out).not.toContain("absolute inset-0");
    expect(out).not.toContain("Remove");
    expect(text({ ...props, allSelected: true })).toContain("All 4 selected");
  });
});

// Owner 2026-12-16: Select all / Clear selection are underlined on hover only.
describe("ItemSelectionBar link style", () => {
  it("underlines the link on hover only", () => {
    const out = html({ count: 1, total: 3, onSelectAll: vi.fn(), onClear: vi.fn() });
    expect(out).toContain("hover:underline");
    expect(out).not.toMatch(/class="[^"]*(?<![:-])underline /);
  });
});

// Owner 2026-12-16: O/S Payable / Receivable use "Select all n matching" ⇄ "Deselect all n matching" with Pay / Receive Now.
describe("ItemSelectionBar on O/S Payable and O/S Receivable", () => {
  const labels = { selectAll: "Select all 3 matching", clear: "Deselect all 3 matching", allCount: "3 selected" };
  it("uses the report wording", () => {
    expect(text({ count: 1, total: 3, onSelectAll: vi.fn(), onClear: vi.fn(), labels, inline: true })).toContain("1 selected·Select all 3 matching");
    const all = { count: 3, total: 3, onSelectAll: vi.fn(), onClear: vi.fn(), labels, inline: true };
    expect(text(all)).toContain("3 selected·Deselect all 3 matching");
    buttons(all).get("Deselect all 3 matching")!();
    expect(all.onClear).toHaveBeenCalledOnce();
  });

  it.each([
    ["src/features/os-payable/components/os-payable-list-page.tsx", "Pay Now"],
    ["src/features/os-receivable/components/os-receivable-list-page.tsx", "Receive Now"],
  ])("%s swaps the filter row for the selection bar", (path, action) => {
    const src = readFileSync(path, "utf8");
    expect(src).toContain("<ItemSelectionBar");
    expect(src).toContain("Deselect all ${rows.length} matching");
    expect(src).toContain(`label: "${action}"`);
    expect(src).not.toContain("onRemove=");
  });
});
