import { beforeEach, describe, expect, it, vi } from "vitest";
import { requireMenuActions, type MasterContext } from "../../src/master/authorization";
import { createMasterRouter, type MasterServices } from "../../src/master/router";
import { PRINT_DETAIL_IDS_MAX, printDetailInputSchema } from "../../src/common/print-detail";
import { EXPORT_ROWS_MAX } from "../../src/common/report-export";
import { memoOutstandingCustomerExportSchema, memoOutstandingExportSchema, memoOutstandingListSchema, purchaseOutstandingExportSchema } from "../../src/trade-document/memo-outstanding.schemas";
import { osPayableRowsExportSchema, osPayableRowsSchema } from "../../src/os-payable/os-payable.schemas";
import { PRINT_TARGETS, printContextInputSchema } from "../../src/print/print-context";

/**
 * export-print SA rev 1 (BE-EP-001…004) unit + router boundary: UT-EPS-01/02/04/05, IT-EPS-04/08 at the tRPC boundary (grants
 * checked before validation and before the service is called), field errors, and the procedure → service wiring.
 */
vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);

const ID = "0b9f3c4e-1d2a-4b3c-8d4e-5f6a7b8c9d0e";
const ID2 = "11111111-1111-4111-8111-111111111111";
const DOCS = [
  ["quotation", "quotation"], ["reserve", "reserve"], ["memoOut", "memo-out"], ["memoOutReturn", "memo-out-return"], ["memoReceive", "memo-receive"],
  ["memoReturn", "memo-return"], ["purchaseOrder", "purchase-order"], ["purchase", "purchase"], ["payable", "payable"],
] as const;

const services: Record<string, Record<string, ReturnType<typeof vi.fn>>> = {};
for (const [name] of DOCS) services[name] = { printDetail: vi.fn() };
services.memoOutstanding = { vendorExport: vi.fn(), customerExport: vi.fn(), purchaseExport: vi.fn() };
services.osPayable = { rowsExport: vi.fn() };
services.printContext = { get: vi.fn() };

const router = createMasterRouter(Object.fromEntries(Object.entries(services)) as unknown as MasterServices);
type Procs = Record<string, (input?: unknown) => Promise<unknown>>;

function context(grants: string[], overrides: Partial<MasterContext> = {}): MasterContext {
  return { principal: { userId: "user-1", sessionId: "session-1", isSuperAdmin: false, grants }, authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: false, ...overrides };
}
const caller = (ctx: MasterContext, name: string) => (router.createCaller(ctx) as unknown as Record<string, Procs>)[name];

beforeEach(() => {
  for (const service of Object.values(services)) for (const fn of Object.values(service)) fn.mockReset().mockResolvedValue({ ok: true });
});

describe("UT-EPS-05 requireMenuActions (BE-EP-001)", () => {
  it("needs every `all` action and one of `any`; Super Admin passes; live checks first", () => {
    expect(requireMenuActions(context(["sale:VIEW", "sale:PRINT"]), "sale", ["VIEW", "PRINT"])).toBe("user-1");
    expect(() => requireMenuActions(context(["sale:VIEW"]), "sale", ["VIEW", "PRINT"])).toThrow("PERMISSION_DENIED");
    expect(requireMenuActions(context(["stock-card:VIEW", "stock-card:EXCEL"]), "stock-card", ["VIEW"], ["PRINT", "EXCEL"])).toBe("user-1");
    expect(() => requireMenuActions(context(["stock-card:PRINT", "stock-card:EXCEL"]), "stock-card", ["VIEW"], ["PRINT", "EXCEL"])).toThrow("PERMISSION_DENIED");
    expect(() => requireMenuActions(context(["stock-card:VIEW"]), "stock-card", ["VIEW"], ["PRINT", "EXCEL"])).toThrow("PERMISSION_DENIED");
    expect(() => requireMenuActions(context(["x:VIEW"]), "x", [], [])).toThrow("PERMISSION_DENIED");
    const admin = context([]);
    admin.principal = { ...admin.principal!, isSuperAdmin: true };
    expect(requireMenuActions(admin, "anything", ["VIEW", "PRINT"])).toBe("user-1");
    expect(() => requireMenuActions(context(["sale:PRINT"], { license: "DENIED" }), "sale", ["PRINT"])).toThrow("LICENSE_REQUIRED");
    expect(() => requireMenuActions(context(["sale:PRINT"], { authorization: "UNAVAILABLE" }), "sale", ["PRINT"])).toThrow("AUTHORIZATION_UNAVAILABLE");
    expect(() => requireMenuActions({ ...context([]), principal: null }, "sale", ["PRINT"])).toThrow("UNAUTHENTICATED");
  });
});

describe("UT-EPS-01 / UT-EPS-02 / UT-EPS-04 schemas", () => {
  it("print targets: the 30 catalog keys, unknown refused", () => {
    expect(PRINT_TARGETS).toHaveLength(30);
    expect(new Set(PRINT_TARGETS).size).toBe(30);
    expect(printContextInputSchema.safeParse({ target: "sale" }).success).toBe(true);
    expect(printContextInputSchema.safeParse({ target: "bogus" }).success).toBe(false);
    expect(printContextInputSchema.safeParse({ target: "sale", extra: 1 }).success).toBe(false);
  });
  it("printDetail ids: 1..100 uuids, duplicates refused (case-insensitive), strict", () => {
    expect(printDetailInputSchema.safeParse({ ids: [ID] }).success).toBe(true);
    expect(printDetailInputSchema.safeParse({ ids: [] }).success).toBe(false);
    expect(printDetailInputSchema.safeParse({ ids: ["nope"] }).success).toBe(false);
    const many = Array.from({ length: PRINT_DETAIL_IDS_MAX + 1 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect(printDetailInputSchema.safeParse({ ids: many.slice(0, 100) }).success).toBe(true);
    expect(printDetailInputSchema.safeParse({ ids: many }).success).toBe(false);
    const dup = printDetailInputSchema.safeParse({ ids: [ID, ID.toUpperCase()] });
    expect(dup.success).toBe(false);
    expect(JSON.stringify(dup.error?.issues)).toContain("duplicate");
    expect(printDetailInputSchema.safeParse({ ids: [ID], more: true }).success).toBe(false);
  });
  it("export inputs = page input − page/pageSize + limit 1..5000 (default 5000); page unions unchanged", () => {
    for (const schema of [memoOutstandingExportSchema, memoOutstandingCustomerExportSchema, purchaseOutstandingExportSchema]) {
      expect(schema.parse({})).toMatchObject({ limit: EXPORT_ROWS_MAX });
      expect(schema.safeParse({ limit: 0 }).success).toBe(false);
      expect(schema.safeParse({ limit: 5001 }).success).toBe(false);
      expect(schema.safeParse({ page: 1 }).success).toBe(false);
      expect(schema.safeParse({ pageSize: 10 }).success).toBe(false);
      expect(schema.safeParse({ from: "2026-02-01", to: "2026-01-01" }).success).toBe(false);
    }
    expect(osPayableRowsExportSchema.parse({ limit: 20, sort: "docDate", q: "  " })).toEqual({ limit: 20, sort: "docDate", status: "all", dir: "desc" });
    // os-payable rev 2 (merged from dev 2026-12-08): the export takes the due range, both or neither, like the rows read.
    expect(osPayableRowsExportSchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })).toMatchObject({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(osPayableRowsExportSchema.safeParse({ dueFrom: "2026-12-01" }).success).toBe(false);
    expect(osPayableRowsExportSchema.safeParse({ pageSize: 25 }).success).toBe(false);
    expect(memoOutstandingListSchema.safeParse({ pageSize: 5001 }).success).toBe(false);
    expect(osPayableRowsSchema.safeParse({ pageSize: 100 }).success).toBe(false);
  });
});

describe("printDetail procedures (BE-EP-003, IT-EPS-04 boundary)", () => {
  it.each(DOCS)("%s.printDetail: VIEW + PRINT before validation and the read", async (name, menu) => {
    const call = (grants: string[]) => caller(context(grants.map((g) => `${menu}:${g}`)), name).printDetail;
    await expect(call(["VIEW"])({ ids: [ID] })).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    await expect(call(["PRINT"])({ ids: [ID] })).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    // An approver without VIEW is not given this read.
    await expect(call(["APPROVE", "PRINT"])({ ids: [ID] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    // Invalid input without grants is still PERMISSION_DENIED (grant first).
    await expect(call([])({ ids: ["bad"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(services[name].printDetail).not.toHaveBeenCalled();
    await expect(call(["VIEW", "PRINT"])({ ids: [ID, ID] })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "VALIDATION_ERROR" });
    await expect(call(["VIEW", "PRINT"])({ ids: [ID, ID2] })).resolves.toEqual({ ok: true });
    expect(services[name].printDetail).toHaveBeenCalledWith([ID, ID2]);
  });
});

describe("report exports (BE-EP-004, IT-EPS-08 boundary)", () => {
  it.each([
    ["purchaseOutstanding", "export", "purchase-outstanding", "memoOutstanding", "purchaseExport"],
    ["memoOutstanding", "vendorExport", "memo-outstanding-vendor", "memoOutstanding", "vendorExport"],
    ["memoOutstanding", "customerExport", "memo-outstanding-customer", "memoOutstanding", "customerExport"],
    ["osPayable", "rowsExport", "outstanding-payable", "osPayable", "rowsExport"],
  ] as const)("%s.%s: VIEW + (PRINT or EXCEL)", async (router_, proc, menu, service, method) => {
    const call = (grants: string[], input: unknown = { limit: 10 }) => caller(context(grants.map((g) => `${menu}:${g}`)), router_)[proc](input);
    await expect(call(["VIEW"])).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    await expect(call(["PRINT", "EXCEL"])).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    await expect(call([], { limit: 0 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(services[service][method]).not.toHaveBeenCalled();
    await expect(call(["VIEW", "PRINT"])).resolves.toEqual({ ok: true });
    await expect(call(["VIEW", "EXCEL"])).resolves.toEqual({ ok: true });
    await expect(call(["VIEW", "EXCEL"], { limit: 5001 })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "VALIDATION_ERROR" });
    await expect(call(["VIEW", "EXCEL"], { limit: 10, pageSize: 10 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(services[service][method]).toHaveBeenCalledTimes(2);
    expect(services[service][method].mock.calls[0][0]).toMatchObject({ limit: 10 });
  });
});

describe("printContext.get (BE-EP-002)", () => {
  it("needs <target>:PRINT before validation; unknown target is a validation error, never a pass", async () => {
    const get = (grants: string[], input: unknown) => caller(context(grants), "printContext").get(input);
    await expect(get(["quotation:VIEW"], { target: "quotation" })).rejects.toMatchObject({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
    await expect(get(["sale:PRINT"], { target: "quotation" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(get(["quotation:PRINT"], { target: "bogus" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(get(["quotation:PRINT"], { target: "quotation", extra: 1 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(services.printContext.get).not.toHaveBeenCalled();
    await expect(get(["sale:PRINT"], { target: "sale" })).resolves.toEqual({ ok: true });
    await expect(get(["user-and-permission:PRINT"], { target: "user-and-permission" })).resolves.toEqual({ ok: true });
    expect(services.printContext.get).toHaveBeenNthCalledWith(1, "sale");
    await expect(caller({ ...context([]), principal: null }, "printContext").get({ target: "sale" })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });
});
