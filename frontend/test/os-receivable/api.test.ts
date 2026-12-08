import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { loadErrorMessage, loadReceivables, osReceivableAccess, osReceivableCalls, osReceivableKeys } from "@/features/os-receivable/api";
import { emptyListState } from "@/features/os-receivable/model";
import { InventoryApiError } from "@/lib/inventory-client";
import { controlledInventory, envelope } from "../load-to-stock/fixtures";
import { osPage, RECEIVABLE_APPROVED } from "./fixtures";

/** FE-OR-004 unit: calls, bounds, parsing, batching cache, access and error texts. */
const renew = vi.fn(async () => true);
const ids = (n: number) => Array.from({ length: n }, (_, index) => `0193aaaa-0000-4000-8000-${String(index).padStart(12, "0")}`);

describe("FE-OR-004 calls", () => {
  it("rows: GET /os-receivable/rows with the query, cookie only, parsed page with summary", async () => {
    const server = controlledInventory(() => ({ body: { ...osPage(), extra: "dropped" } }));
    const page = await osReceivableCalls({ fetch: server.fetch, renew }).rows({ ...emptyListState(), status: "overdue", q: " SL " });
    expect(server.calls[0]).toMatchObject({ method: "GET", path: "/api/inventory/v1/os-receivable/rows", query: { q: "SL", status: "overdue", page: "1", pageSize: "25" }, credentials: "same-origin" });
    expect(page.summary.counts.overdue).toBe(1);
    expect(page.items[0].syncPending).toBe(false);
    expect(page).not.toHaveProperty("extra");
  });

  it("a malformed body is refused by the schema", async () => {
    const server = controlledInventory(() => ({ body: { items: [{ saleId: "x" }], total: 1, page: 1, pageSize: 25 } }));
    await expect(osReceivableCalls({ fetch: server.fetch, renew }).rows(emptyListState())).rejects.toThrow();
  });

  it("receivables: comma-separated saleIds, 1..25 only", async () => {
    const server = controlledInventory(() => ({ body: { items: [{ saleId: ids(1)[0], receivables: [RECEIVABLE_APPROVED] }] } }));
    const calls = osReceivableCalls({ fetch: server.fetch, renew });
    const result = await calls.receivables(ids(2));
    expect(server.calls[0].path).toBe("/api/inventory/v1/os-receivable/receivables");
    expect(server.calls[0].query.saleIds).toBe(ids(2).join(","));
    expect(result.items[0].truncated).toBe(false);
    expect(() => calls.receivables([])).toThrow(RangeError);
    expect(() => calls.receivables(ids(26))).toThrow(RangeError);
  });

  it("options: customers and company currency", async () => {
    const server = controlledInventory(() => ({ body: { companyCurrency: "THB", customers: [{ id: "c1", code: "C001", name: "Siam" }] } }));
    const options = await osReceivableCalls({ fetch: server.fetch, renew }).options(null);
    expect(server.calls[0].path).toBe("/api/inventory/v1/os-receivable/options");
    expect(server.calls[0].query).toEqual({});
    await osReceivableCalls({ fetch: server.fetch, renew }).options({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(server.calls[1].query).toEqual({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(osReceivableKeys.options(null)).toEqual(["inventory", "os-receivable", "options", {}]);
    expect(options.customers).toHaveLength(1);
  });
});

describe("FE-OR-004 batched receivables cache", () => {
  it("one call per <= 25 Sales; fresh Sales are not fetched again; omitted Sales cache as empty", async () => {
    const client = new QueryClient();
    const fetchReceivables = vi.fn(async (saleIds: string[]) => ({ items: saleIds.slice(0, 1).map((saleId) => ({ saleId, receivables: [RECEIVABLE_APPROVED], truncated: false })) }));
    const all = ids(30);
    const first = await loadReceivables(client, all, fetchReceivables, 1_000);
    expect(fetchReceivables).toHaveBeenCalledTimes(2);
    expect(fetchReceivables.mock.calls[0][0]).toHaveLength(25);
    expect(first.get(all[0])?.receivables).toHaveLength(1);
    expect(first.get(all[1])).toEqual({ receivables: [], truncated: false });
    await loadReceivables(client, all.slice(0, 3), fetchReceivables, 20_000);
    expect(fetchReceivables).toHaveBeenCalledTimes(2);
    await loadReceivables(client, all.slice(0, 3), fetchReceivables, 40_000);
    expect(fetchReceivables).toHaveBeenCalledTimes(3);
    await client.invalidateQueries({ queryKey: osReceivableKeys.all });
    await loadReceivables(client, all.slice(0, 1), fetchReceivables, 40_001);
    expect(fetchReceivables).toHaveBeenCalledTimes(4);
  });

  it("keys live under the inventory root (notifications invalidate them)", () => {
    expect(osReceivableKeys.all).toEqual(["inventory", "os-receivable"]);
    expect(osReceivableKeys.open(["a"])[0]).toBe("inventory");
  });
});

describe("FE-OR-004 access and errors", () => {
  it("VIEW / PRINT on outstanding-receivable; links by sale / receivable VIEW", () => {
    expect(osReceivableAccess(undefined)).toEqual({ view: false, print: false, excel: false, saleView: false, receivableView: false });
    expect(osReceivableAccess({ isSuperAdmin: false, permissions: ["outstanding-receivable:VIEW", "sale:VIEW"] })).toEqual({ view: true, print: false, excel: false, saleView: true, receivableView: false });
    expect(osReceivableAccess({ isSuperAdmin: false, permissions: ["outstanding-receivable:PRINT", "receivable:VIEW"] })).toMatchObject({ view: false, print: true, receivableView: true });
    expect(osReceivableAccess({ isSuperAdmin: true, permissions: [] })).toMatchObject({ view: true, print: true, saleView: true, receivableView: true });
  });

  it("maps contract error codes to texts", () => {
    const error = (code: string, status = 503) => new InventoryApiError(status, code, code, null, null);
    expect(loadErrorMessage(error("OS_RECEIVABLE_BUSY"))).toBe("The report is busy. Try again in a moment.");
    expect(loadErrorMessage(error("OS_RECEIVABLE_TIMEOUT"))).toBe("Took too long. Narrow the search or filters.");
    expect(loadErrorMessage(error("MASTER_UNAVAILABLE"))).toBe("Couldn't load O/S Receivable. Try again.");
    expect(loadErrorMessage(error("VALIDATION_ERROR", 422))).toBe("Some filters aren't valid. Check them and try again.");
    expect(loadErrorMessage(new Error("boom"))).toBe("Couldn't load O/S Receivable. Try again.");
    expect(envelope("X").error.code).toBe("X");
  });
});
