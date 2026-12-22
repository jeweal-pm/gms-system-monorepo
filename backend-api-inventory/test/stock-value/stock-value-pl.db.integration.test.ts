/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, startHarness, type Harness } from "../support/harness";
import { cleanupLoads, internalApi, type Internal } from "../stock-card/support";
import { ReportGuard } from "../../src/modules/reports/guard";
import { VALUE_GRANT, BOTH_GRANT, cleanupSales, seedSale, seedValued, type ValuedOptions } from "./support";

/**
 * Stock Value, SA rev 3 (cumulative Profit/Loss = cumulative actual Sale amounts - cumulative cost that came in) on PostgreSQL:
 * IT-SV-R3-1...10 (stock-value testing.md). The cost is `stock_movement.cost_delta_base`; the Sale amount is the Sale line amount x
 * its allocation share x the Sale's own stored rate.
 */
const TAG = randomUUID().slice(0, 6).toUpperCase();
const LOADS: string[] = [];
const SALES: string[] = [];
let counter = 0;
let h: Harness;
let viewer: Awaited<ReturnType<Harness["user"]>>;
let both: Awaited<ReturnType<Harness["user"]>>;
let internal: Internal;

const code = (name: string) => `SR3${TAG}${name}${(counter += 1)}`;
const party = () => ({ id: randomUUID(), name: "Khun Nida Jewelry" });

async function seed(options: ValuedOptions) {
  const loaded = await seedValued(h, options);
  LOADS.push(loaded.loadId);
  return loaded;
}
async function sale(options: Parameters<typeof seedSale>[1]) {
  const made = await seedSale(h, options);
  SALES.push(made.id);
  return made;
}
const cardKeyOf = async (id: string) => (await h.ownerDb.stock.findUniqueOrThrow({ where: { id }, select: { card_key: true } })).card_key!;
async function list(query: string) {
  const response = await viewer.call("GET", `/stock-value/cards${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: any[]; total: number; totals: any; mode: string };
}
async function detail(key: string, query = "") {
  const response = await viewer.call("GET", `/stock-value/cards/${key}/transactions${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: any[]; total: number; opening: any; totals: any };
}
async function header(key: string) {
  const response = await viewer.call("GET", `/stock-value/cards/${key}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as Record<string, any>;
}
const pl = (page: { items: any[] }) => page.items.map((row) => row.profitLoss);

/** The D-R3-5 card: Load 7 pcs x 7,650; Sale 53,550; Sale 1,000 AED at the Sale's rate 10; Memo Out; Transfer out 1 pc (cost 7,650). */
async function workedExample(name: string) {
  const stoneCode = code(name);
  const load = await seed({ stoneCode, pcs: 7, weightCt: "7.000", salePrice: "8000", unitCost: "7650", priceUnit: "PER_PCS", docDate: "2026-10-01" });
  await sale({ docDate: "2026-10-02", lines: [{ stoneCode, priceUnit: "PER_PCS", unitPrice: "53550", pcs: 1, weightCt: "1.000", amount: "53550.00", alloc: [{ stockUuid: load.id, pcs: 1, weightCt: "1.000" }] }] });
  await sale({ docDate: "2026-10-03", currency: "AED", exchangeRate: "10.000000", lines: [{ stoneCode, priceUnit: "PER_PCS", unitPrice: "1000", pcs: 1, weightCt: "1.000", amount: "1000.00", alloc: [{ stockUuid: load.id, pcs: 1, weightCt: "1.000" }] }] });
  expect((await internal.hold("memo-out", randomUUID(), [{ stockUuid: load.id, pcs: 1, weightCt: "1.000" }], { docDate: "2026-10-04", party: party() })).status).toBe(200);
  await h.ownerDb.stock_movement.create({
    data: {
      id: randomUUID(), stock_uuid: load.id, kind: "TRANSFER_OUT", document_type: "stock-transfer-location", document_id: randomUUID(), revision: 1, pcs_delta: -1, weight_delta: "-1.000",
      cost_delta_base: "-7650.00", created_by: "test", created_at: new Date("2026-10-05T12:00:00Z"),
    },
  });
  return { stoneCode, load, key: await cardKeyOf(load.id) };
}

describe.runIf(canRun)("IT-SV-R3 cumulative Profit/Loss on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness({ stockCard: { guard: new ReportGuard() } });
    viewer = await h.user(VALUE_GRANT, { name: "Stock Value PL Viewer" });
    both = await h.user(BOTH_GRANT, { name: "Both PL Viewer" });
    internal = internalApi(h);
  });

  afterAll(async () => {
    if (!h) return;
    await cleanupSales(h, SALES);
    await cleanupLoads(h, LOADS);
    await h.close();
  });

  it("IT-SV-R3-1 the worked example: detail rows -53,550 / 0 / 10,000 / 10,000 / 17,650; closing Total, header and list card equal the last row", async () => {
    const { stoneCode, key } = await workedExample("A");
    const page = await detail(key, "?pageSize=50");
    expect(page.items.map((row) => row.docType)).toEqual(["load-to-stock", "sale", "sale", "memo-out", "stock-transfer-location"]);
    expect(pl(page)).toEqual(["-53550.00", "0.00", "10000.00", "10000.00", "17650.00"]);
    expect(page.totals.profitLoss).toBe("17650.00");
    expect((await header(key)).currentProfitLoss).toBe("17650.00");
    const row = (await list(`?q=${stoneCode}`)).items[0];
    expect(row.profitLoss).toBe("17650.00");
    // the Amount (remaining stock x price) is separate and unchanged: 3 pcs left on the book x 8,000
    expect(row.price).toBe("8000.0000");
  });

  it("IT-SV-R3-2 Start / Due: opening = the figure before Start; row figures never change with Start, q, sort or page; the list ignores Start and honours Due", async () => {
    const { stoneCode, key } = await workedExample("B");
    const from = await detail(key, "?from=2026-10-03&pageSize=50");
    expect(from.opening.profitLoss).toBe("0.00"); // -53,550 + 53,550 before 3 Oct
    expect(pl(from)).toEqual(["10000.00", "10000.00", "17650.00"]);
    expect(from.totals.profitLoss).toBe("17650.00");
    expect((await detail(key, "?from=2026-10-05")).opening.profitLoss).toBe("10000.00");
    expect((await detail(key)).opening.profitLoss).toBe("0.00");
    const due = await detail(key, "?to=2026-10-03&pageSize=50");
    expect(pl(due)).toEqual(["-53550.00", "0.00", "10000.00"]);
    expect(due.totals.profitLoss).toBe("10000.00");
    expect(pl(await detail(key, "?q=Nida&pageSize=50"))).toEqual(["10000.00"]); // the memo row keeps its true figure
    expect(pl(await detail(key, "?pageSize=10&page=2"))).toEqual([]); // a page past the end; the rows above keep their figures on page 1
    expect(pl(await detail(key, "?sort=date&dir=desc&pageSize=50"))).toEqual(["17650.00", "10000.00", "10000.00", "0.00", "-53550.00"]);
    expect((await list(`?q=${stoneCode}&from=2026-10-04`)).items[0].profitLoss).toBe("17650.00"); // Start does not change it
    const ranged = await list(`?q=${stoneCode}&to=2026-10-03`);
    expect(ranged).toMatchObject({ mode: "RANGE" });
    expect(ranged.items[0].profitLoss).toBe("10000.00");
    expect(ranged.items[0].profitLoss).toBe(due.totals.profitLoss); // list card = detail Total at the same Due
  });

  it("IT-SV-R3-3 a Sale line split over two cards: the amount follows the weight (PER_CT) or pieces (PER_PCS) share and sums to the line amount", async () => {
    const stoneCode = code("C");
    const a = await seed({ stoneCode, location: "Safe A", pcs: 2, weightCt: "2.000", docDate: "2026-10-01" });
    const b = await seed({ stoneCode, location: "Vault B", pcs: 3, weightCt: "1.000", docDate: "2026-10-01" });
    await sale({ docDate: "2026-10-02", lines: [{ stoneCode, priceUnit: "PER_CT", unitPrice: "1000", pcs: 2, weightCt: "3.000", amount: "3000.00", alloc: [{ stockUuid: a.id, pcs: 1, weightCt: "2.000" }, { stockUuid: b.id, pcs: 1, weightCt: "1.000" }] }] });
    await sale({ docDate: "2026-10-03", lines: [{ stoneCode, priceUnit: "PER_PCS", unitPrice: "20", pcs: 5, weightCt: "2.000", amount: "100.00", alloc: [{ stockUuid: a.id, pcs: 2, weightCt: "1.000" }, { stockUuid: b.id, pcs: 3, weightCt: "1.000" }] }] });
    expect(pl(await detail(await cardKeyOf(a.id)))).toEqual(["0.00", "2000.00", "2040.00"]);
    expect(pl(await detail(await cardKeyOf(b.id)))).toEqual(["0.00", "1000.00", "1060.00"]);
    const page = await list(`?q=${stoneCode}`);
    expect(page.items.map((row) => row.profitLoss).sort()).toEqual(["1060.00", "2040.00"]);
    expect(page.totals.profitLoss).toBe("3100.00"); // 3,000 + 100: the line amounts
  });

  it("IT-SV-R3-11 one row per Stock ID (2026-12-18): a Sale taking two stocks of one card shows one row per stock; the rounded Sale amount is split by share and the cumulative figure equals the list", async () => {
    const stoneCode = code("PS");
    const a = await seed({ stoneCode, pcs: 2, weightCt: "2.000", unitCost: "100", priceUnit: "PER_PCS", docDate: "2026-10-01" });
    const b = await seed({ stoneCode, pcs: 2, weightCt: "2.000", unitCost: "100", priceUnit: "PER_PCS", docDate: "2026-10-02" });
    const key = await cardKeyOf(a.id);
    expect(await cardKeyOf(b.id)).toBe(key);
    await sale({ docDate: "2026-10-03", lines: [{ stoneCode, priceUnit: "PER_PCS", unitPrice: "500.005", pcs: 2, weightCt: "2.000", amount: "1000.01", alloc: [{ stockUuid: a.id, pcs: 1, weightCt: "1.000" }, { stockUuid: b.id, pcs: 1, weightCt: "1.000" }] }] });
    const page = await detail(key);
    expect(page.items.map((row) => [row.docType, row.stockId, row.stockIdExtra, row.outPcs])).toEqual([
      ["load-to-stock", a.stockId, 0, null], ["load-to-stock", b.stockId, 0, null], ["sale", a.stockId, 0, 1], ["sale", b.stockId, 0, 1],
    ]);
    expect(pl(page)[3]).toBe("600.01"); // 1,000.01 - 2 x 200: the per-Sale rounding is kept when split over stocks
    expect(page.totals.profitLoss).toBe("600.01");
    expect((await list(`?q=${stoneCode}`)).items[0].profitLoss).toBe("600.01");
  });

  it("IT-SV-R3-4 a foreign-currency Sale uses the rate stored on the Sale; one rounding of the Sale amount; no master rate is involved", async () => {
    const stoneCode = code("D");
    const load = await seed({ stoneCode, pcs: 3, weightCt: "3.000", docDate: "2026-10-01" });
    await sale({ docDate: "2026-10-02", currency: "AED", exchangeRate: "33.333300", lines: [{ stoneCode, unitPrice: "100", pcs: 1, weightCt: "1.000", amount: "100.00", alloc: [{ stockUuid: load.id, pcs: 1, weightCt: "1.000" }] }] });
    expect((await list(`?q=${stoneCode}`)).items[0].profitLoss).toBe("3333.33");
  });

  it("IT-SV-R3-5 a Sale that was reversed (no residual) or is not approved / deleted / provisional adds nothing", async () => {
    const stoneCode = code("E");
    const load = await seed({ stoneCode, pcs: 4, weightCt: "4.000", unitCost: "100", priceUnit: "PER_PCS", docDate: "2026-10-01" });
    const line = (amount: string) => ({ stoneCode, priceUnit: "PER_PCS" as const, unitPrice: amount, pcs: 1, weightCt: "1.000", amount, alloc: [{ stockUuid: load.id, pcs: 1, weightCt: "1.000" }] });
    const reversed = await sale({ docDate: "2026-10-02", deleted: true, lines: [line("900.00")] });
    await h.ownerDb.stock_movement.create({
      data: {
        id: randomUUID(), stock_uuid: load.id, kind: "SALE_OUT_REVERSAL", document_type: "sale", document_id: reversed.id, revision: 2, pcs_delta: 1, weight_delta: "1.000", cost_delta_base: "0.00",
        created_by: "test", created_at: new Date("2026-10-02T13:00:00Z"),
      },
    });
    await sale({ docDate: "2026-10-03", provisional: true, lines: [line("800.00")] });
    await sale({ docDate: "2026-10-04", deleted: true, lines: [line("700.00")] }); // deleted with its ledger rows still there
    const page = await detail(await cardKeyOf(load.id), "?pageSize=50");
    expect(page.items.map((row) => row.docType)).toEqual(["load-to-stock", "sale", "sale"]); // the reversed one nets to zero and is dropped
    expect(pl(page)).toEqual(["-400.00", "-400.00", "-400.00"]); // load cost 4 x 100; no amount counted
    expect((await list(`?q=${stoneCode}`)).items[0].profitLoss).toBe("-400.00");
  });

  it("IT-SV-R3-6 a Transfer moves the cost with the goods: source plus the cost back, destination minus; the two cards together are unchanged", async () => {
    const stoneCode = code("F");
    const source = await seed({ stoneCode, location: "Safe A", pcs: 1, weightCt: "1.000", unitCost: "7650", priceUnit: "PER_PCS", docDate: "2026-10-01" });
    const target = await seed({ stoneCode, location: "Vault B", pcs: 1, weightCt: "1.000", unitCost: "0", priceUnit: "PER_PCS", docDate: "2026-10-02" });
    const transferId = randomUUID();
    await h.ownerDb.stock_movement.create({
      data: {
        id: randomUUID(), stock_uuid: source.id, kind: "TRANSFER_OUT", document_type: "stock-transfer-location", document_id: transferId, revision: 1, pcs_delta: -1, weight_delta: "-1.000",
        cost_delta_base: "-7650.00", created_by: "test", created_at: new Date("2026-10-02T12:00:00Z"),
      },
    });
    await h.ownerDb.stock_movement.updateMany({ where: { stock_uuid: target.id, kind: "LOAD_IN" }, data: { kind: "TRANSFER_IN", document_type: "stock-transfer-location", document_id: transferId, cost_delta_base: "7650.00" } });
    const rows = (await list(`?q=${stoneCode}`)).items;
    const byLocation = (location: string) => rows.find((row) => row.location === location).profitLoss;
    expect(byLocation("Safe A")).toBe("0.00"); // -7,650 load + 7,650 out
    expect(byLocation("Vault B")).toBe("-7650.00");
    expect(Number(byLocation("Safe A")) + Number(byLocation("Vault B"))).toBe(-7650); // = the single load cost
  });

  it("IT-SV-R5-01 / R5-02 a Stock Adjustment (minus, plus, reversal) leaves Profit/Loss unchanged in the detail, list, header and with Due", async () => {
    const stoneCode = code("ADJ");
    const load = await seed({ stoneCode, pcs: 10, weightCt: "10.000", unitCost: "1000", priceUnit: "PER_PCS", docDate: "2026-10-01" });
    const adjustment = (kind: string, documentId: string, pcs: number, cost: string, day: string) =>
      h.ownerDb.stock_movement.create({
        data: {
          id: randomUUID(), stock_uuid: load.id, kind, document_type: "stock-adjustment", document_id: documentId, revision: 1, pcs_delta: pcs, weight_delta: `${pcs}.000`,
          cost_delta_base: cost, created_by: "test", created_at: new Date(`${day}T12:00:00Z`),
        },
      });
    const lost = randomUUID();
    const found = randomUUID();
    await adjustment("ADJUST", lost, -1, "-1000.00", "2026-10-02"); // one stone lost
    await adjustment("ADJUST", found, 2, "2000.00", "2026-10-03"); // two found
    await adjustment("ADJUST_REVERSAL", found, -2, "-2000.00", "2026-10-04"); // the found count is reversed: nets to zero, row dropped
    await sale({ docDate: "2026-10-05", lines: [{ stoneCode, priceUnit: "PER_PCS", unitPrice: "3000", pcs: 9, weightCt: "9.000", amount: "27000.00", alloc: [{ stockUuid: load.id, pcs: 9, weightCt: "9.000" }] }] });
    const key = await cardKeyOf(load.id);
    const page = await detail(key, "?pageSize=50");
    expect(page.items.map((row) => row.docType)).toEqual(["load-to-stock", "stock-adjustment", "sale"]);
    expect(pl(page)).toEqual(["-10000.00", "-10000.00", "17000.00"]);
    expect(page.totals.profitLoss).toBe("17000.00");
    expect((await header(key)).currentProfitLoss).toBe("17000.00");
    expect((await list(`?q=${stoneCode}`)).items[0].profitLoss).toBe("17000.00");
    // RANGE: Due after the loss, before the Sale
    expect((await list(`?q=${stoneCode}&to=2026-10-02`)).items[0].profitLoss).toBe("-10000.00");
    expect((await detail(key, "?to=2026-10-04&pageSize=50")).totals.profitLoss).toBe("-10000.00");
  });

  it("IT-SV-R3-7 a card with no cost and no Sale reads 0.00 (never null) and a holding card with every cost 0 is counted in noCostCards", async () => {
    const stoneCode = code("G");
    await seed({ stoneCode, pcs: 2, weightCt: "1.000", salePrice: "500" });
    const withCost = code("G");
    await seed({ stoneCode: withCost, pcs: 1, weightCt: "1.000", unitCost: "10", priceUnit: "PER_PCS" });
    const page = await list(`?q=SR3${TAG}G`);
    expect(page.items.find((row) => row.stoneCode === stoneCode).profitLoss).toBe("0.00");
    expect(page.items.find((row) => row.stoneCode === withCost).profitLoss).toBe("-10.00");
    expect(page.totals).toMatchObject({ noCostCards: 1, profitLoss: "-10.00" });
  });

  it("IT-SV-R3-8 / R3-9 the list and the detail sort by the cumulative figure; the list totals are the sum over the whole filtered set, not the page", async () => {
    const tag = `SR3${TAG}H`;
    const costs = ["70", "10", "30", "120", "20", "50", "90", "40", "110", "60", "100", "80"]; // 12 cards: two pages of 10
    for (const [index, cost] of costs.entries()) await seed({ stoneCode: `${tag}${index}`, pcs: 1, weightCt: "1.000", unitCost: cost, priceUnit: "PER_PCS" });
    const ordered = Array.from({ length: 12 }, (_, index) => `-${(12 - index) * 10}.00`); // -120.00 ... -10.00
    const asc = [...(await list(`?q=${tag}&sort=profitLoss&dir=asc&pageSize=10`)).items, ...(await list(`?q=${tag}&sort=profitLoss&dir=asc&pageSize=10&page=2`)).items];
    expect(pl({ items: asc })).toEqual(ordered);
    const desc = [...(await list(`?q=${tag}&sort=profitLoss&dir=desc&pageSize=10`)).items, ...(await list(`?q=${tag}&sort=profitLoss&dir=desc&pageSize=10&page=2`)).items];
    expect(pl({ items: desc })).toEqual([...ordered].reverse());
    for (const page of [1, 2]) expect((await list(`?q=${tag}&sort=profitLoss&dir=asc&pageSize=10&page=${page}`)).totals.profitLoss).toBe("-780.00");
    const { key } = await workedExample("I");
    expect(pl(await detail(key, "?sort=profitLoss&dir=asc&pageSize=50"))).toEqual(["-53550.00", "0.00", "10000.00", "10000.00", "17650.00"]);
    expect(pl(await detail(key, "?sort=profitLoss&dir=desc&pageSize=50"))).toEqual(["17650.00", "10000.00", "10000.00", "0.00", "-53550.00"]);
    // equal figures keep the chronological order in both directions
    expect((await detail(key, "?sort=profitLoss&dir=desc&pageSize=50")).items.map((row) => row.docType).slice(1, 3)).toEqual(["sale", "memo-out"]);
    expect((await detail(key, "?sort=profitLoss&dir=asc&pageSize=50")).items.map((row) => row.docType).slice(2, 4)).toEqual(["sale", "memo-out"]);
  });

  it("IT-SV-R3-10 statement counts stay 1 / 1 / 2; Stock Card output is untouched by the Profit/Loss columns", async () => {
    const { stoneCode, key } = await workedExample("J");
    const first = await h.measured(() => viewer.call("GET", `/stock-value/cards?q=${stoneCode}`));
    const head = await h.measured(() => viewer.call("GET", `/stock-value/cards/${key}`));
    const rows = await h.measured(() => viewer.call("GET", `/stock-value/cards/${key}/transactions`));
    expect([first.queries, head.queries, rows.queries]).toEqual([1, 1, 2]);
    const card = await both.call("GET", `/stock-card/cards/${key}/transactions?pageSize=50`);
    expect(card.status).toBe(200);
    for (const item of card.body.items) expect(Object.keys(item)).not.toContain("profitLoss");
    expect(Object.keys(card.body.totals)).not.toContain("profitLoss");
  });
});
