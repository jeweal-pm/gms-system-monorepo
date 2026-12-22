/* eslint-disable @typescript-eslint/no-explicit-any -- api-master Prisma client and services are loaded untyped (separate tsconfig) */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, masterFixtures, masterModule, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, seedLoad } from "../stock-card/support";
import { BOTH_GRANT } from "../stock-value/support";

/**
 * Sale From Memo Out over OWN stock (sale SA rev 2, ADR-0069; IT-SL-B21..B26, IT-SC-R3-*, IT-SV-R4-* with owner amendments A-1..A-4).
 * A Memo Out line holds Load to Stock stock (inventory memo_out bucket); the Sale settles it through the REAL master consumption
 * (oldest seq first, `sold_*` on the line and allocation), inventory moves memo_out -> sold and writes SALE_OUT; edit / delete return
 * exactly that. Stock Card / Stock Value move the sold part off the Memo Out row onto the Sale row; Stock Value counts what is still out
 * on memo at cost. Opt-in like the other DB suites.
 */
const TAG = `sm-${randomUUID().slice(0, 8)}`;
const MAKER = ["sale:VIEW", "sale:ADD", "sale:EDIT", "sale:DELETE", "approval-setup:VIEW", "approval-setup:EDIT"];
const money = { discount: { type: "NONE" as const, value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [] as unknown[], labor: null };

let h: Harness;
let fx: Awaited<ReturnType<typeof masterFixtures>>;
let maker: Awaited<ReturnType<Harness["user"]>>;
let viewer: Awaited<ReturnType<Harness["user"]>>;
let prisma: any;
let outstandingService: any;
let returnService: any;
let memoOutUsedBy: (client: any, id: string) => Promise<string | null>;
const customer = { id: randomUUID(), shipping: randomUUID(), invoice: randomUUID() };
const vendorId = randomUUID();
const loadIds: string[] = [];
const memoOutIds: string[] = [];
const saleIds: string[] = [];

async function setting(on: boolean) {
  await h.ownerDb.$executeRaw`UPDATE "inventory"."approval_setting" SET "require_approval" = ${on}, "version" = "version" + 1 WHERE "type" = 'sale'`;
}

/**
 * An approved own-stock Memo Out of `out` pieces out of a fresh PER_PCS stock (price list 2,040 / pc, cost 200 / pc, the owner's worked
 * example): master memo_out + line + allocation, inventory hold document + MEMO_OUT ledger row + memo_out bucket.
 */
async function ownMemoOut(total: number, out: number) {
  const stoneCode = `SM-${TAG}-${loadIds.length}`;
  const stock = await seedLoad(h, { pcs: total, weightCt: (total / 2).toFixed(3), vendorId, lot: `SM-${TAG.slice(-4)}`, stoneCode });
  loadIds.push(stock.loadId);
  const db = h.ownerDb;
  const outW = (out / 2).toFixed(3);
  const seeded = await db.stock.update({ where: { id: stock.id }, data: {
    price_unit: "PER_PCS", sale_price: "2040", unit_cost_base: "200",
    on_hand_pcs: total - out, on_hand_weight_ct: ((total - out) / 2).toFixed(3), memo_out_pcs: out, memo_out_weight_ct: outW,
  } });
  const memoOutId = randomUUID();
  const lineId = randomUUID();
  memoOutIds.push(memoOutId);
  const run = Math.floor(Math.random() * 1_000_000) + 1;
  const docNo = `MO-${TAG}-${run}`;
  await prisma.$executeRaw`
    INSERT INTO "partner"."memo_out" ("id", "running_no", "doc_no", "status", "doc_date", "due_date", "customer_id", "customer_code_snapshot", "customer_name_snapshot", "shipping_address_snapshot",
      "invoice_address_snapshot", "currency_code", "discount_type", "discount_value", "tax_enabled", "tax_rate", "tax_included", "subtotal", "discount_amount", "price_before_tax", "tax_amount",
      "charges_amount", "labor_amount", "grand_total", "created_by", "updated_by", "line_count", "total_pcs", "total_weight_ct", "approved_at", "approved_by", "auto_approved")
    VALUES (${memoOutId}::uuid, ${run}::int, ${docNo}, 'APPROVED', '2026-11-10'::date, '2026-12-10'::date, ${customer.id}::uuid, 'C', 'C', '', '', 'THB', 'NONE', 0, false, 7, false, 0, 0, 0, 0, 0, 0, 0,
      'it', 'it', 1, ${out}::int, ${outW}::numeric, now(), 'it', true)`;
  await prisma.$executeRaw`
    INSERT INTO "partner"."memo_out_line" ("id", "memo_out_id", "position", "source", "stone", "pcs", "weight_ct", "price_unit", "unit_price", "amount", "own_stock_id", "stock_id",
      "stock_pending_pcs", "stock_pending_weight_ct", "lot", "location")
    VALUES (${lineId}::uuid, ${memoOutId}::uuid, 1, 'OWN_STOCK', 'Ruby', ${out}::int, ${outW}::numeric, 'PER_PCS', 2500, ${2500 * out}::numeric, ${stock.id}::uuid, ${stock.stockId},
      ${total}::int, ${(total / 2).toFixed(3)}::numeric, 'SM', 'Safe A')`;
  await prisma.$executeRaw`
    INSERT INTO "partner"."memo_out_line_alloc" ("id", "line_id", "seq", "own_stock_id", "stock_id", "pcs", "weight_ct")
    VALUES (gen_random_uuid(), ${lineId}::uuid, 1, ${stock.id}::uuid, ${stock.stockId}, ${out}::int, ${outW}::numeric)`;
  await db.stock_hold_document.create({ data: { document_type: "memo-out", document_id: memoOutId, applied_revision: 1, request_hash: "a".repeat(64), document_no: docNo, doc_date: new Date("2026-11-10T00:00:00Z"), party_id: customer.id, party_name: "SM Customer" } });
  await db.stock_movement.create({ data: {
    id: randomUUID(), stock_uuid: stock.id, kind: "MEMO_OUT", document_type: "memo-out", document_id: memoOutId, revision: 1,
    pcs_delta: -out, weight_delta: (-out / 2).toFixed(3), cost_delta_base: "0", created_by: "it",
  } });
  await db.stock_hold.create({ data: { id: randomUUID(), document_type: "memo-out", document_id: memoOutId, stock_uuid: stock.id, kind: "MEMO_OUT", pcs: out, weight_ct: outW, revision: 1, document_no: docNo } });
  return { stock, memoOutId, lineId, docNo, stoneCode, cardKey: seeded.card_key! };
}
const mLine = (memoOutLineId: string, pcs: number, patch: Record<string, unknown> = {}) => ({
  source: "MEMO_OUT", memoOutLineId, pcs, weightCt: (pcs / 2).toFixed(3), unitPrice: "3000", discount: { type: "NONE", value: "0" }, photoIds: [], ...patch,
});
const body = (lines: unknown[]) => ({
  docDate: "2026-11-19", dueDate: "2026-12-19", customerId: customer.id, shippingAddressId: customer.shipping, invoiceAddressId: customer.invoice,
  currency: "THB", exchangeRate: null, ref: TAG, documentNote: "", ...money, lines,
});
const stockOf = async (id: string) => {
  const s = await h.ownerDb.stock.findUniqueOrThrow({ where: { id } });
  return { onHand: s.on_hand_pcs, memoOut: s.memo_out_pcs, sold: s.sold_pcs, memoOutW: s.memo_out_weight_ct.toFixed(3), soldW: s.sold_weight_ct.toFixed(3) };
};
const holdOf = async (memoOutId: string, stockUuid: string) => (await h.ownerDb.stock_hold.findFirst({ where: { document_type: "memo-out", document_id: memoOutId, stock_uuid: stockUuid } }))?.pcs ?? 0;
const masterLine = async (lineId: string) => {
  const l = await prisma.memoOutLine.findUniqueOrThrow({ where: { id: lineId } });
  const a = await prisma.memoOutLineAlloc.findMany({ where: { lineId } });
  return { sold: l.soldPcs, soldW: l.soldWeightCt.toFixed(3), allocSold: a.map((row: { soldPcs: number }) => row.soldPcs) };
};
const picker = async (docNo: string) => {
  const response = await maker.call("GET", `/sale/memo-out-lines?customerId=${customer.id}&currency=THB&q=${encodeURIComponent(docNo)}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.items as any[];
};
const cardRows = async (key: string) => {
  const response = await viewer.call("GET", `/stock-card/cards/${key}/transactions?pageSize=50`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return (response.body.items as any[]).map((row) => [row.docType, row.inPcs, row.outPcs, row.balancePcs]);
};
const valueRows = async (key: string, query = "") => {
  const response = await viewer.call("GET", `/stock-value/cards/${key}/transactions?pageSize=50${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: any[]; totals: any; valuation: any; opening: any };
};
const valueHeader = async (key: string) => (await viewer.call("GET", `/stock-value/cards/${key}`)).body;
const valueList = async (stoneCode: string, query = "") => {
  const response = await viewer.call("GET", `/stock-value/cards?q=${encodeURIComponent(stoneCode)}${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: any[]; totals: any };
};
async function saveSale(lines: unknown[]) {
  const saved = await maker.call("POST", "/sale", body(lines));
  if (saved.body?.id) saleIds.push(saved.body.id);
  return saved;
}
async function deleteSale(id: string) {
  const detail = (await maker.call("GET", `/sale/${id}`)).body;
  expect((await maker.call("POST", `/sale/${id}/delete`, { expectedVersion: detail.version })).status).toBe(200);
}

describe.runIf(canRun)("IT-SL-B2x Sale From Memo Out over own stock", () => {
  beforeAll(async () => {
    h = await startHarness();
    fx = await masterFixtures(h, TAG);
    prisma = h.master.prisma;
    const { MemoOutstandingService } = await masterModule("src/trade-document/memo-outstanding.service");
    const { MemoOutReturnService } = await masterModule("src/trade-document/memo-out-return.service");
    memoOutUsedBy = (await masterModule("src/trade-document/memo-out.service")).memoOutUsedBy;
    outstandingService = new MemoOutstandingService();
    returnService = new MemoOutReturnService();
    const address = { position: 1, name: `SM Customer ${TAG}`, address: "2 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true };
    await prisma.customer.create({ data: {
      id: customer.id, name: `SM Customer ${TAG}`, nameKey: `sm customer ${TAG}`.toLowerCase(), code: `SMC${TAG.slice(-5)}`.toUpperCase(), codeKey: `smc${TAG.slice(-5)}`.toLowerCase(),
      currencyCode: "THB", firstName: "It", email: "sm-it@example.test", createdBy: TAG, updatedBy: TAG,
      addresses: { create: [{ ...address, id: customer.shipping, type: "SHIPPING" }, { ...address, id: customer.invoice, type: "INVOICE" }] },
    } });
    maker = await h.user(MAKER, { name: "Memo Out Sale Maker" });
    viewer = await h.user(BOTH_GRANT, { name: "Stock Value Viewer" });
  }, 90_000);

  afterAll(async () => {
    if (!h) return;
    await setting(true);
    const db = h.ownerDb;
    await db.sale.deleteMany({ where: { customer_id: customer.id } });
    await prisma.saleConsumption.deleteMany({ where: { saleId: { in: saleIds } } });
    for (const id of saleIds) await db.stock_hold_document.deleteMany({ where: { document_type: "sale", document_id: id } });
    await prisma.memoOut.deleteMany({ where: { id: { in: memoOutIds } } });
    await cleanupLoads(h, loadIds);
    for (const id of memoOutIds) await db.stock_hold_document.deleteMany({ where: { document_type: "memo-out", document_id: id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await fx.cleanup();
    await h.close();
  });

  it("IT-SL-B21..B24 picker lists the line; Sale approves: line / allocation sold, stock memo_out -> sold, hold unchanged, SALE_OUT; caps, Memo Outstanding Sold, MEMO_OUT_IN_USE; edit and delete return exactly", async () => {
    await setting(false);
    const m = await ownMemoOut(10, 4);
    expect(await picker(m.docNo)).toEqual([expect.objectContaining({
      memoOutLineId: m.lineId, memoOutId: m.memoOutId, memoOutNo: m.docNo, stockKind: "OWN_STOCK", stockId: m.stock.stockId, priceUnit: "PER_PCS",
      sentPcs: 4, soldPcs: 0, outstandingPcs: 4, outstandingWeightCt: "2.000", unitPrice: "2500.00", netUnitPrice: "2500.0000",
    })]);

    const saved = await saveSale([mLine(m.lineId, 3)]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body).toMatchObject({ status: "APPROVED" });
    expect(await masterLine(m.lineId)).toEqual({ sold: 3, soldW: "1.500", allocSold: [3] });
    expect(await stockOf(m.stock.id)).toEqual({ onHand: 6, memoOut: 1, sold: 3, memoOutW: "0.500", soldW: "1.500" });
    expect(await holdOf(m.memoOutId, m.stock.id)).toBe(4);
    const ledger = await h.ownerDb.stock_movement.findMany({ where: { stock_uuid: m.stock.id, document_type: "sale" } });
    expect(ledger.map((row) => [row.kind, row.pcs_delta, row.weight_delta.toFixed(3)])).toEqual([["SALE_OUT", -3, "-1.500"]]);

    const detail = (await maker.call("GET", `/sale/${saved.body.id}`)).body;
    expect(detail.lines[0]).toMatchObject({
      source: "MEMO_OUT", memoOutLineId: m.lineId, memoOutPrice: "2500.00", sourceDoc: { type: "MEMO_OUT", id: m.memoOutId, docNo: m.docNo }, capPcs: 4,
    });
    expect((await picker(m.docNo))[0]).toMatchObject({ outstandingPcs: 1, outstandingWeightCt: "0.500" });
    // Memo Out Return picker caps at memo - return - sold (BE-SL-205)
    const returnable = await returnService.outstanding({ customerId: customer.id, currency: "THB", q: m.docNo, limit: 20 });
    expect(returnable.items).toEqual([expect.objectContaining({ memoOutLineId: m.lineId, outstandingPcs: 1, outstandingWeightCt: "0.500" })]);
    // SQ-SL-09: Memo Outstanding > Customer fills the Sold column; outstanding = memo - return - sold
    const items = await outstandingService.customerItems({ memoOutIds: [m.memoOutId] });
    expect(items.items[0]).toMatchObject({ sold: { pcs: 3, weightCt: "1.500" }, outstanding: { pcs: 1, weightCt: "0.500" } });
    // MEMO_OUT_IN_USE: the Memo Out names the Sale that uses it
    expect(await memoOutUsedBy(prisma, m.memoOutId)).toBe(saved.body.docNo);

    const over = await maker.call("PUT", `/sale/${saved.body.id}`, { ...body([mLine(m.lineId, 5, { id: detail.lines[0].id })]), expectedVersion: detail.version });
    expect(over.status).toBe(422);
    expect(over.body.error.details.fieldErrors).toEqual(expect.arrayContaining([expect.objectContaining({ path: "lines.0.pcs", code: "exceeds_outstanding" })]));

    const up = await maker.call("PUT", `/sale/${saved.body.id}`, { ...body([mLine(m.lineId, 4, { id: detail.lines[0].id })]), expectedVersion: detail.version });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(await stockOf(m.stock.id)).toMatchObject({ onHand: 6, memoOut: 0, sold: 4 });
    expect(await masterLine(m.lineId)).toMatchObject({ sold: 4, allocSold: [4] });
    expect(await picker(m.docNo)).toEqual([]);

    await deleteSale(saved.body.id);
    expect(await masterLine(m.lineId)).toEqual({ sold: 0, soldW: "0.000", allocSold: [0] });
    expect(await stockOf(m.stock.id)).toEqual({ onHand: 6, memoOut: 4, sold: 0, memoOutW: "2.000", soldW: "0.000" });
    expect(await holdOf(m.memoOutId, m.stock.id)).toBe(4);
    const net = (await h.ownerDb.stock_movement.aggregate({ where: { stock_uuid: m.stock.id, document_type: "sale" }, _sum: { pcs_delta: true } }))._sum.pcs_delta;
    expect(net).toBe(0);
    expect(await memoOutUsedBy(prisma, m.memoOutId)).toBeNull();
  });

  it("IT-SL-B25 a MEMO_OUT line naming a deleted Memo Out's line or an unknown line is refused; nothing moves", async () => {
    await setting(false);
    const m = await ownMemoOut(6, 2);
    const unknown = await saveSale([mLine(randomUUID(), 1)]);
    expect(unknown.status).toBe(422);
    expect(unknown.body.error.details.fieldErrors).toEqual(expect.arrayContaining([expect.objectContaining({ path: "lines.0.reference" })]));
    await prisma.memoOut.update({ where: { id: m.memoOutId }, data: { deletedAt: new Date(), deletedBy: "it" } });
    const foreign = await saveSale([mLine(m.lineId, 1)]);
    expect(foreign.status).toBe(422);
    expect(foreign.body.error.details.fieldErrors).toEqual(expect.arrayContaining([expect.objectContaining({ path: "lines.0.reference", code: "unavailable" })]));
    expect(await stockOf(m.stock.id)).toMatchObject({ memoOut: 2, sold: 0 });
    expect(await masterLine(m.lineId)).toMatchObject({ sold: 0 });
    await prisma.memoOut.update({ where: { id: m.memoOutId }, data: { deletedAt: null, deletedBy: null } });
  });

  it("IT-SC-R3-01..05 / IT-SV-R4-01..03: the sold part moves off the Memo Out row onto the Sale row; Stock Value keeps Memo Out rows, balance in hand, memo at cost, P/L at the Sale", async () => {
    await setting(false);
    const m = await ownMemoOut(10, 4);
    const key = m.cardKey;
    // before the Sale: Memo Out is OUT 4, balance 6 in both views; Stock Value Amount = 6 x 2,040 + 4 x 200
    expect(await cardRows(key)).toEqual([["load-to-stock", 10, null, 10], ["memo-out", null, 4, 6]]);
    let value = await valueRows(key);
    expect(value.items.map((row) => [row.docType, row.outPcs, row.balancePcs, row.amount, row.profitLoss])).toEqual([
      ["load-to-stock", null, 10, "20400.00", "0.00"], ["memo-out", 4, 6, "13040.00", "0.00"],
    ]);
    let header = await valueHeader(key);
    expect(header).toMatchObject({ currentBalancePcs: 6, memoOutPcs: 4, memoOutWeightCt: "2.000", memoOutCost: "800.00", currentAmount: "13040.00" });

    const saved = await saveSale([mLine(m.lineId, 3)]);
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    // IT-SC-R3-01: Memo Out row OUT 1, Sale row OUT 3, balance unchanged by the Sale (on hand)
    expect(await cardRows(key)).toEqual([["load-to-stock", 10, null, 10], ["memo-out", null, 1, 9], ["sale", null, 3, 6]]);
    expect((await viewer.call("GET", `/stock-card/cards/${key}`)).body.currentBalancePcs).toBe(6);
    // IT-SV-R4-02 / 03: running amount; P/L only at the Sale (3 x 3,000; the load cost is 0)
    value = await valueRows(key);
    expect(value.items.map((row) => [row.docType, row.outPcs, row.balancePcs, row.amount, row.profitLoss])).toEqual([
      ["load-to-stock", null, 10, "20400.00", "0.00"], ["memo-out", 1, 9, "18560.00", "0.00"], ["sale", 3, 6, "12440.00", "9000.00"],
    ]);
    expect(value.totals).toMatchObject({ balancePcs: 6, amount: "12440.00", profitLoss: "9000.00" });
    expect(value.valuation).toMatchObject({ unit: "PCS", priceSource: "PRICE_LIST", price: "2040.0000" });
    // IT-SV-R4-01: CURRENT header / list / totals
    header = await valueHeader(key);
    expect(header).toMatchObject({ currentBalancePcs: 6, memoOutPcs: 1, memoOutWeightCt: "0.500", memoOutCost: "200.00", currentAmount: "12440.00" });
    const list = await valueList(m.stoneCode);
    expect(list.items).toEqual([expect.objectContaining({ cardKey: key, balancePcs: 6, memoOutPcs: 1, memoOutCost: "200.00", amount: "12440.00" })]);
    expect(list.totals).toMatchObject({ memoOutPcs: 1, memoOutWeightCt: "0.500", memoOutCost: "200.00", amount: "12440.00" });
    // RANGE (Due between the Memo Out and the Sale): the add-back carries the Memo Out's date (SQ-SL-11 default)
    const ranged = await valueList(m.stoneCode, "&to=2026-11-15");
    expect(ranged.items[0]).toMatchObject({ balancePcs: 9, memoOutPcs: 1, amount: "18560.00" });

    // IT-SC-R3-02: fully sold -> the Memo Out row is gone
    const detail = (await maker.call("GET", `/sale/${saved.body.id}`)).body;
    expect((await maker.call("PUT", `/sale/${saved.body.id}`, { ...body([mLine(m.lineId, 4, { id: detail.lines[0].id })]), expectedVersion: detail.version })).status).toBe(200);
    expect(await cardRows(key)).toEqual([["load-to-stock", 10, null, 10], ["sale", null, 4, 6]]);
    value = await valueRows(key);
    expect(value.items.map((row) => [row.docType, row.balancePcs, row.amount])).toEqual([["load-to-stock", 10, "20400.00"], ["sale", 6, "12240.00"]]);
    expect(await valueHeader(key)).toMatchObject({ memoOutPcs: 0, memoOutCost: "0.00", currentAmount: "12240.00" });

    // IT-SC-R3-03: Sale released -> Memo Out row back to OUT 4
    await deleteSale(saved.body.id);
    expect(await cardRows(key)).toEqual([["load-to-stock", 10, null, 10], ["memo-out", null, 4, 6]]);
    expect(await valueHeader(key)).toMatchObject({ currentBalancePcs: 6, memoOutPcs: 4, memoOutCost: "800.00", currentAmount: "13040.00" });

    // IT-SC-R3-05 invariants: card view balance = on hand; book (Stock Value) = on hand + reserved
    const s = await h.ownerDb.stock.findUniqueOrThrow({ where: { id: m.stock.id } });
    expect((await viewer.call("GET", `/stock-card/cards/${key}`)).body.currentBalancePcs).toBe(s.on_hand_pcs);
    expect((await valueHeader(key)).currentBalancePcs).toBe(s.on_hand_pcs + s.reserved_pcs);
  });
});
