import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadToStockCalls } from "@/features/load-to-stock/api";
import { mergeSplitCalls } from "@/features/merge-split/api";
import { receivableCalls } from "@/features/receivable/api";
import { saleCalls } from "@/features/sale/api";
import { adjustmentCalls } from "@/features/stock-adjustment/api";
import { stockTransferCalls } from "@/features/stock-transfer-location/api";
import { DEFAULT_FILTERS, listFields, countsInput, DAYBOOK, printRows, SELECTION_CAP, selectionReducer } from "@/features/trade-document/daybook/model";
import { daybookInput, daybookQueryOptions, daybookState } from "@/features/trade-document/document-api";
import { createMasterTrpcClient } from "@/lib/master-trpc";

/**
 * daybook-filters IT-DB-01: the Daybook's list and counts over a fake transport that follows the SA contract
 * (master tRPC input objects; inventory query strings with a comma `statuses`), Load more by cursor, and the printed
 * rows built from the loaded pages (no print endpoint, SA-DBK-11).
 */

const COUNTS = { counts: { DRAFT: 3, PENDING_APPROVAL: 2, REVISION_REQUESTED: 1, APPROVED: 14, REJECTED: 0 }, total: 20 };
const filters = { ...DEFAULT_FILTERS, from: "2026-12-01", to: "2026-12-31", partyId: "11111111-1111-4111-8111-111111111111", sort: "oldest" as const, off: ["approve" as const, "draft" as const] };

type Sent = { url: URL };
function inventoryServer(reply: (url: URL) => unknown) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    sent.push({ url });
    return new Response(JSON.stringify(reply(url)), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof globalThis.fetch;
  return { sent, deps: { fetch, renew: async () => false } };
}

describe("IT-DB-01 inventory: list filters and /daybook-counts", () => {
  it("Sale sends customerId, statuses (comma list), sort and the date range; counts parse", async () => {
    const saleItem = { id: "s1", docNo: "SL-1", docDate: "2026-12-02", status: "PENDING_APPROVAL", reviewNote: null, customerName: "Aom", lineCount: 1, totalPcs: 1, totalWeightCt: "1.000", grandTotal: "500.00", currency: "USD", autoApproved: false };
    const server = inventoryServer((url) => (url.pathname.endsWith("/daybook-counts") ? COUNTS : { items: [saleItem], nextCursor: "c2" }));
    const calls = saleCalls(server.deps);
    const page = await calls.list(null, listFields(filters, DAYBOOK.sale.partyKey, true));
    const list = server.sent[0]!.url;
    expect(list.pathname).toBe("/api/inventory/v1/sale");
    expect(Object.fromEntries(list.searchParams)).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
      customerId: filters.partyId,
      sort: "oldest",
      statuses: "PENDING_APPROVAL,REVISION_REQUESTED,REJECTED",
      limit: "50",
      deleted: "false",
    });
    expect(page.nextCursor).toBe("c2");

    await expect(calls.daybookCounts(countsInput(filters, DAYBOOK.sale.partyKey))).resolves.toEqual(COUNTS);
    const counts = server.sent[1]!.url;
    expect(counts.pathname).toBe("/api/inventory/v1/sale/daybook-counts");
    expect(Object.fromEntries(counts.searchParams)).toEqual({ from: "2026-12-01", to: "2026-12-31", customerId: filters.partyId });
  });

  it("each module calls its own /daybook-counts with its party key (or none)", async () => {
    const server = inventoryServer(() => COUNTS);
    await receivableCalls(server.deps).daybookCounts(countsInput(filters, DAYBOOK.receivable.partyKey));
    await loadToStockCalls(server.deps).daybookCounts(countsInput(filters, DAYBOOK.loadToStock.partyKey));
    await mergeSplitCalls(server.deps).daybookCounts(countsInput(filters, DAYBOOK.mergeSplit.partyKey));
    await adjustmentCalls(server.deps).daybookCounts(countsInput(filters, DAYBOOK.stockAdjustment.partyKey));
    await stockTransferCalls(server.deps).daybookCounts(countsInput(filters, DAYBOOK.stockTransfer.partyKey));
    expect(server.sent.map(({ url }) => `${url.pathname}?${url.searchParams}`)).toEqual([
      `/api/inventory/v1/receivable/daybook-counts?from=2026-12-01&to=2026-12-31&customerId=${filters.partyId}`,
      `/api/inventory/v1/load-to-stock/daybook-counts?from=2026-12-01&to=2026-12-31&vendorId=${filters.partyId}`,
      "/api/inventory/v1/merge-split/daybook-counts?from=2026-12-01&to=2026-12-31",
      "/api/inventory/v1/stock-adjustment/daybook-counts?from=2026-12-01&to=2026-12-31",
      "/api/inventory/v1/stock-transfer-location/daybook-counts?from=2026-12-01&to=2026-12-31",
    ]);
  });

  it("All time with every chip on sends no range and no statuses", async () => {
    const server = inventoryServer(() => ({ items: [], nextCursor: null }));
    await stockTransferCalls(server.deps).list({ fields: listFields(DEFAULT_FILTERS, null, true) });
    const params = Object.fromEntries(server.sent[0]!.url.searchParams);
    expect(params).toEqual({ deleted: "false", limit: "50", sort: "newest" });
  });

  it("a counts body that breaks the contract is refused", async () => {
    const server = inventoryServer(() => ({ counts: { DRAFT: 1 }, total: 1 }));
    await expect(mergeSplitCalls(server.deps).daybookCounts({})).rejects.toBeTruthy();
  });

  it("Load to Stock rows carry grandTotal + currency into the printed rows (optional until the server sends them)", async () => {
    const base = { docDate: "2026-12-01", status: "APPROVED", vendorName: "Vee", rowCount: 1, totalWeightCt: "1.000", autoApproved: true, deleted: false };
    const server = inventoryServer(() => ({
      items: [{ ...base, id: "l1", docNo: "LS-1", grandTotal: "1200.00", currency: "THB" }, { ...base, id: "l2", docNo: "LS-2" }],
      nextCursor: null,
    }));
    const page = await loadToStockCalls(server.deps).list({ fields: listFields(DEFAULT_FILTERS, "vendorId", true) });
    const rows = printRows(
      page.items.map((item) => ({ id: item.id, docNo: item.docNo, docDate: item.docDate, status: item.status, name: item.vendorName, grandTotal: item.grandTotal ?? null, currency: item.currency ?? null })),
      ["l1", "l2"],
      { hasGrandTotal: DAYBOOK.loadToStock.hasGrandTotal, pricePlaces: 2, requireApproval: true },
    );
    expect(rows.map((row) => row.total)).toEqual(["1,200.00 THB", "—"]);
  });
});

describe("IT-DB-01 master: list filters and daybookCounts through the tRPC link", () => {
  type Call = { path: string; input: unknown };
  let calls: Call[] = [];
  let reply: (path: string) => unknown = () => null;

  beforeEach(() => {
    calls = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), "http://localhost");
        const paths = url.pathname.replace("/api/master/trpc/", "").split(",");
        const inputs = JSON.parse(url.searchParams.get("input") ?? "{}") as Record<string, unknown>;
        const results = paths.map((path, index) => {
          calls.push({ path, input: inputs[index] });
          return { result: { data: reply(path) } };
        });
        return new Response(JSON.stringify(results), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reserve.list gets the filters under partyId; the next page uses nextCursor; rows keep grand totals", async () => {
    const items = [{ id: "r1", docNo: "RS-1", docDate: "2026-12-02", status: "REVISION_REQUESTED", customerName: "Aom", grandTotal: "10.5", currency: "USD", review: { action: "REVISE", note: "Fix", at: "", byName: null } }];
    reply = () => ({ items, nextCursor: "n2", total: 1 });
    const client = createMasterTrpcClient();
    const page = await client.reserve.list.query(daybookInput(listFields(filters, DAYBOOK.reserve.partyKey, true)));
    expect(calls[0]).toEqual({
      path: "reserve.list",
      input: { limit: 50, from: "2026-12-01", to: "2026-12-31", partyId: filters.partyId, sort: "oldest", statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED", "REJECTED"] },
    });
    expect(daybookQueryOptions.getNextPageParam(page)).toBe("n2");
    const state = daybookState({ isPending: false, isError: false, error: null, hasNextPage: true, isFetchingNextPage: false, fetchNextPage: () => undefined, data: { pages: [page] } }, () => "x", (item) => String(item.customerName ?? ""));
    expect(state.items[0]).toMatchObject({ docNo: "RS-1", note: "Fix", grandTotal: "10.5", currency: "USD" });
  });

  it("<router>.daybookCounts gets period + party only", async () => {
    reply = () => COUNTS;
    const client = createMasterTrpcClient() as unknown as { payable: { daybookCounts: { query: (input: unknown) => Promise<unknown> } } };
    await expect(client.payable.daybookCounts.query(countsInput(filters, DAYBOOK.payable.partyKey))).resolves.toEqual(COUNTS);
    expect(calls[0]).toEqual({ path: "payable.daybookCounts", input: { from: "2026-12-01", to: "2026-12-31", vendorId: filters.partyId } });
  });

  it("a print never holds more than 100 documents", () => {
    const ids = Array.from({ length: 150 }, (_, i) => `id${i}`);
    expect(selectionReducer([], { type: "selectAll", ids })).toHaveLength(SELECTION_CAP);
  });
});
