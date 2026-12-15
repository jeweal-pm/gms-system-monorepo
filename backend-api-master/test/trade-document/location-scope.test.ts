import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Prisma } from "../../src/generated/prisma/client";
import { setInventoryClient, type InventoryClient, type LotsAvailableInput } from "../../src/inventory-client/inventory-client";
import { inScope, locationForbidden, locationScope, withLocationAccess } from "../../src/trade-document/location-scope";
import { completeOwnLotLines } from "../../src/trade-document/own-lot-lines";
import { completeOwnStockLines } from "../../src/trade-document/own-stock-lines";
import { LotStockService } from "../../src/trade-document/lot-stock.service";

/** ADR-0068 Phase 2 (BE-UL-003): UT-UL-M01…04, master's location scope. */
const SAFE_A = "11111111-1111-4111-8111-111111111111";
const reader = (names: string[]) => ({ location: { findMany: vi.fn(async () => names.map((name) => ({ name }))) } });
const user = (keys: string[], isSuperAdmin = false) => ({ isSuperAdmin, locationKeys: keys });

describe("UT-UL-M01 locationScope", () => {
  it("no request context, Super Admin and `all` are unrestricted (no query)", async () => {
    const db = reader(["Safe A"]);
    expect(await locationScope(db)).toBeNull();
    expect(await withLocationAccess(user([SAFE_A], true), () => locationScope(db))).toBeNull();
    expect(await withLocationAccess(user(["all"]), () => locationScope(db))).toBeNull();
    expect(db.location.findMany).not.toHaveBeenCalled();
  });

  it("ids → lower-case trimmed ACTIVE names, read once per request; no ids → empty (no query)", async () => {
    const db = reader([" Safe A "]);
    const names = await withLocationAccess(user([SAFE_A, "not-a-uuid"]), async () => [await locationScope(db), await locationScope(db)]);
    expect(names.map((set) => [...set!])).toEqual([["safe a"], ["safe a"]]);
    expect(db.location.findMany).toHaveBeenCalledTimes(1);
    expect(db.location.findMany).toHaveBeenCalledWith({ where: { id: { in: [SAFE_A] }, active: true }, select: { name: true } });
    const none = reader([]);
    expect((await withLocationAccess(user([]), () => locationScope(none)))!.size).toBe(0);
    expect(none.location.findMany).not.toHaveBeenCalled();
  });

  it("inScope and the 422 LOCATION_FORBIDDEN envelope", () => {
    expect(inScope(null, "x")).toBe(true);
    expect(inScope(new Set(["safe a"]), "SAFE A ")).toBe(true);
    expect(inScope(new Set(["safe a"]), "Vault")).toBe(false);
    const error = locationForbidden([{ index: 1, location: "Vault" }]);
    expect(error.getStatus()).toBe(422);
    expect(error.getResponse()).toMatchObject({ error: { code: "LOCATION_FORBIDDEN", fieldErrors: [{ path: "lines.1.reference", code: "location_forbidden", params: { location: "Vault" } }], details: { lines: [{ index: 1, location: "Vault" }] } } });
  });
});

describe("UT-UL-M02 own-stock saves refuse new or increased lines outside the scope", () => {
  const A = "00000000-0000-4000-8000-0000000000b1";
  const OL = `OL${"e".repeat(32)}`;
  const row = { stockUuid: A, stockId: "820001", status: "ACTIVE" as const, stoneCodeId: null, location: "Vault", priceUnit: "PER_CT" as const, stoneCode: "SC", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "L1", cerType: "", cerNo: "", pcs: 5, weightCt: "5.000", availablePcs: 5, availableWeightCt: "5.000", stockPrice: "1.00", salePrice: "2.00", currency: "THB", vendor: { id: "v", code: "V", name: "N" }, load: { id: "l", docNo: "LS", docDate: "2026-12-01" }, itemNote: "" };
  const fake: InventoryClient = {
    batch: async () => [row], putHolds: async () => { throw new Error("no"); }, patchMetadata: async () => undefined, lotsAvailable: async () => [],
    stockLots: async (keys) => keys.map((lotKey) => ({ lotKey, currentLotKey: lotKey, rows: [{ stockUuid: A, stockId: "820001", refDocDate: "2026-12-01", onHandPcs: 4, onHandWeightCt: "4.000", loadSyncing: false }] })),
  };
  // The scope reads `partner.location`; give it a fixed answer (Safe A only).
  const scoped = <T>(fn: () => Promise<T>) => withLocationAccess(user([SAFE_A]), async () => {
    const spy = vi.spyOn(await import("../../src/database/prisma-client").then((m) => m.prisma.location), "findMany").mockResolvedValue([{ name: "Safe A" }] as never);
    try { return await fn(); } finally { spy.mockRestore(); }
  });
  beforeAll(() => setInventoryClient(fake));
  afterAll(() => setInventoryClient(null));

  it("lot line: new → LOCATION_FORBIDDEN; kept at what the document holds → allowed; increased → refused", async () => {
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 1, weightCt: "1.000" }], {}))).rejects.toMatchObject({ response: { error: { code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 0, location: "Vault" }] } } } });
    const held = new Map([[A, { pcs: 1, weight: new Prisma.Decimal("1") }]]);
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 1, weightCt: "1.000" }], { held }))).resolves.toBeDefined();
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 2, weightCt: "1.000" }], { held }))).rejects.toMatchObject({ response: { error: { code: "LOCATION_FORBIDDEN" } } });
    await expect(completeOwnLotLines([{ lotKey: OL, pcs: 1, weightCt: "1.000" }], {})).resolves.toBeDefined(); // no request context (saga / approve)
  });

  it("INV-20261214-001: a single-stock line's hold on the same stock does not count as already held for a lot line", async () => {
    const held = new Map([[A, { pcs: 1, weight: new Prisma.Decimal("1") }]]);
    const lines = [{ ownStockId: A, pcs: 1, weightCt: "1.000" }, { lotKey: OL, pcs: 1, weightCt: "1.000", index: 1 }];
    await expect(scoped(() => completeOwnLotLines(lines, { held }))).rejects.toMatchObject({ response: { error: { code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 1, location: "Vault" }] } } } });
    // the hold is the lot line's own when no single-stock line names that stock
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 1, weightCt: "1.000" }], { held }))).resolves.toBeDefined();
  });

  it("Quotation (holds nothing): a line the stored quotation already names stays; raising it is refused", async () => {
    const storedLots = new Map([[OL, { pcs: 2, weight: new Prisma.Decimal("2") }]]);
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 2, weightCt: "2.000" }], { storedLots }))).resolves.toBeDefined();
    await expect(scoped(() => completeOwnLotLines([{ lotKey: OL, pcs: 3, weightCt: "2.000" }], { storedLots }))).rejects.toMatchObject({ response: { error: { code: "LOCATION_FORBIDDEN" } } });
  });

  it("legacy single-stock line: a new one is refused, a kept one stays", async () => {
    const refused = scoped(() => completeOwnStockLines([{ ownStockId: A, pcs: 1, weightCt: "1.000" }], { referenceInvalid: () => new Error("ref") }));
    await expect(refused).rejects.toMatchObject({ response: { error: { code: "LOCATION_FORBIDDEN" } } });
    const stored = new Map([[A, { pcs: 2, weightCt: "2.000" } as never]]);
    await expect(scoped(() => completeOwnStockLines([{ ownStockId: A, pcs: 1, weightCt: "1.000" }], { stored, referenceInvalid: () => new Error("ref") }))).resolves.toBeDefined();
  });
});

describe("UT-UL-M03 From Stock picker sends the scope to inventory", () => {
  const calls: LotsAvailableInput[] = [];
  const fake: InventoryClient = {
    batch: async () => [], putHolds: async () => { throw new Error("no"); }, patchMetadata: async () => undefined, stockLots: async () => [],
    lotsAvailable: async (input) => { calls.push(input); return []; },
  };
  beforeAll(() => setInventoryClient(fake));
  afterAll(() => setInventoryClient(null));

  it("scoped: `locations` = the names; another location asked for directly → no inventory call; `all` → no `locations`", async () => {
    const service = new LotStockService();
    const spy = vi.spyOn((await import("../../src/database/prisma-client")).prisma.location, "findMany").mockResolvedValue([{ name: "Safe A" }] as never);
    try {
      await withLocationAccess(user([SAFE_A]), () => service.fromStockLots({ location: "Safe A", limit: 10 } as never));
      expect(calls.pop()).toMatchObject({ location: "Safe A", locations: ["safe a"] });
      calls.length = 0;
      await withLocationAccess(user([SAFE_A]), () => service.fromStockLots({ location: "Vault", limit: 10 } as never));
      expect(calls).toEqual([]);
      await withLocationAccess(user(["all"]), () => service.fromStockLots({ location: "Vault", limit: 10 } as never));
      expect(calls.pop()).not.toHaveProperty("locations");
    } finally {
      spy.mockRestore();
    }
  });
});
