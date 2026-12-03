import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isPermissionDenied, osReceivableCalls } from "@/features/os-receivable/api";
import { OsReceivableTable } from "@/features/os-receivable/components/os-receivable-table";
import { parseListState, stateToSearch, toggleSort, withFilters } from "@/features/os-receivable/model";
import type { OsReceivableRow } from "@/features/os-receivable/types";
import { DEFAULT_VIEW } from "@/features/os-receivable/view-prefs";
import { controlledInventory, envelope } from "../load-to-stock/fixtures";
import { RECEIVABLE_APPROVED, SALE_THB_OVERDUE, SALE_USD, summary } from "./fixtures";

/**
 * IT-OR-01 (FE-OR-004/006/007): URL state -> request -> typed in-memory service following the SA revision 1 api-contract
 * (status filter with counts unaffected by status, search, sort with the doc_no tie-break, paging past the end, receivables
 * batch, strict 422, 403) -> table. The live check follows once backend BE-OR-005 hands its verified contract over.
 */
const renew = vi.fn(async () => true);

function row(index: number): OsReceivableRow {
  const overdue = index % 3 === 0 ? 10 + index : -(index % 10);
  return { ...SALE_THB_OVERDUE, saleId: `sale-${index}`, docNo: `SL2612-${String(index).padStart(4, "0")}`, overdueDays: overdue, status: overdue > 0 ? "OVERDUE" : "OPEN", dueDate: `2026-12-${String((index % 28) + 1).padStart(2, "0")}` };
}

const KNOWN = new Set(["q", "customerIds", "status", "from", "to", "sort", "dir", "page", "pageSize"]);

function contractServer(options: { denied?: boolean } = {}) {
  const all = [SALE_USD, ...Array.from({ length: 40 }, (_, index) => row(index + 1))];
  return controlledInventory((call) => {
    if (options.denied) return { status: 403, body: envelope("PERMISSION_DENIED") };
    if (call.path === "/api/inventory/v1/os-receivable/receivables") {
      const saleIds = (call.query.saleIds ?? "").split(",").filter(Boolean);
      if (saleIds.length === 0 || saleIds.length > 25) return { status: 422, body: envelope("VALIDATION_ERROR", { fieldErrors: [{ path: "saleIds", code: "too_many" }] }) };
      return { body: { items: saleIds.filter((id) => all.some((entry) => entry.saleId === id)).map((saleId) => ({ saleId, receivables: saleId === SALE_USD.saleId ? [RECEIVABLE_APPROVED] : [], truncated: false })) } };
    }
    if (call.path !== "/api/inventory/v1/os-receivable/rows") return { status: 404, body: envelope("NOT_FOUND") };
    if (Object.keys(call.query).some((key) => !KNOWN.has(key))) return { status: 422, body: envelope("VALIDATION_ERROR", { fieldErrors: [{ path: "", code: "unrecognized_keys" }] }) };
    const q = (call.query.q ?? "").toLowerCase();
    const matching = all.filter((entry) => !q || `${entry.docNo} ${entry.customerName} ${entry.firstStoneCode}`.toLowerCase().includes(q));
    const counts = {
      notSettled: matching.length,
      overdue: matching.filter((entry) => entry.overdueDays > 0).length,
      open: matching.filter((entry) => entry.overdueDays <= 0).length,
      dueIn7Days: matching.filter((entry) => entry.overdueDays >= -7 && entry.overdueDays <= 0).length,
    };
    const status = call.query.status ?? "notSettled";
    let rows = matching.filter((entry) => (status === "overdue" ? entry.overdueDays > 0 : status === "open" ? entry.overdueDays <= 0 : status === "dueIn7Days" ? entry.overdueDays >= -7 && entry.overdueDays <= 0 : true));
    const sort = call.query.sort ?? "dueDate";
    const sign = (call.query.dir ?? "asc") === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => sign * ((sort === "dueDate" ? a.dueDate.localeCompare(b.dueDate) : sort === "docNo" ? 0 : 0) || a.docNo.localeCompare(b.docNo)));
    const page = Number(call.query.page);
    const pageSize = Number(call.query.pageSize);
    return { body: { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, summary: summary({ counts, excludedNoRate: 0 }) } };
  });
}

describe("IT-OR-01 list flow against the contract", () => {
  it("default: due date ascending with doc no tie-break, 25 per page, counts over the unfiltered status", async () => {
    const calls = osReceivableCalls({ fetch: contractServer().fetch, renew });
    const page = await calls.rows(parseListState(new URLSearchParams("")));
    expect(page.total).toBe(41);
    expect(page.items).toHaveLength(25);
    expect(page.items.map((entry) => entry.dueDate)).toEqual([...page.items.map((entry) => entry.dueDate)].sort());
    expect(page.summary.counts.notSettled).toBe(41);
  });

  it("status narrows the rows but not the counts; search narrows both; sort and page in the URL", async () => {
    const server = contractServer();
    const calls = osReceivableCalls({ fetch: server.fetch, renew });
    const base = parseListState(new URLSearchParams(""));
    const overdue = await calls.rows(withFilters(base, { status: "overdue" }));
    expect(overdue.items.every((entry) => entry.status === "OVERDUE")).toBe(true);
    expect(overdue.total).toBe(overdue.summary.counts.overdue);
    expect(overdue.summary.counts.notSettled).toBe(41);
    const searched = await calls.rows(withFilters(base, { q: "SL2612-0007" }));
    expect(searched.summary.counts.notSettled).toBe(2);
    const sorted = toggleSort(base, "docNo");
    expect(stateToSearch(sorted)).toBe("sort=docNo");
    await calls.rows(sorted);
    expect(server.calls.at(-1)?.query).toMatchObject({ sort: "docNo", dir: "asc" });
  });

  it("a page past the end returns no items with the real total", async () => {
    const page = await osReceivableCalls({ fetch: contractServer().fetch, renew }).rows(parseListState(new URLSearchParams("page=9")));
    expect(page.items).toEqual([]);
    expect(page.total).toBe(41);
  });

  it("receivables batch for the open rows; unknown Sales omitted -> table shows them", async () => {
    const calls = osReceivableCalls({ fetch: contractServer().fetch, renew });
    const history = await calls.receivables([SALE_USD.saleId, "sale-1", "gone"]);
    expect(history.items.map((entry) => entry.saleId)).toEqual([SALE_USD.saleId, "sale-1"]);
    const map = new Map(history.items.map((entry) => [entry.saleId, { receivables: entry.receivables, truncated: entry.truncated }]));
    const markup = renderToStaticMarkup(
      createElement(OsReceivableTable, {
        rows: [SALE_USD],
        page: 1,
        pageSize: 25,
        prefs: DEFAULT_VIEW,
        sort: { key: "dueDate", dir: "asc" },
        onSort: () => {},
        selected: new Set<string>(),
        onToggle: () => {},
        onTogglePage: () => {},
        summary: summary(),
        canOpenSale: true,
        canOpenReceivable: true,
        isOpen: () => true,
        onToggleOpen: () => {},
        receivables: map,
        receivablesLoading: false,
        receivablesError: false,
        onRetryReceivables: () => {},
        money: (value) => value,
      }),
    );
    expect(markup).toContain("RC2612-0001");
    expect(markup).toContain('href="/account/receivable/');
  });

  it("403 is PERMISSION_DENIED (no-access card)", async () => {
    const error = await osReceivableCalls({ fetch: contractServer({ denied: true }).fetch, renew }).rows(parseListState(new URLSearchParams(""))).catch((caught: unknown) => caught);
    expect(isPermissionDenied(error)).toBe(true);
  });
});
