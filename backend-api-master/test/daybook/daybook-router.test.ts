import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MasterContext } from "../../src/master/authorization";
import { createMasterRouter, type MasterServices } from "../../src/master/router";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

/**
 * IT-DBK-04 (tRPC boundary part) / SA-DBK-13 (daybook-filters SA rev 1 authorization.md): `<router>.daybookCounts` on the
 * nine master Daybook routers needs `<menu>:VIEW`, checked before input validation and before the service runs; invalid
 * input is VALIDATION_ERROR with `{path, code}` field errors; lists keep their behaviour and gain the same field errors.
 */
const P = "22222222-2222-4222-8222-222222222222";
const COUNTS = { counts: { DRAFT: 1, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 2, REJECTED: 0 }, total: 3 };
const ROUTERS = [
  ["quotation", "quotation", "customerId"],
  ["reserve", "reserve", "partyId"],
  ["memoOut", "memo-out", "partyId"],
  ["memoOutReturn", "memo-out-return", "partyId"],
  ["memoReceive", "memo-receive", "partyId"],
  ["memoReturn", "memo-return", "partyId"],
  ["purchaseOrder", "purchase-order", "partyId"],
  ["purchase", "purchase", "partyId"],
  ["payable", "payable", "vendorId"],
] as const;

const services = Object.fromEntries(ROUTERS.map(([name]) => [name, { list: vi.fn(), daybookCounts: vi.fn() }])) as Record<string, { list: ReturnType<typeof vi.fn>; daybookCounts: ReturnType<typeof vi.fn> }>;
const router = createMasterRouter(services as unknown as MasterServices);

function caller(grants: string[]) {
  const ctx: MasterContext = {
    principal: { userId: "user-1", sessionId: "s-1", isSuperAdmin: false, grants, displayName: "Mint" },
    authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: true,
  };
  return router.createCaller(ctx) as unknown as Record<string, { list(input: unknown): Promise<unknown>; daybookCounts(input: unknown): Promise<unknown> }>;
}

beforeEach(() => {
  for (const service of Object.values(services)) {
    service.list.mockReset().mockResolvedValue({ items: [], nextCursor: null, total: 0 });
    service.daybookCounts.mockReset().mockResolvedValue(COUNTS);
  }
});

describe.each(ROUTERS)("%s.daybookCounts", (name, menu, party) => {
  it("VIEW: passes the parsed input to the service and returns the counts", async () => {
    const input = { from: "2026-12-01", to: "2026-12-31", [party]: P };
    await expect(caller([`${menu}:VIEW`])[name].daybookCounts(input)).resolves.toEqual(COUNTS);
    expect(services[name].daybookCounts).toHaveBeenCalledWith(input);
    await expect(caller([`${menu}:VIEW`])[name].daybookCounts({})).resolves.toEqual(COUNTS);
  });

  it("no VIEW → PERMISSION_DENIED before validation and before any service call", async () => {
    await expect(caller([`${menu}:ADD`, `${menu}:APPROVE`])[name].daybookCounts({ from: "bad" })).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    expect(services[name].daybookCounts).not.toHaveBeenCalled();
  });

  it("invalid input → VALIDATION_ERROR field errors; the service is not called", async () => {
    const view = caller([`${menu}:VIEW`])[name];
    await expect(view.daybookCounts({ from: "2026-12-02", to: "2026-12-01" })).rejects.toMatchObject({ code: "BAD_REQUEST", cause: expect.anything() });
    try { await view.daybookCounts({ from: "2026-12-02", to: "2026-12-01" }); } catch (error) {
      const body = (error as { cause: { getResponse(): { error: { code: string; fieldErrors: unknown } } } }).cause.getResponse();
      expect(body.error).toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: [{ path: "to", code: "before_from" }] });
    }
    await expect(view.daybookCounts({ statuses: ["DRAFT"] })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(services[name].daybookCounts).not.toHaveBeenCalled();
  });

  it("list accepts the Daybook filters and refuses a bad range with field errors", async () => {
    const view = caller([`${menu}:VIEW`])[name];
    await view.list({ statuses: ["REJECTED"], sort: "oldest", from: "2026-12-01", to: "2026-12-31", [party]: P });
    expect(services[name].list).toHaveBeenCalledWith(expect.objectContaining({ statuses: ["REJECTED"], sort: "oldest", [party]: P }));
    try {
      await view.list({ from: "2025-01-01", to: "2026-12-31" });
      throw new Error("expected a failure");
    } catch (error) {
      const body = (error as { cause: { getResponse(): { error: { code: string; fieldErrors: unknown } } } }).cause.getResponse();
      expect(body.error).toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: [{ path: "to", code: "range_too_long" }] });
    }
    expect(services[name].list).toHaveBeenCalledTimes(1);
  });
});
