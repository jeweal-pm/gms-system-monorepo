import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MasterContext } from "../../src/master/authorization";
import { createMasterRouter, type MasterServices } from "../../src/master/router";
import type { PayableService } from "../../src/payable/payable.service";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

/**
 * IT-PA-B10 at the tRPC boundary (payable SA rev 2 authorization.md / SA-PA-18): VIEW / ADD / EDIT / DELETE per
 * procedure, submit with ADD or EDIT, approve / reject / revise with APPROVE, approver-only get of a pending payable
 * only, CSRF on every mutation, the actor from the context, and VALIDATION_ERROR field errors (balance params).
 */
const ID = "11111111-1111-4111-8111-111111111111";
const V = "33333333-3333-4333-8333-333333333333";
const payable = {
  list: vi.fn(), get: vi.fn(), nextNumber: vi.fn(), options: vi.fn(), outstanding: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn(),
  submit: vi.fn(), approve: vi.fn(), reject: vi.fn(), requestRevision: vi.fn(),
};
const router = createMasterRouter({ payable: payable as unknown as PayableService } as MasterServices);

function caller(grants: string[], overrides: Partial<MasterContext> = {}) {
  const ctx: MasterContext = {
    principal: { userId: "user-1", sessionId: "s-1", isSuperAdmin: false, grants: grants.map((action) => `payable:${action}`), displayName: "Mint" },
    authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: true, ...overrides,
  };
  return router.createCaller(ctx).payable;
}

const input = {
  docDate: "2026-12-01", vendorId: V, ref: "", documentNote: "",
  lines: [{ purchaseId: ID, paidAmount: "100.00", remark: "" }],
  payments: [{ method: "CASH" as const, amount: "100.00" }],
};
const versioned = { id: ID, expectedVersion: 2 };
const denied = { code: "FORBIDDEN", message: "PERMISSION_DENIED" };

beforeEach(() => {
  for (const fn of Object.values(payable)) fn.mockReset().mockResolvedValue({ ok: true });
});

describe("IT-PA-B10 payable permissions", () => {
  it("reads need VIEW", async () => {
    await caller(["VIEW"]).list({});
    await caller(["VIEW"]).options({});
    await caller(["VIEW"]).nextNumber({ docDate: "2026-12-01" });
    await caller(["VIEW"]).outstanding({ vendorId: V });
    expect(payable.outstanding).toHaveBeenCalledWith(expect.objectContaining({ vendorId: V, sort: "docDate", dir: "desc", limit: 50 }));
    for (const call of [() => caller(["ADD", "EDIT", "APPROVE"]).list({}), () => caller(["APPROVE"]).outstanding({ vendorId: V }), () => caller(["ADD"]).options({})]) {
      await expect(call()).rejects.toMatchObject(denied);
    }
    expect(payable.list).toHaveBeenCalledTimes(1);
  });

  it("get: VIEW any status; approver-only only a live PENDING_APPROVAL payable", async () => {
    payable.get.mockResolvedValue({ id: ID, flow: { status: "DRAFT" }, deletedAt: null });
    await expect(caller(["VIEW"]).get({ id: ID })).resolves.toMatchObject({ id: ID });
    await expect(caller(["APPROVE"]).get({ id: ID })).rejects.toMatchObject(denied);
    payable.get.mockResolvedValue({ id: ID, flow: { status: "PENDING_APPROVAL" }, deletedAt: null });
    await expect(caller(["APPROVE"]).get({ id: ID })).resolves.toMatchObject({ id: ID });
    payable.get.mockResolvedValue({ id: ID, flow: { status: "PENDING_APPROVAL" }, deletedAt: "2026-12-01T00:00:00.000Z" });
    await expect(caller(["APPROVE"]).get({ id: ID })).rejects.toMatchObject(denied);
    await expect(caller(["ADD"]).get({ id: ID })).rejects.toMatchObject(denied);
  });

  it("create ADD, update EDIT, delete DELETE, each with CSRF; the actor comes from the context", async () => {
    await caller(["ADD"]).create(input);
    expect(payable.create).toHaveBeenCalledWith("user-1", expect.objectContaining({ vendorId: V, payments: [{ method: "CASH", amount: "100.00" }] }));
    await expect(caller(["EDIT"]).create(input)).rejects.toMatchObject(denied);
    await expect(caller(["ADD"], { csrfVerified: false }).create(input)).rejects.toMatchObject({ code: "FORBIDDEN", message: "CSRF_INVALID" });
    await caller(["EDIT"]).update({ ...versioned, ...input });
    expect(payable.update).toHaveBeenCalledWith("user-1", ID, 2, expect.objectContaining({ vendorId: V }));
    await expect(caller(["ADD"]).update({ ...versioned, ...input })).rejects.toMatchObject(denied);
    await caller(["DELETE"]).delete(versioned);
    expect(payable.delete).toHaveBeenCalledWith("user-1", ID, 2);
    await expect(caller(["EDIT"]).delete(versioned)).rejects.toMatchObject(denied);
    await expect(caller(["DELETE"], { csrfVerified: false }).delete(versioned)).rejects.toMatchObject({ code: "FORBIDDEN", message: "CSRF_INVALID" });
  });

  it("submit with ADD or EDIT; approve / reject / revise with APPROVE; CSRF on all", async () => {
    await caller(["ADD"]).submit(versioned);
    await caller(["EDIT"]).submit(versioned);
    expect(payable.submit).toHaveBeenCalledWith({ id: "user-1", name: "Mint" }, ID, 2);
    await expect(caller(["VIEW", "DELETE", "APPROVE"]).submit(versioned)).rejects.toMatchObject(denied);
    await caller(["APPROVE"]).approve(versioned);
    expect(payable.approve).toHaveBeenCalledWith("user-1", ID, 2);
    await caller(["APPROVE"]).reject({ ...versioned, reason: " wrong amount " });
    expect(payable.reject).toHaveBeenCalledWith({ id: "user-1", name: "Mint" }, ID, 2, "wrong amount");
    await caller(["APPROVE"]).requestRevision({ ...versioned, note: "fix" });
    for (const call of [() => caller(["VIEW", "ADD", "EDIT"]).approve(versioned), () => caller(["EDIT"]).reject({ ...versioned, reason: "x" })]) {
      await expect(call()).rejects.toMatchObject(denied);
    }
    await expect(caller(["APPROVE"], { csrfVerified: false }).approve(versioned)).rejects.toMatchObject({ code: "FORBIDDEN", message: "CSRF_INVALID" });
    await expect(caller(["APPROVE"]).reject({ ...versioned, reason: "  " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("no session → UNAUTHENTICATED; Super Admin passes", async () => {
    await expect(caller([], { principal: null }).list({})).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await router.createCaller({ principal: { userId: "admin", sessionId: "s", isSuperAdmin: true, grants: [] }, authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: true }).payable.approve(versioned);
    expect(payable.approve).toHaveBeenCalledWith("admin", ID, 2);
  });

  it("validation errors carry the contract field errors (balance short with params.difference)", async () => {
    const error = await caller(["ADD"]).create({ ...input, payments: [{ method: "CASH" as const, amount: "90.00" }] }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "BAD_REQUEST", message: "VALIDATION_ERROR" });
    const shape = router._def._config.errorFormatter({ shape: { data: {} } as never, error: error as never, type: "mutation", path: "payable.create", input: undefined, ctx: undefined });
    expect((shape as { data: { fieldErrors: unknown } }).data.fieldErrors).toEqual([{ path: "payments", code: "short", params: { difference: "10.00" } }]);
    expect(payable.create).not.toHaveBeenCalled();
  });

  it("company-bank-accounts SA-CBA-07: BANK_TRANSFER carries bankAccountId; bankName is refused with field errors", async () => {
    const A = "55555555-aaaa-4555-8555-555555555555";
    const transfer = (fields: Record<string, unknown>) => ({ ...input, payments: [{ method: "BANK_TRANSFER", amount: "100.00", paidAt: "2026-12-01T10:00:00Z", slipFileId: null, ...fields }] }) as never;
    await caller(["ADD"]).create(transfer({ bankAccountId: A }));
    expect(payable.create).toHaveBeenCalledWith("user-1", expect.objectContaining({ payments: [{ method: "BANK_TRANSFER", amount: "100.00", bankAccountId: A, paidAt: "2026-12-01T10:00:00Z", slipFileId: null }] }));
    const error = await caller(["ADD"]).create(transfer({ bankName: "KBank" })).catch((caught: unknown) => caught);
    const shape = router._def._config.errorFormatter({ shape: { data: {} } as never, error: error as never, type: "mutation", path: "payable.create", input: undefined, ctx: undefined });
    expect((shape as { data: { fieldErrors: unknown } }).data.fieldErrors).toEqual([{ path: "payments.0.bankName", code: "not_allowed" }, { path: "payments.0.bankAccountId", code: "required" }]);
    expect(payable.create).toHaveBeenCalledTimes(1);
  });
});
