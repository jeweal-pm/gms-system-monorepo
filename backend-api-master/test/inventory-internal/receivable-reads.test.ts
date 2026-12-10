import { RequestMethod } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { InventoryInternalController } from "../../src/inventory-internal/inventory-internal.controller";
import { INVENTORY_NUMBERING_KEYS, numberingResolveSchema, receivablePrepareQuerySchema, receivableReferenceQuerySchema } from "../../src/inventory-internal/inventory-internal.schemas";
import type { InventoryInternalService } from "../../src/inventory-internal/inventory-internal.service";

/** receivable SA rev 1 BE-RC-001 (UT part of IT-RC-B17): allow-list, query schemas and the two read-only GET routes. */
const CUSTOMER = "0193a6c0-0000-7000-8000-0000000000c1";

describe("UT-RC-M01 receivable numbering key and query schemas", () => {
  it("allows the receivable numbering key next to the existing ones", () => {
    expect(INVENTORY_NUMBERING_KEYS).toEqual(["load-to-stock", "sale", "stock-transfer-location", "stock-adjustment", "merge-split", "receivable"]);
    expect(numberingResolveSchema.safeParse({ transactionKey: "receivable", docDate: "2026-12-02", markUsed: true }).success).toBe(true);
    expect(numberingResolveSchema.safeParse({ transactionKey: "payable", docDate: "2026-12-02", markUsed: true }).success).toBe(false);
  });

  it("reference: optional includeCustomerId (uuid, strict); prepare: customerId required", () => {
    expect(receivableReferenceQuerySchema.parse({})).toEqual({});
    expect(receivableReferenceQuerySchema.parse({ includeCustomerId: CUSTOMER })).toEqual({ includeCustomerId: CUSTOMER });
    expect(receivableReferenceQuerySchema.safeParse({ includeCustomerId: "x" }).success).toBe(false);
    expect(receivableReferenceQuerySchema.safeParse({ other: "1" }).success).toBe(false);
    expect(receivablePrepareQuerySchema.safeParse({}).success).toBe(false);
    expect(receivablePrepareQuerySchema.safeParse({ customerId: CUSTOMER, includeCustomerId: CUSTOMER }).success).toBe(false);
    expect(receivablePrepareQuerySchema.parse({ customerId: CUSTOMER })).toEqual({ customerId: CUSTOMER });
    // company-bank-accounts SA-CBA-08: optional bankAccountId (uuid).
    expect(receivablePrepareQuerySchema.parse({ customerId: CUSTOMER, bankAccountId: CUSTOMER })).toEqual({ customerId: CUSTOMER, bankAccountId: CUSTOMER });
    expect(receivablePrepareQuerySchema.safeParse({ customerId: CUSTOMER, bankAccountId: "KBank" }).success).toBe(false);
  });
});

describe("UT-RC-M02 controller routes", () => {
  it("GET receivable/reference and receivable/prepare parse their query and delegate (no-store)", async () => {
    const service = {
      receivableReference: vi.fn(async () => ({ customers: [], companyCurrency: "THB", numbering: { configured: false } })),
      receivablePrepare: vi.fn(async () => ({ customer: null, companyCurrency: "THB" })),
    } as unknown as InventoryInternalService;
    const controller = new InventoryInternalController(service);
    await controller.receivableReference({ includeCustomerId: CUSTOMER });
    expect(service.receivableReference).toHaveBeenCalledWith({ includeCustomerId: CUSTOMER });
    await controller.receivablePrepare({ customerId: CUSTOMER });
    expect(service.receivablePrepare).toHaveBeenCalledWith({ customerId: CUSTOMER });
    expect(() => controller.receivablePrepare({})).toThrow();
    for (const [method, path] of [["receivableReference", "receivable/reference"], ["receivablePrepare", "receivable/prepare"]] as const) {
      const handler = InventoryInternalController.prototype[method];
      expect(Reflect.getMetadata("path", handler)).toBe(path);
      expect(Reflect.getMetadata("method", handler)).toBe(RequestMethod.GET);
      expect(Reflect.getMetadata("__headers__", handler)).toEqual([{ name: "Cache-Control", value: "no-store" }]);
    }
  });
});
