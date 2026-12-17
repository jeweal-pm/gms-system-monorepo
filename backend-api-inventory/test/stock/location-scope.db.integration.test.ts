/* eslint-disable @typescript-eslint/no-explicit-any -- loosely typed JSON bodies */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, masterModule, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, internalApi, seedLoad } from "../stock-card/support";

/**
 * ADR-0068 Phase 2 (BE-UL-003), IT-UL-I*: a user given only "Safe A" is offered only Safe A stock in the inventory pickers and the
 * From Stock lots master asks for, and a save that takes Safe B stock is refused with 422 LOCATION_FORBIDDEN. `all` and Super Admin
 * see everything; the To side of a transfer is free (Q-UL-03). Opt-in like the other DB suites.
 */
const TAG = `ul-${randomUUID().slice(0, 8)}`;
const LEAVES = ["stock-transfer-location", "merge-split", "stock-adjustment"];
const GRANTS = LEAVES.flatMap((leaf) => ["VIEW", "ADD", "EDIT"].map((action) => `${leaf}:${action}`));
const attrs = { stoneCodeId: null, stoneCode: "", stone: "Ruby", shape: "Oval", size: "", color: "Red", clarity: "", cutting: "", quality: "", cerType: "", cerNo: "" };

let h: Harness;
let scoped: Awaited<ReturnType<Harness["user"]>>;
let everyone: Awaited<ReturnType<Harness["user"]>>;
let nowhere: Awaited<ReturnType<Harness["user"]>>;
const loads: string[] = [];
const transfers: string[] = [];
const splits: string[] = [];
let safeA: { id: string; lotKey: string };
let safeB: { id: string; lotKey: string };

async function stock(location: string) {
  const seeded = await seedLoad(h, { pcs: 10, weightCt: "5.000", location, lot: `${TAG}-${loads.length}`, stoneCode: `${TAG}-${location.replace(/\W/g, "")}` });
  loads.push(seeded.loadId);
  const row = await h.ownerDb.stock.findUniqueOrThrow({ where: { id: seeded.id } });
  return { id: seeded.id, lotKey: row.lot_key! };
}
const ids = (body: any) => (body.items as any[]).map((item) => item.stockUuid).filter((id) => id === safeA.id || id === safeB.id).sort();

describe.runIf(canRun)("IT-UL-I location scope on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness();
    const { ensureTestLocations } = await masterModule("test/partner-shared/locations");
    await ensureTestLocations(h.master.prisma);
    const [a] = await h.master.prisma.$queryRaw<{ id: string }[]>`SELECT "id"::text AS "id" FROM "partner"."location" WHERE lower("name") = 'safe a'`;
    scoped = await h.user(GRANTS, { locationKeys: [a.id] });
    everyone = await h.user(GRANTS, { locationKeys: ["all"] });
    nowhere = await h.user(GRANTS, { locationKeys: [randomUUID()] });
    safeA = await stock("Safe A");
    safeB = await stock("Safe B");
  }, 90_000);

  afterAll(async () => {
    if (!h) return;
    for (const id of transfers) await h.ownerDb.$executeRaw`DELETE FROM "inventory"."stock_transfer" WHERE "id" = ${id}::uuid`.catch(() => undefined);
    for (const id of splits) await h.ownerDb.$executeRaw`DELETE FROM "inventory"."merge_split" WHERE "id" = ${id}::uuid`.catch(() => undefined);
    await cleanupLoads(h, loads);
    await h.close();
  });

  it("IT-UL-I01 pickers: Transfer (From) and Merge/Split list only Safe A; Adjustment of Safe B is empty; `all` sees both; an unknown id sees none", async () => {
    const q = `?q=${TAG}`;
    expect(ids((await scoped.call("GET", `/stock-transfer-location/stock${q}`)).body)).toEqual([safeA.id]);
    expect(ids((await scoped.call("GET", `/merge-split/stock${q}`)).body)).toEqual([safeA.id]);
    expect(ids((await scoped.call("GET", `/stock-adjustment/stock${q}&location=Safe%20A`)).body)).toEqual([safeA.id]);
    expect(ids((await scoped.call("GET", `/stock-adjustment/stock${q}&location=Safe%20B`)).body)).toEqual([]);
    expect(ids((await everyone.call("GET", `/stock-transfer-location/stock${q}`)).body)).toEqual([safeA.id, safeB.id].sort());
    expect(ids((await nowhere.call("GET", `/merge-split/stock${q}`)).body)).toEqual([]);
  });

  it("IT-UL-I02 internal From Stock lots: `locations` limits our lots; an empty list returns none; absent = all", async () => {
    const internal = internalApi(h);
    const lots = async (body: Record<string, unknown>) => {
      const response = await internal.call("POST", "/stock/lots/available", { q: TAG, limit: 50, ...body });
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return (response.body.items as any[]).map((item) => item.lotKey).filter((key) => key === safeA.lotKey || key === safeB.lotKey).sort();
    };
    expect(await lots({ locations: ["safe a"] })).toEqual([safeA.lotKey]);
    expect(await lots({ locations: [] })).toEqual([]);
    expect(await lots({})).toEqual([safeA.lotKey, safeB.lotKey].sort());
  });

  it("IT-UL-I03 Stock Transfer: FROM Safe B is refused (422, nothing saved); FROM Safe A to Safe B is fine (the To side is free)", async () => {
    const line = (id: string, toLocation: string) => ({ fromStockUuid: id, onHandPcs: 10, onHandWeightCt: "5.000", toLocation, pcs: 1, weightCt: "0.500" });
    const refused = await scoped.call("POST", "/stock-transfer-location", { docDate: "2026-12-14", ref: TAG, lines: [line(safeA.id, "Safe B"), line(safeB.id, "Safe A")] });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 1, location: "Safe B" }] } });
    expect(await h.ownerDb.stock_transfer.count({ where: { ref: TAG } })).toBe(0);
    const saved = await scoped.call("POST", "/stock-transfer-location", { docDate: "2026-12-14", ref: TAG, lines: [line(safeA.id, "Safe B")] });
    if (saved.body.id) transfers.push(saved.body.id);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
  });

  it("IT-UL-I04 Merge/Split with a Safe B source and Stock Adjustment of a Safe B stock are refused (422 LOCATION_FORBIDDEN)", async () => {
    const result = (pcs: number, weightCt: string) => ({ sourceKey: "a", attrs, location: "Safe B", lot: "R", parcel: "", pcs, weightCt, stockPrice: "300", salePrice: "450", itemNote: "", photoIds: [] });
    const split = await scoped.call("POST", "/merge-split", {
      docDate: "2026-12-14", mode: "SPLIT", ref: TAG, note: "", sources: [{ key: "a", stockUuid: safeB.id, availPcs: 10, availWeightCt: "5.000" }],
      results: [result(4, "2.000"), result(6, "3.000")],
    });
    if (split.body.id) splits.push(split.body.id);
    expect(split.status, JSON.stringify(split.body)).toBe(422);
    expect(split.body.error).toMatchObject({ code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 0, location: "Safe B" }] } });
    const adjust = await scoped.call("POST", "/stock-adjustment", {
      docDate: "2026-12-14", location: "Safe B", ref: TAG, note: "",
      lines: [{ stockUuid: safeB.id, stockPcs: 10, stockWeightCt: "5.000", physicalPcs: 9, physicalWeightCt: "4.500", physicalPrice: null, remark: "" }],
    });
    expect(adjust.status, JSON.stringify(adjust.body)).toBe(422);
    expect(adjust.body.error.code).toBe("LOCATION_FORBIDDEN");
    expect(await h.ownerDb.stock_adjustment.count({ where: { ref: TAG } })).toBe(0);
  });
});
