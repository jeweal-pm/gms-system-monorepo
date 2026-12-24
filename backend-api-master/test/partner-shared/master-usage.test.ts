import { HttpException } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertNotInUse, masterDataInUse, usageKey, usageSql } from "../../src/common/master-usage";
import { InventoryRefusal, InventoryUnavailable, setInventoryClient, type InventoryClient } from "../../src/inventory-client/inventory-client";

/**
 * Tester list 2026-12 #1 "master in use cannot be deleted" (reference: Tiara): master tables come from the catalog, the
 * statement probes each one with EXISTS, inventory answers for its own schema, and any failure keeps the record (503).
 */
const db = vi.hoisted(() => ({
  columns: [] as { schema: string; table: string; column: string }[],
  used: false,
  catalogArgs: [] as unknown[],
  sql: [] as string[],
  values: [] as unknown[],
  failWith: null as unknown,
}));

vi.mock("../../src/database/prisma-client", () => ({
  prisma: {
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      if (db.failWith) throw db.failWith;
      db.catalogArgs.push(values);
      return db.columns;
    }),
    $queryRawUnsafe: vi.fn(async (sql: string, ...values: unknown[]) => {
      db.sql.push(sql);
      db.values.push(...values);
      return [{ used: db.used }];
    }),
  },
}));

const inventory = { used: false, calls: [] as unknown[], error: null as unknown };
const client = {
  masterDataUsed: vi.fn(async (field: string, value: string) => {
    inventory.calls.push([field, value]);
    if (inventory.error) throw inventory.error;
    return inventory.used;
  }),
} as unknown as InventoryClient;

beforeEach(() => {
  Object.assign(db, { columns: [], used: false, catalogArgs: [], sql: [], values: [], failWith: null });
  Object.assign(inventory, { used: false, calls: [], error: null });
  setInventoryClient(client);
});
afterEach(() => setInventoryClient(null));

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) return { status: error.getStatus(), code: (error.getResponse() as { error: { code: string } }).error.code };
    throw error;
  }
  return null;
};

describe("usageSql", () => {
  it("UT-MU-1 probes each table with EXISTS; ids as uuid, names trimmed and lower-cased; identifiers quoted", () => {
    expect(usageSql("shape", [])).toBeNull();
    expect(usageSql("shape", [{ schema: "partner", table: "quotation_line", column: "shape" }, { schema: "partner", table: 'odd"name', column: "shape" }]))
      .toBe('SELECT (EXISTS (SELECT 1 FROM "partner"."quotation_line" WHERE lower(btrim("shape")) = $1) OR EXISTS (SELECT 1 FROM "partner"."odd""name" WHERE lower(btrim("shape")) = $1)) AS used');
    expect(usageSql("customer", [{ schema: "partner", table: "quotation", column: "customer_id" }]))
      .toBe('SELECT (EXISTS (SELECT 1 FROM "partner"."quotation" WHERE "customer_id" = $1::uuid)) AS used');
    expect(usageKey("shape", "  Tiara ")).toBe("tiara");
  });
});

describe("masterDataInUse", () => {
  it("UT-MU-2 a master document naming the record answers true without asking inventory", async () => {
    db.columns = [{ schema: "partner", table: "quotation_line", column: "shape" }];
    db.used = true;
    await expect(masterDataInUse("shape", "Tiara")).resolves.toBe(true);
    expect(db.values).toEqual(["tiara"]);
    expect(db.catalogArgs[0]).toEqual([["customer_address", "vendor_address"], ["shape"], ["character varying", "text"]]);
    expect(inventory.calls).toEqual([]);
  });

  it("UT-MU-3 otherwise inventory answers with the same key; no master table → no statement", async () => {
    inventory.used = true;
    await expect(masterDataInUse("location", " Bangkok ")).resolves.toBe(true);
    expect(db.sql).toEqual([]);
    expect(inventory.calls).toEqual([["location", "bangkok"]]);
    inventory.used = false;
    await expect(masterDataInUse("location", "Bangkok")).resolves.toBe(false);
    await expect(masterDataInUse("location", "   ")).resolves.toBe(false);
  });

  it("UT-MU-4 fails closed: inventory down / refusing or a database outage → 503; a disabled inventory has no usage", async () => {
    inventory.error = new InventoryUnavailable("connection");
    expect(await status(masterDataInUse("vendor", "00000000-0000-4000-8000-000000000001"))).toEqual({ status: 503, code: "PARTNER_UNAVAILABLE" });
    inventory.error = new InventoryRefusal(404, "NOT_FOUND", undefined);
    expect(await status(masterDataInUse("vendor", "00000000-0000-4000-8000-000000000001"))).toEqual({ status: 503, code: "PARTNER_UNAVAILABLE" });
    inventory.error = new InventoryUnavailable("disabled");
    await expect(masterDataInUse("vendor", "00000000-0000-4000-8000-000000000001")).resolves.toBe(false);
    db.failWith = Object.assign(new Error("down"), { code: "P1001" });
    expect(await status(masterDataInUse("vendor", "00000000-0000-4000-8000-000000000001"))).toEqual({ status: 503, code: "PARTNER_UNAVAILABLE" });
  });

  it("UT-MU-5 assertNotInUse throws the caller's error only when used", async () => {
    const inUse = () => new Error("IN_USE");
    await expect(assertNotInUse([["shape", "Oval"]], inUse)).resolves.toBeUndefined();
    inventory.used = true;
    await expect(assertNotInUse([["shape", "Oval"]], inUse)).rejects.toThrow("IN_USE");
  });
});
