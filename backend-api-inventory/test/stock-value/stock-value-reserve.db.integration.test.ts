/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, internalApi, type Internal } from "../stock-card/support";
import { ReportGuard } from "../../src/modules/reports/guard";
import { holdRequestHash } from "../../src/modules/stock/holds";
import { settleReserveOwn, writeSaleCardHeader } from "../../src/modules/sale/own-stock";
import { BOTH_GRANT, VALUE_GRANT, cleanupSales, seedSale, seedValued, type ValuedOptions } from "./support";

/**
 * Stock Value, SA rev 6 (Reserve shown as OUT, reserved goods valued at the Reserve price) on PostgreSQL: IT-SV-R6-01…04 (stock-value
 * testing.md). The Reserve goes through the REAL internal hold API (with `unitPriceBase`); the Sale From Reserve through the real
 * `settleReserveOwn` (reserved -> sold, hold shrinks, SALE_OUT, allocation), as the master saga drives it.
 */
const TAG = randomUUID().slice(0, 6).toUpperCase();
const LOADS: string[] = [];
const SALES: string[] = [];
let counter = 0;
let h: Harness;
let viewer: Awaited<ReturnType<Harness["user"]>>;
let both: Awaited<ReturnType<Harness["user"]>>;
let internal: Internal;

const code = (name: string) => `SR6${TAG}${name}${(counter += 1)}`;
const party = () => ({ id: randomUUID(), name: "Khun Nida Jewelry" });
type PricedHold = { stockUuid: string; pcs: number; weightCt: string; unitPriceBase?: string | null };

async function seed(options: ValuedOptions) {
  const loaded = await seedValued(h, options);
  LOADS.push(loaded.loadId);
  return loaded;
}
const revisions = new Map<string, number>();
/** PUT of a hold set; `revision` = "next" (default) or "same" (a replay of the applied revision: the price-only path). */
async function putHold(type: "reserve" | "memo-out", id: string, holds: PricedHold[], extra: Record<string, unknown> = {}, revision: "next" | "same" = "next") {
  const current = revisions.get(id) ?? 0;
  const next = revision === "next" ? current + 1 : current;
  const response = await internal.call("PUT", `/stock-holds/${type}/${id}`, { revision: next, documentNo: `RS-${id.slice(0, 4)}`, holds, ...extra });
  if (response.status === 200) revisions.set(id, next);
  return response;
}
/** A Sale From Reserve of `pcs` / `weightCt` on one stock, applied by inventory's own settle step, dated `docDate`. */
async function saleFromReserve(input: { reserveId: string; stockUuid: string; stockId: string; pcs: number; weightCt: string; amount: string; docDate: string; priceUnit?: "PER_CT" | "PER_PCS" }) {
  // a filler Memo Stock line (no allocation: no movement, no amount on the card) keeps the seeded header valid
  const made = await seedSale(h, { docDate: input.docDate, lines: [{ unitPrice: "1", amount: "1" }] });
  SALES.push(made.id);
  const lineId = randomUUID();
  await h.ownerDb.sale_line.create({
    data: {
      id: lineId, sale_id: made.id, position: 2, source: "RESERVE", reserve_line_id: randomUUID(), reserve_id: input.reserveId, reserve_doc_no: "RS-1", memo_stock_id: null, stock_id: "",
      price_unit: input.priceUnit ?? "PER_CT", pcs: input.pcs, weight_ct: input.weightCt, cap_pcs: input.pcs, cap_weight_ct: input.weightCt, unit_price: "3000", amount: input.amount,
    },
  });
  await h.ownerDb.$transaction(async (tx) => {
    await writeSaleCardHeader(tx as any, { saleId: made.id, revision: 1, docNo: made.docNo, docDate: input.docDate, customerId: randomUUID(), customerName: "Customer" });
    await settleReserveOwn(tx as any, { saleId: made.id, revision: 1, actorId: "test" }, [{ lineId, seq: 1, stockUuid: input.stockUuid, stockId: input.stockId, pcs: input.pcs, weightCt: input.weightCt }]);
  });
  return made;
}
const cardKeyOf = async (id: string) => (await h.ownerDb.stock.findUniqueOrThrow({ where: { id }, select: { card_key: true } })).card_key!;
async function get(user: typeof viewer, path: string) {
  const response = await user.call("GET", path);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as any;
}
const list = (query: string) => get(viewer, `/stock-value/cards${query}`);
const detail = (key: string, query = "") => get(viewer, `/stock-value/cards/${key}/transactions${query}`);
const header = (key: string) => get(viewer, `/stock-value/cards/${key}`);
const rowsOf = (page: { items: any[] }) => page.items.map((row) => [row.docType, row.inPcs ?? -row.outPcs, row.balancePcs, row.amount, row.profitLoss]);
const priceOf = async (reserveId: string, stockUuid: string) =>
  (await h.ownerDb.stock_hold.findFirst({ where: { document_type: "reserve", document_id: reserveId, stock_uuid: stockUuid }, select: { unit_price_base: true } }))?.unit_price_base?.toFixed(4) ?? null;

/** D-R6-6: LS-1 IN 10 ct (Price list 2,000/ct, cost 1,000/ct); RS-1 reserves 5 ct at 3,000/ct; SL2 sells 3 ct of it for 9,000. */
async function workedExample(name: string, unitPriceBase: string | null = "3000.0000") {
  const stoneCode = code(name);
  const load = await seed({ stoneCode, pcs: 10, weightCt: "10.000", salePrice: "2000", unitCost: "1000", priceUnit: "PER_CT", docDate: "2026-10-01" });
  const reserveId = randomUUID();
  const hold: PricedHold = { stockUuid: load.id, pcs: 5, weightCt: "5.000", ...(unitPriceBase === null ? {} : { unitPriceBase }) };
  expect((await putHold("reserve", reserveId, [hold], { docDate: "2026-10-02", party: party() })).status).toBe(200);
  return { stoneCode, load, reserveId, key: await cardKeyOf(load.id) };
}

describe.runIf(canRun)("IT-SV-R6 Reserve shown as OUT, valued at the Reserve price", () => {
  beforeAll(async () => {
    h = await startHarness({ stockCard: { guard: new ReportGuard() } });
    viewer = await h.user(VALUE_GRANT, { name: "Stock Value Reserve Viewer" });
    both = await h.user(BOTH_GRANT, { name: "Both Reserve Viewer" });
    internal = internalApi(h);
  });

  afterAll(async () => {
    if (!h) return;
    await cleanupSales(h, SALES);
    await cleanupLoads(h, LOADS);
    await h.close();
  });

  it("IT-SV-R6-01 CURRENT list / header / totals after a Reserve and a partial Sale From Reserve: Balance = on hand = Stock Card, reserved at the Reserve price", async () => {
    const { stoneCode, load, reserveId, key } = await workedExample("A");
    const reserved = (await list(`?q=${stoneCode}`)).items[0];
    expect(reserved).toMatchObject({ balancePcs: 5, balanceWeightCt: "5.000", reservedPcs: 5, reservedWeightCt: "5.000", reservedValue: "15000.00", amount: "25000.00", profitLoss: "-10000.00" });

    await saleFromReserve({ reserveId, stockUuid: load.id, stockId: load.stockId, pcs: 3, weightCt: "3.000", amount: "9000.00", docDate: "2026-10-03" });
    const page = await list(`?q=${stoneCode}`);
    expect(page.items[0]).toMatchObject({ balancePcs: 5, balanceWeightCt: "5.000", reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00", amount: "16000.00", price: "2000.0000", profitLoss: "-1000.00" });
    expect(page.totals).toMatchObject({ balancePcs: 5, amount: "16000.00", reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00", profitLoss: "-1000.00" });
    const head = await header(key);
    expect(head).toMatchObject({ currentBalancePcs: 5, currentBalanceWeightCt: "5.000", currentAmount: "16000.00", reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00", currentProfitLoss: "-1000.00" });
    // Stock Card shows the same Balance (on hand)
    const card = await get(both, `/stock-card/cards/${key}`);
    expect([card.currentBalancePcs, card.currentBalanceWeightCt]).toEqual([5, "5.000"]);
    expect(Object.keys(card)).not.toContain("reservedValue");
  });

  it("IT-SV-R6-02 detail across Reserve -> partial Sale From Reserve -> release: RS-1 OUT 2, SL2 OUT 3; rows equal Stock Card; release drops the Reserve row", async () => {
    const { stoneCode, load, reserveId, key } = await workedExample("B");
    await saleFromReserve({ reserveId, stockUuid: load.id, stockId: load.stockId, pcs: 3, weightCt: "3.000", amount: "9000.00", docDate: "2026-10-03" });
    const page = await detail(key, "?pageSize=50");
    expect(rowsOf(page)).toEqual([
      ["load-to-stock", 10, 10, "20000.00", "-10000.00"],
      ["reserve", -2, 8, "22000.00", "-10000.00"],
      ["sale", -3, 5, "16000.00", "-1000.00"],
    ]);
    expect(page.totals).toMatchObject({ balancePcs: 5, amount: "16000.00", profitLoss: "-1000.00", outPcs: 5 });
    const card = await get(both, `/stock-card/cards/${key}/transactions?pageSize=50`);
    expect(card.items.map((row: any) => [row.docType, row.balancePcs, row.balanceWeightCt])).toEqual(page.items.map((row: any) => [row.docType, row.balancePcs, row.balanceWeightCt]));
    expect((await detail(key, "?from=2026-10-03")).opening).toMatchObject({ pcs: 8, amount: "22000.00", profitLoss: "-10000.00" });

    // release what is left (the Reserve is cancelled): its row nets to zero and is dropped; the 2 ct come back at the card price
    expect((await putHold("reserve", reserveId, [])).status).toBe(200);
    const released = await detail(key, "?pageSize=50");
    expect(rowsOf(released)).toEqual([
      ["load-to-stock", 10, 10, "20000.00", "-10000.00"],
      ["sale", -3, 7, "14000.00", "-1000.00"],
    ]);
    expect((await list(`?q=${stoneCode}`)).items[0]).toMatchObject({ balancePcs: 7, reservedPcs: 0, reservedValue: "0.00", amount: "14000.00" });
  });

  it("IT-SV-R6-03 RANGE: a Due between the Reserve and the Sale shows only the unsold part reserved; list = detail closing; Due before the Reserve has none", async () => {
    const { stoneCode, load, reserveId, key } = await workedExample("C");
    await saleFromReserve({ reserveId, stockUuid: load.id, stockId: load.stockId, pcs: 3, weightCt: "3.000", amount: "9000.00", docDate: "2026-10-03" });
    const between = await list(`?q=${stoneCode}&to=2026-10-02`);
    expect(between.mode).toBe("RANGE");
    expect(between.items[0]).toMatchObject({ balancePcs: 8, reservedPcs: 2, reservedWeightCt: "2.000", reservedValue: "6000.00", amount: "22000.00", profitLoss: "-10000.00" });
    expect(between.totals).toMatchObject({ amount: "22000.00", reservedValue: "6000.00" });
    expect((await detail(key, "?to=2026-10-02&pageSize=50")).totals).toMatchObject({ balancePcs: 8, amount: "22000.00" });
    expect((await list(`?q=${stoneCode}&to=2026-10-01`)).items[0]).toMatchObject({ balancePcs: 10, reservedPcs: 0, reservedValue: "0.00", amount: "20000.00" });
    expect((await list(`?q=${stoneCode}&to=2026-10-03`)).items[0]).toMatchObject({ balancePcs: 5, reservedPcs: 2, amount: "16000.00" });
    // a card whose Balance is 0 but still has stones reserved stays listed (CURRENT and RANGE)
    const all = code("Z");
    const zero = await seed({ stoneCode: all, pcs: 2, weightCt: "2.000", salePrice: "2000", priceUnit: "PER_CT", docDate: "2026-10-01" });
    expect((await putHold("reserve", randomUUID(), [{ stockUuid: zero.id, pcs: 2, weightCt: "2.000", unitPriceBase: "2500" }], { docDate: "2026-10-02", party: party() })).status).toBe(200);
    expect((await list(`?q=${all}`)).items[0]).toMatchObject({ balancePcs: 0, reservedPcs: 2, reservedValue: "5000.00", amount: "5000.00" });
    expect((await list(`?q=${all}&to=2026-10-05`)).items[0]).toMatchObject({ balancePcs: 0, reservedPcs: 2, amount: "5000.00" });
  });

  it("D-R6-2 fallback and NONE cards: a hold without a Reserve price is valued at the card price (today's total); a NONE card uses the Reserve price only", async () => {
    const { stoneCode } = await workedExample("D", null);
    expect((await list(`?q=${stoneCode}`)).items[0]).toMatchObject({ balancePcs: 5, reservedPcs: 5, reservedValue: "10000.00", amount: "20000.00" });
    const none = code("N");
    const stock = await seed({ stoneCode: none, pcs: 4, weightCt: "4.000", salePrice: "0", priceUnit: "PER_CT", docDate: "2026-10-01" });
    const reserveId = randomUUID();
    expect((await putHold("reserve", reserveId, [{ stockUuid: stock.id, pcs: 4, weightCt: "4.000", unitPriceBase: "1500.5" }], { docDate: "2026-10-02", party: party() })).status).toBe(200);
    expect((await list(`?q=${none}`)).items[0]).toMatchObject({ priceSource: "NONE", balancePcs: 0, reservedValue: "6002.00", amount: "6002.00" });
    // one piece back in hand: a NONE card cannot value it, so the Amount is unknown
    expect((await putHold("reserve", reserveId, [{ stockUuid: stock.id, pcs: 3, weightCt: "3.000", unitPriceBase: "1500.5" }])).status).toBe(200);
    expect((await list(`?q=${none}`)).items[0]).toMatchObject({ balancePcs: 1, reservedValue: "4501.50", amount: null });
  });

  it("IT-SV-R6-04 hold API: the Reserve price is stored, updated by a price-only replay (no quantity change, hash unchanged), cleared when absent; other types never store it", async () => {
    const stoneCode = code("H");
    const load = await seed({ stoneCode, pcs: 4, weightCt: "4.000", salePrice: "2000", priceUnit: "PER_CT", docDate: "2026-10-01" });
    const reserveId = randomUUID();
    const hold = { stockUuid: load.id, pcs: 2, weightCt: "2.000" };
    expect((await putHold("reserve", reserveId, [{ ...hold, unitPriceBase: "3000" }])).status).toBe(200);
    expect(await priceOf(reserveId, load.id)).toBe("3000.0000");
    const doc = () => h.ownerDb.stock_hold_document.findUniqueOrThrow({ where: { document_type_document_id: { document_type: "reserve", document_id: reserveId } }, select: { request_hash: true, applied_revision: true } });
    const before = await doc();
    expect(before.request_hash).toBe(holdRequestHash(`RS-${reserveId.slice(0, 4)}`, [hold]));
    const movements = () => h.ownerDb.stock_movement.count({ where: { document_id: reserveId } });
    const moved = await movements();

    // price-only change: the same revision and quantities with a new price -> replay, price updated, nothing else
    const replay = await putHold("reserve", reserveId, [{ ...hold, unitPriceBase: "3500.1234" }], {}, "same");
    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(await priceOf(reserveId, load.id)).toBe("3500.1234");
    expect(await doc()).toEqual(before);
    expect(await movements()).toBe(moved);
    expect((await list(`?q=${stoneCode}`)).items[0].reservedValue).toBe("7000.25");

    // absent -> cleared (card price fallback); a new revision stores the price again
    expect((await putHold("reserve", reserveId, [hold], {}, "same")).status).toBe(200);
    expect(await priceOf(reserveId, load.id)).toBeNull();
    expect((await putHold("reserve", reserveId, [{ ...hold, unitPriceBase: "2800" }])).status).toBe(200);
    expect(await priceOf(reserveId, load.id)).toBe("2800.0000");
    expect((await doc()).request_hash).toBe(before.request_hash);

    // validation (422 VALIDATION_ERROR): 4 dp, >= 0, a decimal string
    for (const bad of ["-1", "1.23456", "abc", 5]) expect((await putHold("reserve", reserveId, [{ ...hold, unitPriceBase: bad as any }], {}, "same")).status).toBe(422);
    // a Memo Out never stores a price
    const memoId = randomUUID();
    expect((await putHold("memo-out", memoId, [{ stockUuid: load.id, pcs: 1, weightCt: "1.000", unitPriceBase: "999" }])).status).toBe(200);
    expect((await h.ownerDb.stock_hold.findFirstOrThrow({ where: { document_id: memoId }, select: { unit_price_base: true } })).unit_price_base).toBeNull();
  });

  it("statement counts stay list 1, RANGE list 1, header 1, transactions 2 with Reserve cards (no per-row query)", async () => {
    const { stoneCode, load, reserveId, key } = await workedExample("Q");
    await saleFromReserve({ reserveId, stockUuid: load.id, stockId: load.stockId, pcs: 1, weightCt: "1.000", amount: "3000.00", docDate: "2026-10-03" });
    for (let index = 0; index < 5; index += 1) await workedExample("Q");
    const counts = [];
    for (const path of [`/stock-value/cards?q=SR6${TAG}Q`, `/stock-value/cards?q=SR6${TAG}Q&to=2026-10-05`, `/stock-value/cards/${key}`, `/stock-value/cards/${key}/transactions`]) {
      counts.push((await h.measured(() => viewer.call("GET", path))).queries);
    }
    expect(counts).toEqual([1, 1, 1, 2]);
    expect((await list(`?q=SR6${TAG}Q`)).total).toBe(6);
    expect(stoneCode).toContain("Q");
  });
});
