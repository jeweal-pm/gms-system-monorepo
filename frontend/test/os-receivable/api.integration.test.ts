import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { isPermissionDenied, loadErrorMessage, osReceivableCalls, rangeFieldError } from "@/features/os-receivable/api";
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

const KNOWN = new Set(["q", "customerIds", "status", "dueFrom", "dueTo", "sort", "dir", "page", "pageSize"]);
/** Fully received Sales due in November (rev 2): listed only with a Due range that covers them. */
const SETTLED_ROWS: OsReceivableRow[] = [5, 20].map((day) => ({ ...SALE_THB_OVERDUE, saleId: `settled-${day}`, docNo: `SL2611-09${day}`, dueDate: `2026-11-${String(day).padStart(2, "0")}`, overdueDays: 30 - day, status: "SETTLED", balance: "0.00", balanceDoc: "0.00", received: SALE_THB_OVERDUE.amount, receivedDoc: SALE_THB_OVERDUE.amountDoc, pending: "0.00", pendingDoc: "0.00" }));
const rangeError = (path: string, code: string) => ({ status: 422, body: envelope("VALIDATION_ERROR", { fieldErrors: [{ path, code }] }) });

function contractServer(options: { denied?: boolean } = {}) {
  const all = [SALE_USD, ...Array.from({ length: 40 }, (_, index) => row(index + 1)), ...SETTLED_ROWS];
  return controlledInventory((call) => {
    if (options.denied) return { status: 403, body: envelope("PERMISSION_DENIED") };
    if (call.path === "/api/inventory/v1/os-receivable/receivables") {
      const saleIds = (call.query.saleIds ?? "").split(",").filter(Boolean);
      if (saleIds.length === 0 || saleIds.length > 25) return { status: 422, body: envelope("VALIDATION_ERROR", { fieldErrors: [{ path: "saleIds", code: "too_many" }] }) };
      return { body: { items: saleIds.filter((id) => all.some((entry) => entry.saleId === id)).map((saleId) => ({ saleId, receivables: saleId === SALE_USD.saleId ? [RECEIVABLE_APPROVED] : [], truncated: false })) } };
    }
    const { dueFrom, dueTo } = call.query;
    if (dueFrom && !dueTo) return rangeError("dueTo", "required");
    if (dueTo && !dueFrom) return rangeError("dueFrom", "required");
    if (dueFrom && dueTo && dueTo < dueFrom) return rangeError("dueTo", "before_from");
    const inSet = (entry: OsReceivableRow) => (dueFrom && dueTo ? entry.dueDate >= dueFrom && entry.dueDate <= dueTo : entry.status !== "SETTLED");
    if (call.path === "/api/inventory/v1/os-receivable/options") {
      if (Object.keys(call.query).some((key) => key !== "dueFrom" && key !== "dueTo")) return rangeError("", "unrecognized_keys");
      const customers = new Map(all.filter(inSet).map((entry) => [entry.customerId, { id: entry.customerId, code: entry.customerCode, name: entry.customerName }]));
      return { body: { companyCurrency: "THB", customers: [...customers.values()] } };
    }
    if (call.path !== "/api/inventory/v1/os-receivable/rows") return { status: 404, body: envelope("NOT_FOUND") };
    if (Object.keys(call.query).some((key) => !KNOWN.has(key))) return { status: 422, body: envelope("VALIDATION_ERROR", { fieldErrors: [{ path: "", code: "unrecognized_keys" }] }) };
    const q = (call.query.q ?? "").toLowerCase();
    const matching = all.filter((entry) => inSet(entry) && (!q || `${entry.docNo} ${entry.customerName} ${entry.firstStoneCode}`.toLowerCase().includes(q)));
    const unsettled = matching.filter((entry) => entry.status !== "SETTLED");
    const counts = {
      all: matching.length,
      notSettled: unsettled.length,
      overdue: unsettled.filter((entry) => entry.overdueDays > 0).length,
      open: unsettled.filter((entry) => entry.overdueDays <= 0).length,
      dueIn7Days: unsettled.filter((entry) => entry.overdueDays >= -7 && entry.overdueDays <= 0).length,
      settled: matching.length - unsettled.length,
    };
    const status = call.query.status ?? "all";
    const settled = (entry: { status: string }) => entry.status === "SETTLED";
    let rows = matching.filter((entry) =>
      status === "all" ? true : status === "settled" ? settled(entry) : !settled(entry) && (status === "overdue" ? entry.overdueDays > 0 : status === "open" ? entry.overdueDays <= 0 : status === "dueIn7Days" ? entry.overdueDays >= -7 && entry.overdueDays <= 0 : true),
    );
    const sort = call.query.sort ?? "dueDate";
    const sign = (call.query.dir ?? "asc") === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => sign * ((sort === "dueDate" ? a.dueDate.localeCompare(b.dueDate) : sort === "docNo" ? 0 : 0) || a.docNo.localeCompare(b.docNo)));
    const page = Number(call.query.page);
    const pageSize = Number(call.query.pageSize);
    return { body: { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, summary: summary({ counts, excludedNoRate: 0 }) } };
  });
}

const tableProps = {
  rows: [] as OsReceivableRow[],
  page: 1,
  pageSize: 25,
  prefs: DEFAULT_VIEW,
  sort: { key: "dueDate" as const, dir: "asc" as const },
  onSort: () => {},
  selected: new Set<string>(),
  onToggle: () => {},
  onTogglePage: () => {},
  summary: summary(),
  canOpenSale: true,
  canOpenReceivable: true,
  isOpen: () => false,
  onToggleOpen: () => {},
  receivables: undefined,
  receivablesLoading: false,
  receivablesError: false,
  onRetryReceivables: () => {},
  money: (value: string) => value,
};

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

  it("rev 2: a Due range lists open and settled Sales due in it (no overdue outside); counts all / settled; options keyed by it", async () => {
    const server = contractServer();
    const calls = osReceivableCalls({ fetch: server.fetch, renew });
    const november = parseListState(new URLSearchParams("dueFrom=2026-11-01&dueTo=2026-11-30"));
    const page = await calls.rows(november);
    expect(server.calls.at(-1)?.query).toMatchObject({ dueFrom: "2026-11-01", dueTo: "2026-11-30" });
    expect(server.calls.at(-1)?.query).not.toHaveProperty("status");
    expect(page.items.map((entry) => entry.status)).toEqual(["SETTLED", "SETTLED"]);
    expect(page.summary.counts).toMatchObject({ all: 2, settled: 2, notSettled: 0 });
    const settled = await calls.rows(withFilters(november, { status: "settled" }));
    expect(server.calls.at(-1)?.query).toMatchObject({ status: "settled" });
    expect(settled.total).toBe(2);
    const markup = renderToStaticMarkup(createElement(OsReceivableTable, { ...tableProps, rows: settled.items, summary: settled.summary }));
    expect(markup).toContain(">Received<");
    expect(markup).not.toContain("days overdue");
    const december = await calls.rows(parseListState(new URLSearchParams("dueFrom=2026-12-01&dueTo=2026-12-31")));
    expect(december.items.every((entry) => entry.dueDate >= "2026-12-01")).toBe(true);
    expect(december.summary.counts.settled).toBe(0);
    const half = await calls.rows(parseListState(new URLSearchParams("dueFrom=2026-11-01")));
    expect(server.calls.at(-1)?.query).not.toHaveProperty("dueFrom");
    expect(half.total).toBe(41);
    const options = await calls.options({ dueFrom: "2026-11-01", dueTo: "2026-11-30" });
    expect(server.calls.at(-1)).toMatchObject({ path: "/api/inventory/v1/os-receivable/options", query: { dueFrom: "2026-11-01", dueTo: "2026-11-30" } });
    expect(options.customers.map((entry) => entry.id)).toEqual([SALE_THB_OVERDUE.customerId]);
    await calls.options(null);
    expect(server.calls.at(-1)?.query ?? {}).toEqual({});
  });

  it("rev 2: a 422 on dueFrom / dueTo maps to the range text", async () => {
    const server = contractServer();
    const error = await osReceivableCalls({ fetch: server.fetch, renew }).options({ dueFrom: "2026-11-30", dueTo: "2026-11-01" }).catch((caught: unknown) => caught);
    expect(rangeFieldError(error)).toBe("Due from must be on or before Due to.");
    expect(loadErrorMessage(error)).toBe("Due from must be on or before Due to.");
  });

  it("403 is PERMISSION_DENIED (no-access card)", async () => {
    const error = await osReceivableCalls({ fetch: contractServer({ denied: true }).fetch, renew }).rows(parseListState(new URLSearchParams(""))).catch((caught: unknown) => caught);
    expect(isPermissionDenied(error)).toBe(true);
  });
});
