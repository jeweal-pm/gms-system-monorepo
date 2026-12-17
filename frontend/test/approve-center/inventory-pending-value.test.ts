import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApprovalTable } from "@/features/approve-center/components/ApprovalTable";
import { mergeSplitDetail, toPendingItem } from "@/features/approve-center/inventory";
import { approveMenuFor, type AvailableMenu } from "@/features/approve-center/menus";
import { DEFAULT_SORT, toApprovalRow } from "@/features/approve-center/model";
import { pendingPageSchema } from "@/features/load-to-stock/types";

/** INV-20261217-002 (option 1, owner 2026-12-17): no "0.00 THB" for rows without a value; Merge/Split says what it converts. */
const base = { docDate: "2026-12-17", partyName: "", submittedAt: "2026-12-17T03:14:12.545Z", submittedByName: "Ann", revisionCount: 0, version: 2 };
const split = { ...base, id: "ms-1", docNo: "MS-1", mode: "SPLIT", sourceCount: 1, resultCount: 2, totalPcs: 4, totalWeightCt: "4.000" };
const merge = { ...base, id: "ms-2", docNo: "MS-2", mode: "MERGE", sourceCount: 2, resultCount: 1, totalPcs: 4, totalWeightCt: "1.070" };
const transfer = { ...base, id: "st-2", docNo: "ST-2", partyName: "MT-2026-12-17-ST", totalPcs: 1, totalWeightCt: "1.000", lineCount: 1 };

function html(slug: string, items: unknown[]) {
  const menu = approveMenuFor(slug) as AvailableMenu;
  const menuType = menu.type;
  const page = pendingPageSchema.parse({ items, nextCursor: null });
  const rows = page.items.map((item) => toApprovalRow(toPendingItem(item, "THB", menuType)));
  const noop = () => undefined;
  return renderToStaticMarkup(
    createElement(ApprovalTable, {
      menu, rows, sort: DEFAULT_SORT, onSort: noop, selected: new Set<string>(), onToggleRow: noop, onToggleAll: noop,
      busyIds: new Set<string>(), locked: false, errors: new Map(), onApprove: noop, onReject: noop, onRevise: noop, onOpen: noop,
    }),
  );
}

describe("INV-20261217-002 Approve Center rows without a value", () => {
  it("Merge/Split rows keep mode and counts from the pending row and name the conversion in Detail", () => {
    const page = pendingPageSchema.parse({ items: [split, merge], nextCursor: null });
    expect(page.items[0]).toMatchObject({ mode: "SPLIT", sourceCount: 1, resultCount: 2 });
    expect(mergeSplitDetail(page.items[0]!)).toBe("Split · 1 → 2 stocks");
    expect(mergeSplitDetail(page.items[1]!)).toBe("Merge · 2 → 1 stock");
    expect(mergeSplitDetail({ mode: "MERGE" })).toBe("Merge");
    expect(mergeSplitDetail({})).toBeNull();
    expect(toPendingItem(page.items[0]!, "THB", "merge-split")).toMatchObject({ party: { name: "Split · 1 → 2 stocks" }, grandTotal: "" });
  });

  it("Merge/Split and Transfer rows show — in Value, never 0.00 THB", () => {
    const ms = html("merge-split", [split, merge]);
    expect(ms).toContain("Split · 1 → 2 stocks");
    expect(ms).toContain("Merge · 2 → 1 stock");
    expect(ms).not.toContain("0.00 THB");
    const st = html("transfer-location", [transfer]);
    expect(st).toContain("MT-2026-12-17-ST");
    expect(st).not.toContain("0.00 THB");
    expect(st).toContain("—");
  });

  it("rows that carry a value still show it (Sale value + currency, Load to Stock valueBase)", () => {
    expect(toPendingItem(pendingPageSchema.parse({ items: [{ ...transfer, value: "1225.15", currency: "USD" }], nextCursor: null }).items[0]!, "THB", "sale").grandTotal).toBe("1225.15");
    const load = html("load-to-stock", [{ ...transfer, partyName: "Siam Gems", valueBase: "800.00" }]);
    expect(load).toContain("800.00 THB");
  });
});
