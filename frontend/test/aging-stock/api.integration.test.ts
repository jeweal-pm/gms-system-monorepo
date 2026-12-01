import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { agingStockCalls, isPermissionDenied } from "@/features/aging-stock/api";
import { AgingStockTable } from "@/features/aging-stock/components/aging-stock-table";
import { activeListSort, pageToClamp, parseListState, stateToSearch, toggleSort, withFilters } from "@/features/aging-stock/model";
import type { AgingRow } from "@/features/aging-stock/types";
import { DEFAULT_VIEW } from "@/features/aging-stock/view-prefs";
import { controlledInventory, envelope } from "../load-to-stock/fixtures";
import { ROW_OLD, ROW_TRANSFER } from "./fixtures";

/**
 * IT-AG-01 (FE-AG-005/006): URL state -> request -> typed in-memory service following the SA revision 1 api-contract
 * (search, location, sort with the stock_id tie-break, paging, out-of-range page, 403) -> table. The live service check
 * follows once backend BE-AG-006 hands its verified contract over.
 */
const renew = vi.fn(async () => true);

function rowFixture(index: number): AgingRow {
  const start = `2025-${String((index % 12) + 1).padStart(2, "0")}-01`;
  return { ...ROW_OLD, stockUuid: `uuid-${index}`, stockId: `26${String(index).padStart(4, "0")}`, agingStartDate: start, agingDays: 400 - index, location: index % 2 ? "Vault" : "Showroom" };
}

function contractServer(options: { denied?: boolean } = {}) {
  const all = [ROW_TRANSFER, ...Array.from({ length: 40 }, (_, index) => rowFixture(index + 1))];
  return controlledInventory((call) => {
    if (options.denied) return { status: 403, body: envelope("PERMISSION_DENIED", { required: "aging-stock:VIEW" }) };
    if (call.path === "/api/inventory/v1/aging-stock/options") return { body: { locations: ["Showroom", "Vault"] } };
    if (call.path !== "/api/inventory/v1/aging-stock/rows") return { status: 404, body: envelope("NOT_FOUND") };
    const q = (call.query.q ?? "").toLowerCase();
    let rows = all.filter((row) => (!call.query.location || row.location.toLowerCase() === call.query.location.toLowerCase()) && (!q || `${row.stockId} ${row.stoneCode} ${row.loadNo} ${row.account}`.toLowerCase().includes(q)));
    const sort = call.query.sort ?? "aging";
    const dir = call.query.dir ?? (sort === "aging" ? "desc" : "asc");
    const sign = dir === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => {
      const primary = sort === "aging" ? a.agingDays - b.agingDays : sort === "stockId" ? a.stockId.localeCompare(b.stockId) : 0;
      return sign * primary || a.stockId.localeCompare(b.stockId);
    });
    const page = Number(call.query.page);
    const pageSize = Number(call.query.pageSize);
    return { body: { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, asOf: "2026-12-01" } };
  });
}

describe("IT-AG-01 list flow against the contract", () => {
  it("default: aging descending, 25 per page, total of the filtered set", async () => {
    const server = contractServer();
    const page = await agingStockCalls({ fetch: server.fetch, renew }).rows(parseListState(new URLSearchParams("")));
    expect(page.total).toBe(41);
    expect(page.items).toHaveLength(25);
    expect(page.items[0].agingDays).toBe(399);
    expect(page.items.map((row) => row.agingDays)).toEqual([...page.items.map((row) => row.agingDays)].sort((a, b) => b - a));
  });

  it("Load date column click -> aging reversed on the wire; search and location narrow; paging", async () => {
    const server = contractServer();
    const calls = agingStockCalls({ fetch: server.fetch, renew });
    const base = parseListState(new URLSearchParams(""));
    const byStart = toggleSort(base, activeListSort(base), "agingStart");
    expect(stateToSearch(byStart)).toBe("sort=agingStart");
    const sorted = await calls.rows(byStart);
    expect(server.calls.at(-1)?.query).toMatchObject({ sort: "aging", dir: "desc" });
    expect(sorted.items[0].agingDays).toBe(399);

    const narrowed = await calls.rows(withFilters(base, { q: "250012" }));
    expect(narrowed.items.map((row) => row.stockId)).toEqual(["250012"]);
    const vault = await calls.rows(withFilters(base, { location: "Vault" }));
    expect(vault.items.every((row) => row.location === "Vault")).toBe(true);

    const second = await calls.rows({ ...base, page: 2 });
    expect(second.items).toHaveLength(16);
  });

  it("a page beyond the last returns no rows with the true total; the UI clamps to page 1", async () => {
    const server = contractServer();
    const state = parseListState(new URLSearchParams("page=9&q=250012"));
    const page = await agingStockCalls({ fetch: server.fetch, renew }).rows(state);
    expect(page.items).toEqual([]);
    expect(pageToClamp(state.page, page.total, state.pageSize)).toBe(1);
  });

  it("the returned rows render in the table", async () => {
    const server = contractServer();
    const page = await agingStockCalls({ fetch: server.fetch, renew }).rows(parseListState(new URLSearchParams("q=250012")));
    const markup = renderToStaticMarkup(createElement(AgingStockTable, { rows: page.items, page: 1, pageSize: 25, prefs: DEFAULT_VIEW, sort: { key: "aging", dir: "desc" }, onSort: () => {}, selected: new Set<string>(), onToggle: () => {}, onTogglePage: () => {}, canOpenLoad: false }));
    expect(markup).toContain("250012");
    expect(markup).toContain("Location change");
  });

  it("403 is a permission denial", async () => {
    const server = contractServer({ denied: true });
    const error = await agingStockCalls({ fetch: server.fetch, renew }).rows(parseListState(new URLSearchParams(""))).catch((caught: unknown) => caught);
    expect(isPermissionDenied(error)).toBe(true);
  });
});
