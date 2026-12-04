import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { stockValueCalls } from "@/features/stock-value/api";
import { StockValueTable } from "@/features/stock-value/components/stock-value-table";
import { parseListState } from "@/features/stock-value/model";
import { DEFAULT_VIEW } from "@/features/stock-value/view-prefs";
import { controlledInventory } from "../load-to-stock/fixtures";
import { LIST_TOTALS, ROW_LIST, valuePage } from "./fixtures";

/**
 * IT-INV-20261204-002-E5: Stock Value's Unit column through the inventory REST adapter. The server answers in the
 * api-contract shape (`unit: "CT" | "PCS"`, no `priceUnit`); the list table shows the unit, not "—".
 */
describe("IT-E5 Stock Value Unit from the contract's `unit`", () => {
  it("a CT card shows Cts and a PCS card shows Pcs in the Unit column", async () => {
    const { priceUnit, ...wire } = ROW_LIST;
    void priceUnit;
    const server = controlledInventory(() => ({ body: valuePage([{ ...wire, unit: "CT" }, { ...wire, cardKey: `SC${"e".repeat(32)}`, unit: "PCS" }] as never) }));
    const page = await stockValueCalls({ fetch: server.fetch, renew: vi.fn(async () => true) }).cards(parseListState(new URLSearchParams("q=5747033")));
    expect(page.items.map((row) => row.priceUnit)).toEqual(["CT", "PCS"]);
    const html = renderToStaticMarkup(
      createElement(StockValueTable, {
        rows: page.items, totals: LIST_TOTALS, page: 1, pageSize: 25, prefs: DEFAULT_VIEW, sort: { key: "stoneCode", dir: "asc" },
        onSort: () => {}, selected: new Set<string>(), onToggle: () => {}, onOpen: () => {},
      }),
    );
    expect(html).toContain(">Cts<");
    expect(html).toContain(">Pcs<");
  });
});
