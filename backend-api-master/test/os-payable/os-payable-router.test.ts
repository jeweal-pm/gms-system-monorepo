import { HttpStatus } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MasterContext } from "../../src/master/authorization";
import { createMasterRouter, type MasterServices } from "../../src/master/router";
import { partnerException } from "../../src/common/errors";
import type { OsPayableService } from "../../src/os-payable/os-payable.service";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

/**
 * UT-OP-B03 (os-payable SA rev 1 authorization.md / error-handling.md): `outstanding-payable:VIEW` on every procedure, checked
 * before validation and before the service; purchase / payable / purchase-outstanding grants do not grant it; Super Admin passes;
 * VALIDATION_ERROR field errors; OS_PAYABLE_BUSY / OS_PAYABLE_TIMEOUT surface with their details; anything else is
 * DEPENDENCY_UNAVAILABLE.
 */
const ID = "11111111-1111-4111-8111-111111111111";
const osPayable = { options: vi.fn(), rows: vi.fn(), payables: vi.fn() };
const router = createMasterRouter({ osPayable: osPayable as unknown as OsPayableService } as MasterServices);

function caller(grants: string[], overrides: Partial<MasterContext> = {}) {
  const ctx: MasterContext = {
    principal: { userId: "user-1", sessionId: "s-1", isSuperAdmin: false, grants, displayName: "Mint" },
    authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: false, ...overrides,
  };
  return router.createCaller(ctx).osPayable;
}

const format = (error: unknown) => router._def._config.errorFormatter({ shape: { data: {} } as never, error: error as never, type: "query", path: "osPayable.rows", input: undefined, ctx: undefined }) as {
  data: { domainCode: string; fieldErrors?: unknown; details?: unknown };
};
const denied = { code: "FORBIDDEN", message: "PERMISSION_DENIED" };
const VIEW = ["outstanding-payable:VIEW"];

beforeEach(() => {
  for (const fn of Object.values(osPayable)) fn.mockReset().mockResolvedValue({ ok: true });
});

describe("UT-OP-B03 osPayable permissions", () => {
  it("every procedure runs with outstanding-payable:VIEW (queries: no CSRF needed)", async () => {
    await caller(VIEW).options();
    await caller(VIEW).options({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    await caller(VIEW).rows({ status: "overdue", vendorIds: [ID] });
    await caller(VIEW).rows({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    await caller(VIEW).payables({ purchaseIds: [ID] });
    expect(osPayable.options).toHaveBeenNthCalledWith(1, {});
    expect(osPayable.options).toHaveBeenNthCalledWith(2, { dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(osPayable.rows).toHaveBeenNthCalledWith(1, { status: "overdue", vendorIds: [ID], sort: "dueDate", dir: "asc", page: 1, pageSize: 25 });
    expect(osPayable.rows).toHaveBeenNthCalledWith(2, { status: "all", dueFrom: "2026-12-01", dueTo: "2026-12-31", sort: "dueDate", dir: "asc", page: 1, pageSize: 25 });
    expect(osPayable.payables).toHaveBeenCalledWith({ purchaseIds: [ID] });
  });

  it("purchase / payable / purchase-outstanding / other outstanding-payable actions do not grant it; nothing is called", async () => {
    for (const grants of [["purchase:VIEW"], ["payable:VIEW", "payable:APPROVE"], ["purchase-outstanding:VIEW"], ["outstanding-payable:PRINT", "outstanding-payable:EXCEL"], []]) {
      await expect(caller(grants).options()).rejects.toMatchObject(denied);
      await expect(caller(grants).rows({})).rejects.toMatchObject(denied);
      await expect(caller(grants).payables({ purchaseIds: [ID] })).rejects.toMatchObject(denied);
    }
    for (const fn of Object.values(osPayable)) expect(fn).not.toHaveBeenCalled();
  });

  it("the grant is checked before validation: invalid input without the grant is PERMISSION_DENIED", async () => {
    await expect(caller(["payable:VIEW"]).rows({ page: 999 } as never)).rejects.toMatchObject(denied);
    await expect(caller([]).payables({ purchaseIds: [] })).rejects.toMatchObject(denied);
    await expect(caller(["purchase:VIEW"]).options({ dueFrom: "2026-12-01" })).rejects.toMatchObject(denied);
  });

  it("session, authorization and license are checked first; Super Admin passes", async () => {
    await expect(caller(VIEW, { principal: null }).rows({})).rejects.toMatchObject({ code: "UNAUTHORIZED", message: "UNAUTHENTICATED" });
    await expect(caller(VIEW, { authorization: "UNAVAILABLE" }).rows({})).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE", message: "AUTHORIZATION_UNAVAILABLE" });
    await expect(caller(VIEW, { license: "DENIED" }).rows({})).rejects.toMatchObject({ code: "FORBIDDEN", message: "LICENSE_REQUIRED" });
    await router.createCaller({ principal: { userId: "admin", sessionId: "s", isSuperAdmin: true, grants: [] }, authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: false }).osPayable.rows({});
    expect(osPayable.rows).toHaveBeenCalledTimes(1);
  });
});

describe("UT-OP-B03 osPayable errors", () => {
  it("invalid input → BAD_REQUEST VALIDATION_ERROR with contract field errors; the service is not called", async () => {
    const cases: [() => Promise<unknown>, unknown][] = [
      [() => caller(VIEW).rows({ dueFrom: "2026-12-02", dueTo: "2026-12-01" }), [{ path: "dueTo", code: "before_from" }]],
      [() => caller(VIEW).rows({ dueFrom: "2025-01-01", dueTo: "2026-12-01" }), [{ path: "dueTo", code: "range_too_long" }]],
      [() => caller(VIEW).rows({ dueFrom: "2026-12-01" }), [{ path: "dueTo", code: "required" }]],
      [() => caller(VIEW).rows({ from: "2026-12-01", to: "2026-12-31" } as never), [{ path: "(root)", code: "unrecognized_keys" }]],
      [() => caller(VIEW).options({ dueTo: "2026-12-31" }), [{ path: "dueFrom", code: "required" }]],
      [() => caller(VIEW).options({ dueFrom: "2026-12-02", dueTo: "2026-12-01" }), [{ path: "dueTo", code: "before_from" }]],
      [() => caller(VIEW).rows({ vendorIds: ["x"] }), [{ path: "vendorIds", code: "invalid" }]],
      [() => caller(VIEW).rows({ extra: 1 } as never), [{ path: "(root)", code: "unrecognized_keys" }]],
      [() => caller(VIEW).payables({ purchaseIds: Array.from({ length: 26 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`) }), [{ path: "purchaseIds", code: "too_many" }]],
      [() => caller(VIEW).payables({ purchaseIds: [] }), [{ path: "purchaseIds", code: "required" }]],
      [() => caller(VIEW).options({ q: "x" } as never), [{ path: "(root)", code: "unrecognized_keys" }]],
    ];
    for (const [call, fieldErrors] of cases) {
      const error = await call().catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "BAD_REQUEST", message: "VALIDATION_ERROR" });
      expect(format(error).data).toMatchObject({ domainCode: "VALIDATION_ERROR", fieldErrors });
    }
    for (const fn of Object.values(osPayable)) expect(fn).not.toHaveBeenCalled();
  });

  it("OS_PAYABLE_BUSY / OS_PAYABLE_TIMEOUT → SERVICE_UNAVAILABLE with details; other failures → DEPENDENCY_UNAVAILABLE", async () => {
    osPayable.rows.mockRejectedValueOnce(partnerException("OS_PAYABLE_BUSY", HttpStatus.SERVICE_UNAVAILABLE, null, { retryAfterSeconds: 2 }));
    const busy = await caller(VIEW).rows({}).catch((caught: unknown) => caught);
    expect(busy).toMatchObject({ code: "SERVICE_UNAVAILABLE", message: "OS_PAYABLE_BUSY" });
    expect(format(busy).data).toMatchObject({ domainCode: "OS_PAYABLE_BUSY", details: { retryAfterSeconds: 2 } });

    osPayable.payables.mockRejectedValueOnce(partnerException("OS_PAYABLE_TIMEOUT", HttpStatus.SERVICE_UNAVAILABLE, null, { limitSeconds: 5 }));
    const timeout = await caller(VIEW).payables({ purchaseIds: [ID] }).catch((caught: unknown) => caught);
    expect(format(timeout).data).toMatchObject({ domainCode: "OS_PAYABLE_TIMEOUT", details: { limitSeconds: 5 } });

    osPayable.options.mockRejectedValueOnce(new Error("relation \"partner.purchase\" does not exist"));
    const other = await caller(VIEW).options().catch((caught: unknown) => caught);
    expect(other).toMatchObject({ code: "SERVICE_UNAVAILABLE", message: "DEPENDENCY_UNAVAILABLE" });
    expect(JSON.stringify(format(other))).not.toContain("partner.purchase");
  });
});
