import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { createTRPCUntypedClient, httpBatchLink } from "@trpc/client";
import type { MasterRouter } from "@gem-crm/backend-api-master/src/master/router";
import { isPermissionDenied, loadErrorMessage, osPayableCalls, rangeFieldError, type OsPayableTransport } from "@/features/os-payable/api";
import { OsPayableTable } from "@/features/os-payable/components/os-payable-table";
import { parseListState, stateToSearch, toggleSort, withFilters } from "@/features/os-payable/model";
import type { OsPayableRow } from "@/features/os-payable/types";
import { DEFAULT_VIEW } from "@/features/os-payable/view-prefs";
import { PAYABLE_APPROVED, PURCHASE_THB_OVERDUE, PURCHASE_USD, summary } from "./fixtures";

/**
 * IT-OP-01 (FE-OP-004/006/007): URL state -> master tRPC wire (real `httpBatchLink`, GET /api/master/trpc/osPayable.*)
 * -> typed in-memory service following the SA revision 1 api-contract (strict input, JSON arrays, status filter with counts
 * unaffected by status, search, sort with the doc_no tie-break, paging past the end, payables batch, tRPC error envelope with
 * data.domainCode) -> table. The live check follows once backend BE-OP-005 hands its verified contract over.
 */
type Call = { path: string; input: Record<string, unknown> };
type Answer = { data: unknown } | { error: { domainCode: string; httpStatus: number; code: string; details?: Record<string, number>; fieldErrors?: { path: string; code: string }[] } };

/** A fetch that speaks the tRPC v11 batch protocol (no transformer, as createMasterTrpcClient). */
function trpcFetch(handle: (call: Call) => Answer) {
  const calls: Call[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const parsed = new URL(String(url), "http://localhost");
    expect(init?.method ?? "GET").toBe("GET");
    const paths = parsed.pathname.replace("/api/master/trpc/", "").split(",");
    const inputs = JSON.parse(parsed.searchParams.get("input") ?? "{}") as Record<string, Record<string, unknown> | undefined>;
    let status = 200;
    const body = paths.map((path, index) => {
      const call = { path, input: inputs[String(index)] ?? {} };
      calls.push(call);
      const answer = handle(call);
      if ("data" in answer) return { result: { data: answer.data } };
      const { domainCode, httpStatus, code, details, fieldErrors } = answer.error;
      if (paths.length === 1) status = httpStatus;
      return { error: { message: domainCode, code: -32600, data: { code, httpStatus, domainCode, ...(details ? { details } : {}), ...(fieldErrors ? { fieldErrors } : {}) } } };
    });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  const client = createTRPCUntypedClient<MasterRouter>({ links: [httpBatchLink({ url: "/api/master/trpc", fetch: fetch as never })] });
  const transport: OsPayableTransport = {
    options: (input, signal) => client.query("osPayable.options", input, { signal }),
    rows: (input, signal) => client.query("osPayable.rows", input, { signal }),
    payables: (input, signal) => client.query("osPayable.payables", input, { signal }),
  };
  return { calls, fetch, api: osPayableCalls(transport) };
}

function row(index: number): OsPayableRow {
  const overdue = index % 3 === 0 ? 10 + index : -(index % 10);
  return { ...PURCHASE_THB_OVERDUE, purchaseId: `purchase-${index}`, docNo: `PU2612-${String(index).padStart(4, "0")}`, overdueDays: overdue, status: overdue > 0 ? "OVERDUE" : "OPEN", dueDate: `2026-12-${String((index % 28) + 1).padStart(2, "0")}` };
}

const KNOWN = new Set(["q", "vendorIds", "status", "dueFrom", "dueTo", "sort", "dir", "page", "pageSize"]);
/** Fully paid Purchases due in November (rev 2): listed only with a Due range that covers them. */
const SETTLED_ROWS: OsPayableRow[] = [5, 20].map((day) => ({ ...PURCHASE_THB_OVERDUE, purchaseId: `settled-${day}`, docNo: `PU2611-09${day}`, dueDate: `2026-11-${String(day).padStart(2, "0")}`, overdueDays: 30 - day, status: "SETTLED", balance: "0.00", balanceDoc: "0.00", paid: PURCHASE_THB_OVERDUE.amount, paidDoc: PURCHASE_THB_OVERDUE.amountDoc, pending: "0.00", pendingDoc: "0.00" }));
const invalid = (path: string, code: string): Answer => ({ error: { domainCode: "VALIDATION_ERROR", httpStatus: 400, code: "BAD_REQUEST", fieldErrors: [{ path, code }] } });

function contractServer(options: { denied?: boolean; busy?: boolean } = {}) {
  const all = [PURCHASE_USD, ...Array.from({ length: 40 }, (_, index) => row(index + 1)), ...SETTLED_ROWS];
  return trpcFetch(({ path, input }) => {
    if (options.denied) return { error: { domainCode: "PERMISSION_DENIED", httpStatus: 403, code: "FORBIDDEN" } };
    if (options.busy) return { error: { domainCode: "OS_PAYABLE_BUSY", httpStatus: 503, code: "SERVICE_UNAVAILABLE", details: { retryAfterSeconds: 2 } } };
    const dueFrom = input?.dueFrom as string | undefined;
    const dueTo = input?.dueTo as string | undefined;
    if (dueFrom && !dueTo) return invalid("dueTo", "required");
    if (dueTo && !dueFrom) return invalid("dueFrom", "required");
    if (dueFrom && dueTo && dueTo < dueFrom) return invalid("dueTo", "before_from");
    const inSet = (entry: OsPayableRow) => (dueFrom && dueTo ? entry.dueDate >= dueFrom && entry.dueDate <= dueTo : entry.status !== "SETTLED");
    if (path === "osPayable.options") {
      if (Object.keys(input ?? {}).some((key) => key !== "dueFrom" && key !== "dueTo")) return invalid("", "unrecognized_keys");
      const vendors = new Map(all.filter(inSet).map((entry) => [entry.vendorId, { id: entry.vendorId, code: entry.vendorCode, name: entry.vendorName }]));
      return { data: { companyCurrency: "THB", vendors: [...vendors.values()] } };
    }
    if (path === "osPayable.payables") {
      const purchaseIds = input.purchaseIds;
      if (!Array.isArray(purchaseIds) || purchaseIds.length === 0) return invalid("purchaseIds", "required");
      if (purchaseIds.length > 25) return invalid("purchaseIds", "too_many");
      return { data: { items: purchaseIds.filter((id) => all.some((entry) => entry.purchaseId === id)).map((purchaseId) => ({ purchaseId, payables: purchaseId === PURCHASE_USD.purchaseId ? [PAYABLE_APPROVED] : [], truncated: false })) } };
    }
    if (path !== "osPayable.rows") return { error: { domainCode: "NOT_FOUND", httpStatus: 404, code: "NOT_FOUND" } };
    if (Object.keys(input).some((key) => !KNOWN.has(key))) return invalid("", "unrecognized_keys");
    if (input.vendorIds !== undefined && (!Array.isArray(input.vendorIds) || input.vendorIds.length === 0 || input.vendorIds.length > 50)) return invalid("vendorIds", "invalid");
    if (typeof input.page !== "number" || typeof input.pageSize !== "number") return invalid("page", "invalid_type");
    const q = String(input.q ?? "").toLowerCase();
    const vendors = (input.vendorIds as string[] | undefined) ?? [];
    const matching = all.filter((entry) => inSet(entry) && (!q || `${entry.docNo} ${entry.vendorName} ${entry.firstStoneCode}`.toLowerCase().includes(q)) && (vendors.length === 0 || vendors.includes(entry.vendorId)));
    const unsettled = matching.filter((entry) => entry.status !== "SETTLED");
    const counts = {
      all: matching.length,
      notSettled: unsettled.length,
      overdue: unsettled.filter((entry) => entry.overdueDays > 0).length,
      open: unsettled.filter((entry) => entry.overdueDays <= 0).length,
      dueIn7Days: unsettled.filter((entry) => entry.overdueDays >= -7 && entry.overdueDays <= 0).length,
      settled: matching.length - unsettled.length,
    };
    const status = input.status ?? "all";
    const settled = (entry: { status: string }) => entry.status === "SETTLED";
    let rows = matching.filter((entry) =>
      status === "all" ? true : status === "settled" ? settled(entry) : !settled(entry) && (status === "overdue" ? entry.overdueDays > 0 : status === "open" ? entry.overdueDays <= 0 : status === "dueIn7Days" ? entry.overdueDays >= -7 && entry.overdueDays <= 0 : true),
    );
    const sort = input.sort ?? "dueDate";
    const sign = (input.dir ?? "asc") === "desc" ? -1 : 1;
    rows = [...rows].sort((a, b) => sign * ((sort === "dueDate" ? a.dueDate.localeCompare(b.dueDate) : 0) || a.docNo.localeCompare(b.docNo)));
    const { page, pageSize } = input;
    return { data: { items: rows.slice((page - 1) * pageSize, page * pageSize), total: rows.length, page, pageSize, summary: summary({ counts, excludedNoRate: 0 }) } };
  });
}

describe("IT-OP-01 list flow against the contract (master tRPC wire)", () => {
  it("default: GET osPayable.rows, due date ascending with doc no tie-break, 25 per page, counts over the unfiltered status", async () => {
    const server = contractServer();
    const page = await server.api.rows(parseListState(new URLSearchParams("")));
    expect(server.fetch).toHaveBeenCalledTimes(1);
    expect(String(server.fetch.mock.calls[0][0])).toContain("/api/master/trpc/osPayable.rows");
    expect(server.calls[0].input).toEqual({ page: 1, pageSize: 25 });
    expect(page.total).toBe(41);
    expect(page.items).toHaveLength(25);
    expect(page.items.map((entry) => entry.dueDate)).toEqual([...page.items.map((entry) => entry.dueDate)].sort());
    expect(page.summary.counts.notSettled).toBe(41);
  });

  it("status narrows the rows but not the counts; search and vendors narrow both; sort and page in the URL", async () => {
    const server = contractServer();
    const base = parseListState(new URLSearchParams(""));
    const overdue = await server.api.rows(withFilters(base, { status: "overdue" }));
    expect(overdue.items.every((entry) => entry.status === "OVERDUE")).toBe(true);
    expect(overdue.total).toBe(overdue.summary.counts.overdue);
    expect(overdue.summary.counts.notSettled).toBe(41);
    const searched = await server.api.rows(withFilters(base, { q: "PU2612-0007" }));
    expect(searched.summary.counts.notSettled).toBe(2);
    const byVendor = await server.api.rows(parseListState(new URLSearchParams(`vendorIds=${PURCHASE_USD.vendorId}`)));
    expect(server.calls.at(-1)?.input.vendorIds).toEqual([PURCHASE_USD.vendorId]);
    expect(byVendor.items.every((entry) => entry.vendorId === PURCHASE_USD.vendorId)).toBe(true);
    const sorted = toggleSort(base, "docNo");
    expect(stateToSearch(sorted)).toBe("sort=docNo");
    await server.api.rows(sorted);
    expect(server.calls.at(-1)?.input).toMatchObject({ sort: "docNo", dir: "asc" });
  });

  it("a page past the end returns no items with the real total", async () => {
    const page = await contractServer().api.rows(parseListState(new URLSearchParams("page=9")));
    expect(page.items).toEqual([]);
    expect(page.total).toBe(41);
  });

  it("options: vendors and company currency", async () => {
    const options = await contractServer().api.options(null);
    expect(options.companyCurrency).toBe("THB");
    expect(options.vendors).toContainEqual({ id: PURCHASE_USD.vendorId, code: PURCHASE_USD.vendorCode, name: PURCHASE_USD.vendorName });
  });

  it("payables batch ({ purchaseIds: [] }) for the open rows; unknown Purchases omitted -> table shows them", async () => {
    const server = contractServer();
    const history = await server.api.payables([PURCHASE_USD.purchaseId, "purchase-1", "gone"]);
    expect(server.calls[0]).toEqual({ path: "osPayable.payables", input: { purchaseIds: [PURCHASE_USD.purchaseId, "purchase-1", "gone"] } });
    expect(history.items.map((entry) => entry.purchaseId)).toEqual([PURCHASE_USD.purchaseId, "purchase-1"]);
    const map = new Map(history.items.map((entry) => [entry.purchaseId, { payables: entry.payables, truncated: entry.truncated }]));
    const markup = renderToStaticMarkup(
      createElement(OsPayableTable, {
        rows: [PURCHASE_USD],
        page: 1,
        pageSize: 25,
        prefs: DEFAULT_VIEW,
        sort: { key: "dueDate", dir: "asc" },
        onSort: () => {},
        selected: new Set<string>(),
        onToggle: () => {},
        onTogglePage: () => {},
        summary: summary(),
        canOpenPurchase: true,
        canOpenPayable: true,
        isOpen: () => true,
        onToggleOpen: () => {},
        payables: map,
        payablesLoading: false,
        payablesError: false,
        onRetryPayables: () => {},
        money: (value) => value,
      }),
    );
    expect(markup).toContain("PA2612-0001");
    expect(markup).toContain('href="/account/payable/');
    expect(markup).toContain('href="/purchase-order/purchase/');
  });

  it("rev 2: a Due range lists open and paid Purchases due in it; counts all / settled; options input is the range", async () => {
    const server = contractServer();
    const november = parseListState(new URLSearchParams("dueFrom=2026-11-01&dueTo=2026-11-30"));
    const page = await server.api.rows(november);
    expect(server.calls.at(-1)?.input).toEqual({ page: 1, pageSize: 25, dueFrom: "2026-11-01", dueTo: "2026-11-30" });
    expect(page.items.map((entry) => entry.status)).toEqual(["SETTLED", "SETTLED"]);
    expect(page.summary.counts).toMatchObject({ all: 2, settled: 2, notSettled: 0 });
    const settled = await server.api.rows(withFilters(november, { status: "settled" }));
    expect(server.calls.at(-1)?.input).toMatchObject({ status: "settled" });
    const markup = renderToStaticMarkup(
      createElement(OsPayableTable, {
        rows: settled.items, page: 1, pageSize: 25, prefs: DEFAULT_VIEW, sort: { key: "dueDate", dir: "asc" }, onSort: () => {}, selected: new Set<string>(), onToggle: () => {}, onTogglePage: () => {},
        summary: settled.summary, canOpenPurchase: true, canOpenPayable: true, isOpen: () => false, onToggleOpen: () => {}, payables: undefined, payablesLoading: false, payablesError: false, onRetryPayables: () => {}, money: (value) => value,
      }),
    );
    expect(markup).toContain(">Paid<");
    expect(markup).not.toContain("days overdue");
    const half = await server.api.rows(parseListState(new URLSearchParams("dueTo=2026-11-30")));
    expect(server.calls.at(-1)?.input).toEqual({ page: 1, pageSize: 25 });
    expect(half.total).toBe(41);
    const options = await server.api.options({ dueFrom: "2026-11-01", dueTo: "2026-11-30" });
    expect(server.calls.at(-1)).toEqual({ path: "osPayable.options", input: { dueFrom: "2026-11-01", dueTo: "2026-11-30" } });
    expect(options.vendors.map((entry) => entry.id)).toEqual([PURCHASE_THB_OVERDUE.vendorId]);
  });

  it("rev 2: fieldErrors on dueFrom / dueTo map to the range text", async () => {
    const error = await contractServer().api.options({ dueFrom: "2026-11-30", dueTo: "2026-11-01" }).catch((caught: unknown) => caught);
    expect(rangeFieldError(error)).toBe("Due from must be on or before Due to.");
    expect(loadErrorMessage(error)).toBe("Due from must be on or before Due to.");
  });

  it("tRPC errors: FORBIDDEN PERMISSION_DENIED -> no access; OS_PAYABLE_BUSY -> busy text", async () => {
    const denied = await contractServer({ denied: true }).api.rows(parseListState(new URLSearchParams(""))).catch((caught: unknown) => caught);
    expect(isPermissionDenied(denied)).toBe(true);
    const busy = await contractServer({ busy: true }).api.rows(parseListState(new URLSearchParams(""))).catch((caught: unknown) => caught);
    expect(loadErrorMessage(busy)).toBe("The report is busy. Try again in a moment.");
  });
});
