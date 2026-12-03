import { describe, expect, it, vi } from "vitest";
import { agingStockAccess, agingStockCalls, agingStockKeys, isPermissionDenied, loadErrorMessage } from "@/features/aging-stock/api";
import { LIST_ERROR, parseListState } from "@/features/aging-stock/model";
import { agingPageSchema, agingRowSchema } from "@/features/aging-stock/types";
import { InventoryApiError } from "@/lib/inventory-client";
import { controlledInventory, envelope } from "../load-to-stock/fixtures";
import { agingPage, ROW_TRANSFER } from "./fixtures";

/** IT-AG-01 / FE-AG-005: request building, bounds, response validation and error mapping of the Aging Stock adapter. */
const params = (query: string) => new URLSearchParams(query);
const renew = vi.fn(async () => true);

describe("FE-AG-005 requests", () => {
  it("options: GET /api/inventory/v1/aging-stock/options, cookie only", async () => {
    const server = controlledInventory(() => ({ body: { locations: ["Showroom"] } }));
    await expect(agingStockCalls({ fetch: server.fetch, renew }).options()).resolves.toEqual({ locations: ["Showroom"] });
    expect(server.calls[0]).toMatchObject({ method: "GET", path: "/api/inventory/v1/aging-stock/options", credentials: "same-origin", body: undefined });
  });

  it("rows: only set filters, the contract sort, the page and one of the three page sizes", async () => {
    const server = controlledInventory(() => ({ body: agingPage() }));
    const calls = agingStockCalls({ fetch: server.fetch, renew });
    await calls.rows(parseListState(params("")));
    await calls.rows(parseListState(params("q=ruby&location=Vault&from=2026-09-01&to=2026-09-30&sort=amount&dir=desc&page=2&size=10")));
    await calls.rows(parseListState(params("sort=agingStart")));
    expect(server.calls[0]).toMatchObject({ path: "/api/inventory/v1/aging-stock/rows", query: { page: "1", pageSize: "25" } });
    expect(server.calls[1].query).toEqual({ q: "ruby", location: "Vault", from: "2026-09-01", to: "2026-09-30", sort: "amount", dir: "desc", page: "2", pageSize: "10" });
    expect(server.calls[2].query).toMatchObject({ sort: "aging", dir: "desc" });
  });

  it("out-of-bound URL values never reach the server", async () => {
    const server = controlledInventory(() => ({ body: agingPage() }));
    await agingStockCalls({ fetch: server.fetch, renew }).rows(parseListState(params(`size=1000&page=99999&sort=drop%20table&q=${"x".repeat(150)}`)));
    expect(server.calls[0].query).toEqual({ q: "x".repeat(100), page: "1", pageSize: "25" });
  });

  it("query keys start with the inventory root and carry the state", () => {
    const a = agingStockKeys.rows(parseListState(params("q=a")));
    expect(a.slice(0, 3)).toEqual(["inventory", "aging-stock", "rows"]);
    expect(a).not.toEqual(agingStockKeys.rows(parseListState(params("q=b"))));
  });
});

describe("FE-AG-005 response validation", () => {
  it("accepts the contract example and drops unknown keys", () => {
    const parsed = agingPageSchema.parse({ ...agingPage(), extra: 1 });
    expect(parsed).not.toHaveProperty("extra");
    expect(parsed.items[0]).toEqual(ROW_TRANSFER);
  });

  it("open enums and missing optional fields are tolerated", () => {
    const rest: Partial<typeof ROW_TRANSFER> = { ...ROW_TRANSFER };
    delete rest.agingRestarted;
    const row = agingRowSchema.parse({ ...rest, agingStartKind: "FUTURE_KIND", priceSource: "NEW", account: null, loadId: null });
    expect(row).toMatchObject({ agingStartKind: "FUTURE_KIND", priceSource: "NEW", account: "", loadId: "", agingRestarted: false });
  });

  it("a malformed answer is refused as INVALID_RESPONSE", async () => {
    for (const bad of [{ agingDays: -1 }, { agingDays: 1.5 }, { balanceWeightCt: "1,24" }, { agingStartDate: "01/11/2026" }]) {
      const server = controlledInventory(() => ({ body: agingPage([{ ...ROW_TRANSFER, ...bad } as typeof ROW_TRANSFER]) }));
      const error = await agingStockCalls({ fetch: server.fetch, renew }).rows(parseListState(params(""))).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(InventoryApiError);
      expect((error as InventoryApiError).code).toBe("INVALID_RESPONSE");
    }
  });
});

describe("FE-AG-005 error mapping", () => {
  const fail = async (status: number, body?: unknown) => {
    const server = controlledInventory(() => ({ status, body }));
    return agingStockCalls({ fetch: server.fetch, renew: async () => false }).rows(parseListState(params(""))).catch((caught: unknown) => caught);
  };

  it("PERMISSION_DENIED is the no-access text, not a banner", async () => {
    expect(isPermissionDenied(await fail(403, envelope("PERMISSION_DENIED", { required: "aging-stock:VIEW" })))).toBe(true);
    expect(isPermissionDenied(await fail(500, envelope("INTERNAL_ERROR")))).toBe(false);
  });

  it("banner texts name the cause without ids or stack", async () => {
    expect(loadErrorMessage(await fail(500, envelope("INTERNAL_ERROR")))).toBe(LIST_ERROR);
    expect(LIST_ERROR).toBe("Couldn't load Aging Stock.");
    expect(loadErrorMessage(await fail(503, envelope("AGING_STOCK_BUSY")))).toBe("The report is busy right now. Try again in a moment.");
    expect(loadErrorMessage(await fail(503, envelope("AGING_STOCK_TIMEOUT")))).toBe("Took too long. Narrow the search or filters.");
    expect(loadErrorMessage(await fail(422, envelope("VALIDATION_ERROR")))).toBe("Some filters aren't valid. Check them and try again.");
    expect(loadErrorMessage(await fail(401, envelope("UNAUTHENTICATED")))).toBe("Your session has ended. Sign in again.");
    expect(loadErrorMessage(await fail(502))).toBe("Couldn't load Aging Stock. The inventory service can't be reached.");
    expect(loadErrorMessage(await fail(500, envelope("INTERNAL_ERROR", { requestId: "req-9" })))).not.toMatch(/req-|SQL|stack/i);
  });
});

describe("FE-AG-005 access (leaf aging-stock; Load no. link needs load-to-stock VIEW)", () => {
  const mine = (permissions: string[]) => ({ isSuperAdmin: false, permissions });
  it("maps VIEW / PRINT / EXCEL and the Load to Stock VIEW", () => {
    expect(agingStockAccess(undefined)).toEqual({ view: false, print: false, excel: false, loadView: false });
    expect(agingStockAccess(mine(["aging-stock:VIEW"]))).toEqual({ view: true, print: false, excel: false, loadView: false });
    expect(agingStockAccess(mine(["aging-stock:VIEW", "aging-stock:PRINT", "aging-stock:EXCEL", "load-to-stock:VIEW"]))).toEqual({ view: true, print: true, excel: true, loadView: true });
    expect(agingStockAccess(mine(["closing-stock-primary:VIEW", "stock-card:VIEW"])).view).toBe(false);
    expect(agingStockAccess({ isSuperAdmin: true, permissions: "ALL" })).toEqual({ view: true, print: true, excel: true, loadView: true });
  });
});
