import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Decimal } from "../../src/platform/db";
import { classifyKind } from "../../src/modules/stock/card-kinds";
import { allocate, duplicateLotErrors, type Locked } from "../../src/modules/sale/own-stock";
import { lotCandidates, ownSalePricing } from "../../src/modules/stock/lots";
import { consumptionLines } from "../../src/modules/sale/prepare";
import { loadHolders } from "../../src/modules/stock/holds";
import { saleInputSchema } from "../../src/modules/sale/schemas";
import { canRun, masterFixtures, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, seedLoad } from "../stock-card/support";

/**
 * Sale own stock (ADR-0058 phase A; IT-SO-*): From Stock lots of own stock consumed FIFO at apply, exact reversal on edit / delete,
 * Stock Card ledger kinds, over-consumption refusal, no master call for an own-only Sale. Opt-in like the other DB suites.
 */
const TAG = `so-${randomUUID().slice(0, 8)}`;
const MAKER = ["sale:VIEW", "sale:ADD", "sale:EDIT", "sale:DELETE", "approval-setup:VIEW", "approval-setup:EDIT"];
const APPROVER = ["sale:VIEW", "sale:APPROVE", "approval-setup:VIEW"];
const money = { discount: { type: "NONE" as const, value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [] as unknown[], labor: null };
const OL = `OL${"a".repeat(32)}`;
const OS = `OS${randomUUID()}`;
const ML = `ML${"b".repeat(32)}`;

describe("UT-SO-01 Sale own-stock schema and consumption set", () => {
  const base = { docDate: "2026-11-19", dueDate: "2026-11-30", customerId: randomUUID(), shippingAddressId: randomUUID(), invoiceAddressId: randomUUID(), currency: "THB", exchangeRate: null, ...money };
  const own = (patch: Record<string, unknown> = {}) => ({ source: "OWN_STOCK", lotKey: OL, pcs: 1, weightCt: "0.5", unitPrice: "100", discount: { type: "NONE", value: "0" }, photoIds: [], ...patch });
  const codes = (lines: unknown[]) => {
    const parsed = saleInputSchema.safeParse({ ...base, lines });
    return parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".")}:${(issue as { params?: { code?: string } }).params?.code ?? issue.code}`);
  };
  it("accepts an own lot (OL / OS key); refuses a Memo Stock key, an item id or a Reserve line on it; one lot once per document", () => {
    expect(codes([own(), own({ lotKey: OS })])).toEqual([]);
    expect(codes([own({ lotKey: ML })])).toEqual(["lines.0.reference:invalid"]);
    expect(codes([own({ memoStockId: randomUUID() })])).toEqual(["lines.0.reference:invalid"]);
    expect(codes([own({ lotKey: undefined })])).toEqual(["lines.0.reference:required"]);
    expect(codes([own(), own()])).toEqual(["lines.1.reference:duplicate"]);
  });
  it("a Memo Stock line refuses an own lot key", () => {
    expect(codes([{ ...own(), source: "STOCK" }])).toEqual(["lines.0.reference:invalid"]);
  });
  it("own lines are never sent to master", () => {
    const set = consumptionLines([
      { id: "1", source: "OWN_STOCK", reserveLineId: null, memoStockId: null, lotKey: OL, pcs: 1, weightCt: "1" },
      { id: "2", source: "STOCK", reserveLineId: null, memoStockId: randomUUID(), lotKey: null, pcs: 1, weightCt: "1" },
    ]);
    expect(set.map((line) => line.lineId)).toEqual(["2"]);
  });
  it("FIFO allocation: oldest first, pcs and weight separately, short quantities reported", () => {
    const stock = (id: string, date: string, pcs: number, weight: string): Locked => ({ id, stock_id: id, lot_key: OL, ref_doc_date: date, on_hand_pcs: pcs, on_hand_weight_ct: weight, load_syncing: false });
    const stocks = [stock("a", "2026-11-01", 3, "1.500"), stock("b", "2026-11-05", 4, "2.000")];
    const full = allocate(stocks, 5, new Decimal("2.5"));
    expect([...full.takes].map(([id, take]) => [id, take.pcs, take.weight.toFixed(3)])).toEqual([["a", 3, "1.500"], ["b", 2, "1.000"]]);
    expect([full.shortPcs, full.shortWeight]).toEqual([false, false]);
    const part = allocate(stocks, 1, new Decimal("0.2"));
    expect([...part.takes].map(([id, take]) => [id, take.pcs, take.weight.toFixed(3)])).toEqual([["a", 1, "0.200"]]);
    const short = allocate(stocks, 8, new Decimal("4"));
    expect([short.shortPcs, short.shortWeight]).toEqual([true, true]);
  });
  it("Stock Card registry: SALE_OUT / SALE_OUT_REVERSAL are Sale movements", () => {
    expect(classifyKind("SALE_OUT")).toEqual({ documentType: "sale", effect: "MOVEMENT" });
    expect(classifyKind("SALE_OUT_REVERSAL")).toEqual({ documentType: "sale", effect: "MOVEMENT" });
  });
});

describe("UT-LOT-R2-01 own-stock average Sale Price and duplicate_lot (lot-based-stock R2)", () => {
  it("salePrice = Σ price·q / Σ q over priced rows (SQL sums), 2 dp half-up; 0.00 when none priced; Amount = rounded price × available in the price unit", () => {
    // PER_CT: weights 1.0 @ 200 and 1.5 @ 300 → 260.00; available 3.000 ct (incl. an unpriced row) → 780.00.
    expect(ownSalePricing("PER_CT", "650", "2.5", 6, "3.000")).toEqual({ salePrice: "260.00", saleAmount: "780.00" });
    // PER_PCS weighs by pieces: 1 pc @ 100 + 2 pcs @ 101 = 302 / 3 = 100.666… → 100.67; × 3 pcs = 302.01.
    expect(ownSalePricing("PER_PCS", "302", "3", 3, "9.999")).toEqual({ salePrice: "100.67", saleAmount: "302.01" });
    // Half-up at the second decimal: 100.005 → 100.01.
    expect(ownSalePricing("PER_CT", "100.005", "1", 1, "1.000").salePrice).toBe("100.01");
    // No priced row (all saved with 0) → 0.00 (no prefill), Amount 0.00.
    expect(ownSalePricing("PER_CT", null, null, 2, "1.000")).toEqual({ salePrice: "0.00", saleAmount: "0.00" });
  });
  it("duplicate_lot names every later line of an already named group", () => {
    expect(duplicateLotErrors([{ index: 0, currentLotKey: "OLa" }, { index: 1, currentLotKey: "OLb" }, { index: 2, currentLotKey: "OLa" }, { index: 3, currentLotKey: null }]))
      .toEqual([{ path: "lines.2.reference", code: "duplicate_lot" }]);
  });
});

let h: Harness;
let fx: Awaited<ReturnType<typeof masterFixtures>>;
let maker: Awaited<ReturnType<Harness["user"]>>;
let approver: Awaited<ReturnType<Harness["user"]>>;
let viewer: Awaited<ReturnType<Harness["user"]>>;
const customer = { id: randomUUID(), shipping: randomUUID(), invoice: randomUUID() };
const loadIds: string[] = [];
const saleIds: string[] = [];
const vendorId = randomUUID();

const body = (lines: unknown[]) => ({
  docDate: "2026-11-19", dueDate: "2026-12-19", customerId: customer.id, shippingAddressId: customer.shipping, invoiceAddressId: customer.invoice,
  currency: "THB", exchangeRate: null, ref: TAG, documentNote: "", ...money, lines,
});
const ownLine = (lotKey: string, pcs: number, weightCt: string, patch: Record<string, unknown> = {}) => ({ source: "OWN_STOCK", lotKey, pcs, weightCt, unitPrice: "200", discount: { type: "NONE", value: "0" }, photoIds: [], ...patch });
async function setting(on: boolean) {
  await h.ownerDb.$executeRaw`UPDATE "inventory"."approval_setting" SET "require_approval" = ${on}, "version" = "version" + 1 WHERE "type" = 'sale'`;
}
async function seed(pcs: number, weightCt: string, docDate: string, lot = "SO-LOT", location = "Safe A") {
  const loaded = await seedLoad(h, { pcs, weightCt, docDate, vendorId, lot, stoneCode: `SO-${TAG}`, stone: "Ruby", location });
  loadIds.push(loaded.loadId);
  return loaded;
}
const stockOf = async (id: string) => {
  const s = await h.ownerDb.stock.findUniqueOrThrow({ where: { id } });
  return { onHand: s.on_hand_pcs, onHandW: s.on_hand_weight_ct.toFixed(3), sold: s.sold_pcs, soldW: s.sold_weight_ct.toFixed(3), pcs: s.pcs };
};
async function ledger(stockUuid: string) {
  return (await h.ownerDb.stock_movement.findMany({ where: { stock_uuid: stockUuid, document_type: "sale" }, orderBy: { created_at: "asc" } })).map((row) => [row.kind, row.pcs_delta, row.weight_delta.toFixed(3)]);
}

describe.runIf(canRun)("IT-SO sale own stock on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness();
    fx = await masterFixtures(h, TAG);
    const prisma = h.master.prisma;
    const address = { position: 1, name: `SO Customer ${TAG}`, address: "2 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true };
    await prisma.customer.create({ data: {
      id: customer.id, name: `SO Customer ${TAG}`, nameKey: `so customer ${TAG}`.toLowerCase(), code: `SOC${TAG.slice(-5)}`.toUpperCase(), codeKey: `soc${TAG.slice(-5)}`.toLowerCase(),
      currencyCode: "THB", firstName: "It", email: "so-it@example.test", createdBy: TAG, updatedBy: TAG,
      addresses: { create: [{ ...address, id: customer.shipping, type: "SHIPPING" }, { ...address, id: customer.invoice, type: "INVOICE" }] },
    } });
    maker = await h.user(MAKER, { name: "Own Maker" });
    approver = await h.user(APPROVER, { name: "Own Approver" });
    viewer = await h.user(["sale:VIEW"], { name: "Own Viewer" });
    h.approverIds.push(approver.userId);
  }, 90_000);

  afterAll(async () => {
    if (!h) return;
    await setting(true);
    const db = h.ownerDb;
    await db.sale.deleteMany({ where: { customer_id: customer.id } });
    for (const id of saleIds) await db.stock_hold_document.deleteMany({ where: { document_type: "sale", document_id: id } });
    await cleanupLoads(h, loadIds);
    await h.master.prisma.customer.deleteMany({ where: { id: customer.id } });
    await fx.cleanup();
    await h.close();
  });

  const create = async (lines: unknown[], user = maker) => {
    const response = await user.call("POST", "/sale", body(lines));
    if (response.body.id) saleIds.push(response.body.id);
    return response;
  };
  const lotKeyOf = async (stockUuid: string) => (await h.ownerDb.stock.findUniqueOrThrow({ where: { id: stockUuid } })).lot_key!;

  it("IT-SO-01 auto-approved own-only Sale: lot picked, allocation rows, SALE_OUT ledger, Stock Card header; no master sale-consumption call", async () => {
    await setting(false);
    const stock = await seed(5, "2.500", "2026-11-01");
    const key = await lotKeyOf(stock.id);
    expect(key.startsWith("OL")).toBe(true); // lot-based-stock R2: own stock without a cer no. is a merged group
    const saved = await h.measured(() => create([ownLine(key, 3, "1.500")]));
    expect(saved.result.status).toBe(201);
    expect(saved.result.body).toMatchObject({ status: "APPROVED", version: 1 });
    expect(saved.master).toEqual(["POST /internal/v1/inventory/sale/prepare", "POST /internal/v1/inventory/document-numbering/resolve"]);
    expect(await stockOf(stock.id)).toEqual({ onHand: 2, onHandW: "1.000", sold: 3, soldW: "1.500", pcs: 5 });
    expect(await ledger(stock.id)).toEqual([["SALE_OUT", -3, "-1.500"]]);
    const allocs = await h.ownerDb.sale_line_alloc.findMany({ where: { sale_line: { sale_id: saved.result.body.id } } });
    expect(allocs.map((row) => [row.own_stock_uuid, row.memo_stock_id, row.stock_id, row.pcs])).toEqual([[stock.id, null, stock.stockId, 3]]);
    const header = await h.ownerDb.stock_hold_document.findUniqueOrThrow({ where: { document_type_document_id: { document_type: "sale", document_id: saved.result.body.id } } });
    expect(header).toMatchObject({ document_no: saved.result.body.docNo, party_id: customer.id });
    const detail = await maker.call("GET", `/sale/${saved.result.body.id}`);
    expect(detail.body.lines[0]).toMatchObject({ source: "OWN_STOCK", lotKey: key, stockId: "", allocated: true, sourceDoc: { type: "LOAD", id: stock.loadId, docNo: stock.docNo }, capPcs: 5, capWeightCt: "2.500" });
    expect(await h.ownerDb.sale_line.findFirst({ where: { sale_id: saved.result.body.id }, select: { source: true, unit_price: true } })).toMatchObject({ source: "OWN_STOCK" });
    // INV-20261204-002 E-6: the load's holders name the Sale that took its stock (LOAD_TO_STOCK_IN_USE / load detail).
    expect(await loadHolders(h.ownerDb, stock.loadId)).toEqual([{ documentType: "sale", documentNo: saved.result.body.docNo }]);
  });

  it("IT-SO-UL01 ADR-0068 Phase 2: a user given only Safe A cannot take Safe B stock (422 LOCATION_FORBIDDEN, nothing saved); a kept line saves, an increased one is refused", async () => {
    await setting(false);
    const [safeA] = await h.master.prisma.$queryRaw<{ id: string }[]>`SELECT "id"::text AS "id" FROM "partner"."location" WHERE lower("name") = 'safe a'`;
    const scoped = await h.user(MAKER, { name: "Safe A Maker", locationKeys: [safeA.id] });
    const stock = await seed(6, "3.000", "2026-11-03", "SO-UL", "Safe B");
    const key = await lotKeyOf(stock.id);
    const refused = await create([ownLine(key, 1, "0.500")], scoped);
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 0, location: "Safe B" }] } });
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 6, sold: 0 });
    const saved = await create([ownLine(key, 2, "1.000")]);
    expect(saved.status).toBe(201);
    const detail = (await scoped.call("GET", `/sale/${saved.body.id}`)).body;
    const kept = await scoped.call("PUT", `/sale/${saved.body.id}`, { ...body([{ ...ownLine(key, 2, "1.000"), id: detail.lines[0].id }]), expectedVersion: detail.version });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    const again = (await scoped.call("GET", `/sale/${saved.body.id}`)).body;
    const more = await scoped.call("PUT", `/sale/${saved.body.id}`, { ...body([{ ...ownLine(key, 3, "1.500"), id: again.lines[0].id }]), expectedVersion: again.version });
    expect(more.status).toBe(422);
    expect(more.body.error.code).toBe("LOCATION_FORBIDDEN");
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 4, sold: 2 });
  });

  it("IT-SO-02 edit down returns exactly what was taken; edit up takes more; delete returns everything; the ledger nets to zero", async () => {
    await setting(false);
    const stock = await seed(6, "3.000", "2026-11-02", "SO-LOT-2");
    const key = await lotKeyOf(stock.id);
    const saved = await create([ownLine(key, 4, "2.000")]);
    expect(saved.status).toBe(201);
    const id = saved.body.id as string;
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 2, sold: 4 });
    const detail = (await maker.call("GET", `/sale/${id}`)).body;
    // The line's own quantity counts as available again at edit (cap 6), so the edit may go up to the whole lot.
    expect(detail.lines[0]).toMatchObject({ capPcs: 6, capWeightCt: "3.000" });
    const down = await maker.call("PUT", `/sale/${id}`, { ...body([{ ...ownLine(key, 1, "0.500"), id: detail.lines[0].id }]), expectedVersion: detail.version });
    expect(down.status).toBe(200);
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 5, sold: 1 });
    const second = (await maker.call("GET", `/sale/${id}`)).body;
    const up = await maker.call("PUT", `/sale/${id}`, { ...body([{ ...ownLine(key, 6, "3.000"), id: second.lines[0].id }]), expectedVersion: second.version });
    expect(up.status).toBe(200);
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 0, sold: 6 });
    const after = (await maker.call("GET", `/sale/${id}`)).body;
    const deleted = await maker.call("POST", `/sale/${id}/delete`, { expectedVersion: after.version });
    expect(deleted.status).toBe(200);
    expect(await stockOf(stock.id)).toMatchObject({ onHand: 6, onHandW: "3.000", sold: 0, soldW: "0.000" });
    expect(await h.ownerDb.sale_line_alloc.count({ where: { sale_line: { sale_id: id } } })).toBe(0);
    // INV-20261204-002 E-6: a deleted Sale gave the stock back, so it no longer holds the load.
    expect(await loadHolders(h.ownerDb, stock.loadId)).toEqual([]);
    const net = (await h.ownerDb.stock_movement.aggregate({ where: { stock_uuid: stock.id, document_type: "sale" }, _sum: { pcs_delta: true } }))._sum.pcs_delta;
    expect(net).toBe(0);
  });

  it("IT-SO-03 over-consumption: Save refuses above what is on hand (exceeds_pending); an Approve that lost the race is SALE_SOURCE_SHORT and changes nothing", async () => {
    await setting(true);
    const s = await seed(3, "1.500", "2026-11-03", "SO-LOT-3");
    const key = await lotKeyOf(s.id);
    const tooMany = await create([ownLine(key, 4, "1.000")]);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error).toMatchObject({ code: "VALIDATION_ERROR", details: { fieldErrors: [{ path: "lines.0.pcs", code: "exceeds_pending", params: { availablePcs: 3, availableWeightCt: "1.500" } }] } });
    const draft = await create([ownLine(key, 2, "1.000")]);
    expect(draft.body).toMatchObject({ status: "DRAFT" });
    expect(await stockOf(s.id)).toMatchObject({ onHand: 3, sold: 0 });
    const submitted = await maker.call("POST", `/sale/${draft.body.id}/submit`, { expectedVersion: 1 });
    expect(submitted.status).toBe(200);
    await h.ownerDb.stock.update({ where: { id: s.id }, data: { on_hand_pcs: 1, on_hand_weight_ct: "0.500", reserved_pcs: 2, reserved_weight_ct: "1.000" } });
    const refused = await approver.call("POST", `/sale/${draft.body.id}/approve`, { expectedVersion: 2 });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatchObject({ code: "SALE_SOURCE_SHORT", details: { fieldErrors: expect.arrayContaining([expect.objectContaining({ path: "lines.0.pcs", code: "exceeds_pending", params: expect.objectContaining({ availablePcs: 1 }) })]) } });
    expect(await stockOf(s.id)).toMatchObject({ onHand: 1, sold: 0 });
    expect((await maker.call("GET", `/sale/${draft.body.id}`)).body).toMatchObject({ status: "PENDING_APPROVAL", syncing: false });
    // Stock held by a Reserve (reserved bucket) is not sold: the lot shows only the on-hand piece.
    await h.ownerDb.stock.update({ where: { id: s.id }, data: { on_hand_pcs: 3, on_hand_weight_ct: "1.500", reserved_pcs: 0, reserved_weight_ct: "0" } });
    const approved = await approver.call("POST", `/sale/${draft.body.id}/approve`, { expectedVersion: 2 });
    expect(approved.status).toBe(200);
    expect(await stockOf(s.id)).toMatchObject({ onHand: 1, sold: 2 });
    expect(await ledger(s.id)).toEqual([["SALE_OUT", -2, "-1.000"]]);
  });

  it("IT-SO-04 a lot with nothing on hand is SALE_REFERENCE_INVALID; a view-only user cannot create", async () => {
    await setting(false);
    const gone = await create([ownLine(`OS${randomUUID()}`, 1, "0.100")]);
    expect(gone.status).toBe(422);
    expect(gone.body.error).toMatchObject({ code: "SALE_REFERENCE_INVALID", details: { fieldErrors: [{ path: "lines.0.reference", code: "unavailable" }] } });
    const denied = await create([ownLine(OL, 1, "0.100")], viewer);
    expect(denied.status).toBe(403);
  });

  it("IT-INV-20261209-001 a stock with nothing left is listed only for the document that holds it (heldIds)", async () => {
    const lot = `SO-HELD-${TAG}`;
    const a = await seed(1, "0.500", "2026-11-07", lot);
    const b = await seed(2, "1.000", "2026-11-08", lot);
    const key = await lotKeyOf(a.id);
    // A Reserve holds all of A (on hand → reserved).
    await h.ownerDb.stock.update({ where: { id: a.id }, data: { on_hand_pcs: 0, on_hand_weight_ct: 0, reserved_pcs: 1, reserved_weight_ct: "0.500" } });
    const ids = async (heldIds?: string[]) => (await lotCandidates(h.ownerDb, [key], heldIds)).groups[0].rows.map((row) => [row.stockUuid, row.onHandPcs]);
    expect(await ids()).toEqual([[b.id, 2]]);
    expect(await ids([a.id])).toEqual([[a.id, 0], [b.id, 2]]);
    // A held id of another lot adds nothing; a reversed stock stays out even when named.
    expect(await ids([randomUUID()])).toEqual([[b.id, 2]]);
    await h.ownerDb.stock.update({ where: { id: b.id }, data: { on_hand_pcs: 0, on_hand_weight_ct: 0, consumed_pcs: 2, consumed_weight_ct: "1.000", status: "REVERSED" } });
    expect(await ids([a.id, b.id])).toEqual([[a.id, 0]]);
  });

  it("IT-LOT-R2-02 (Sale) a draft line with a stored OS key approves over the merged group FIFO; the next save re-keys it; two lines of one group → duplicate_lot", async () => {
    await setting(true);
    const lot = `SO-R2-${TAG}`;
    const a = await seed(2, "1.000", "2026-11-05", lot);
    const b = await seed(3, "1.500", "2026-11-06", lot);
    const key = await lotKeyOf(a.id);
    expect(await lotKeyOf(b.id)).toBe(key);
    const legacyB = `OS${b.id}`;
    // Save with the legacy key: the stored line takes the CURRENT key (re-key) and the group's count.
    const draft = await create([ownLine(legacyB, 1, "0.500")]);
    expect(draft.body).toMatchObject({ status: "DRAFT" });
    expect(await h.ownerDb.sale_line.findFirstOrThrow({ where: { sale_id: draft.body.id } })).toMatchObject({ lot_key: key, stock_count: 2 });
    // A draft saved before the migration (simulated): the line names B only; approve allocates FIFO over the group (A first).
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale_line" SET "lot_key" = ${legacyB}, "stock_count" = 1 WHERE "sale_id" = ${draft.body.id}::uuid`;
    expect((await maker.call("POST", `/sale/${draft.body.id}/submit`, { expectedVersion: 1 })).status).toBe(200);
    const approved = await approver.call("POST", `/sale/${draft.body.id}/approve`, { expectedVersion: 2 });
    expect(approved.status).toBe(200);
    expect(await stockOf(a.id)).toMatchObject({ onHand: 1, sold: 1 });
    expect(await stockOf(b.id)).toMatchObject({ onHand: 3, sold: 0 });
    expect((await maker.call("GET", `/sale/${draft.body.id}`)).body.lines[0]).toMatchObject({ lotKey: legacyB, allocated: true });
    // Two lines resolving to one group: refused at Save (VALIDATION_ERROR duplicate_lot) ...
    const twice = await create([ownLine(key, 1, "0.500"), ownLine(`OS${a.id}`, 1, "0.500")]);
    expect(twice.status).toBe(422);
    expect(twice.body.error).toMatchObject({ code: "VALIDATION_ERROR", details: { fieldErrors: [{ path: "lines.1.reference", code: "duplicate_lot" }] } });
    // ... and at Approve of a legacy draft (nothing sold).
    const other = await seed(1, "0.500", "2026-11-06", `${lot}-X`);
    const pair = await create([ownLine(key, 1, "0.500"), ownLine(await lotKeyOf(other.id), 1, "0.500")]);
    expect(pair.status).toBe(201);
    expect((await maker.call("POST", `/sale/${pair.body.id}/submit`, { expectedVersion: 1 })).status).toBe(200);
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale_line" SET "lot_key" = ${`OS${b.id}`} WHERE "sale_id" = ${pair.body.id}::uuid AND "position" = 2`;
    const refused = await approver.call("POST", `/sale/${pair.body.id}/approve`, { expectedVersion: 2 });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toMatchObject({ code: "VALIDATION_ERROR", details: { fieldErrors: [{ path: "lines.1.reference", code: "duplicate_lot" }] } });
    expect(await stockOf(b.id)).toMatchObject({ onHand: 3, sold: 0 });
    expect((await maker.call("GET", `/sale/${pair.body.id}`)).body).toMatchObject({ status: "PENDING_APPROVAL" });
  });

  it("IT-LOT-R2-01 migration 20261208090000: the OL guard aborts while a Sale line stores an OL key; the rollback restores OS + id and its own guard; re-apply restores OL keys and the index", async () => {
    const sql = (path: string) => readFileSync(resolve(__dirname, "../../prisma", path), "utf8").split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    // Split on top-level statement ends (a DO $$ … $$ block stays whole).
    const statements = (text: string) => text.split(/;\n/).reduce<string[]>((all, part) => {
      const last = all.at(-1);
      if (last !== undefined && (last.match(/\$\$/g) ?? []).length % 2 === 1) all[all.length - 1] = `${last};\n${part}`; else all.push(part);
      return all;
    }, []).map((part) => part.trim()).filter(Boolean);
    const up = statements(sql("migrations/20261208090000_own_lot_key_without_price/migration.sql"));
    const down = statements(sql("rollback/20261208090000_own_lot_key_without_price.down.sql"));
    expect(await h.ownerDb.sale_line.count({ where: { lot_key: { startsWith: "OL" } } })).toBeGreaterThan(0);
    await expect(h.ownerDb.$executeRawUnsafe(up[0])).rejects.toThrow(/own_lot_key_without_price/);
    await expect(h.ownerDb.$executeRawUnsafe(down[0])).rejects.toThrow(/forward-fix only/);
    const stock = await seed(1, "0.500", "2026-11-07", `SO-MIG-${TAG}`);
    const rollback = new Error("rollback");
    await expect(h.ownerDb.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM "inventory"."sale_line" WHERE "lot_key" LIKE 'OL%'`;
      for (const statement of down) await tx.$executeRawUnsafe(statement);
      expect((await tx.$queryRaw<{ lot_key: string }[]>`SELECT "lot_key" FROM "inventory"."stock" WHERE "id" = ${stock.id}::uuid`)[0].lot_key).toBe(`OS${stock.id}`);
      for (const statement of up) await tx.$executeRawUnsafe(statement);
      expect((await tx.$queryRaw<{ lot_key: string }[]>`SELECT "lot_key" FROM "inventory"."stock" WHERE "id" = ${stock.id}::uuid`)[0].lot_key).toMatch(/^OL[0-9a-f]{32}$/);
      const [index] = await tx.$queryRaw<{ def: string }[]>`SELECT pg_get_indexdef(i.indexrelid) AS def FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relname = 'stock_lot_open_idx'`;
      expect(index.def).toMatch(/\(lot_key, ref_doc_date, stock_id\) WHERE/);
      throw rollback;
    }, { timeout: 30_000 })).rejects.toBe(rollback);
  });
});
