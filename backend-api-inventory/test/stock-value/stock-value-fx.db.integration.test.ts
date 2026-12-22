import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readValueCards, readValueHeader, readValueTransactions } from "../../src/modules/stock/value";
import { ReportGuard, STOCK_VALUE_CODES, runReport } from "../../src/modules/reports/guard";
import { canRun, startHarness, type Harness } from "../support/harness";
import { cleanupLoads } from "../stock-card/support";
import { VALUE_GRANT, seedValued, type ValuedOptions } from "./support";

/**
 * Stock Value, SA rev 2 (INV-20261217-004, option 2b) on PostgreSQL against the REAL master internal API: IT-SV-R2-1...4 and 8.
 * The Price list (`stock.sale_price`) is in the stock's own currency and is converted with the master Selling Rate; the
 * rates here are real `currency` rows of the disposable master schema (removed in afterAll).
 */
const TAG = randomUUID().slice(0, 6).toUpperCase();
const LOADS: string[] = [];
let counter = 0;
let h: Harness;
let viewer: Awaited<ReturnType<Harness["user"]>>;
let createdProfile = false;
const createdCurrencies: string[] = [];
const code = (name: string) => `SVR${TAG}${name}${(counter += 1)}`;

async function seed(options: ValuedOptions & { currency?: string }) {
  const loaded = await seedValued(h, options);
  LOADS.push(loaded.loadId);
  if (options.currency) await h.ownerDb.stock.update({ where: { id: loaded.id }, data: { currency_code: options.currency } });
  return loaded;
}
const cardKeyOf = async (id: string) => (await h.ownerDb.stock.findUniqueOrThrow({ where: { id }, select: { card_key: true } })).card_key!;
async function one(stoneCode: string) {
  const response = await viewer.call("GET", `/stock-value/cards?q=${encodeURIComponent(stoneCode)}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.body.items).toHaveLength(1);
  return { row: response.body.items[0], body: response.body };
}

describe.runIf(canRun)("IT-SV-R2 stock value in company currency on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness({ stockCard: { guard: new ReportGuard() } });
    viewer = await h.user(VALUE_GRANT, { name: "Stock Value Fx Viewer" });
    const prisma = h.master.prisma;
    if (!(await prisma.currency.findUnique({ where: { code: "THB" } }))) { await prisma.currency.create({ data: { code: "THB", name: "THB", createdBy: TAG, updatedBy: TAG } }); createdCurrencies.push("THB"); }
    if (!(await prisma.companyProfile.findUnique({ where: { id: 1 } }))) {
      createdProfile = true;
      await prisma.companyProfile.create({ data: { id: 1, name: "IT Co.", contactName: "IT", phoneCountry: "TH", phoneE164: "+66800000000", email: "it@example.test", address: "1 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: "THB", updatedBy: TAG } });
    }
    const profile = await prisma.companyProfile.findUniqueOrThrow({ where: { id: 1 } });
    expect(profile.currencyCode).toBe("THB");
    if (!(await prisma.currency.findUnique({ where: { code: "AED" } }))) { await prisma.currency.create({ data: { code: "AED", name: "Dirham", sellingRate: "10.0000", buyingRate: "9.0000", createdBy: TAG, updatedBy: TAG } }); createdCurrencies.push("AED"); }
    else await prisma.currency.update({ where: { code: "AED" }, data: { sellingRate: "10.0000" } });
  });

  afterAll(async () => {
    if (!h) return;
    await cleanupLoads(h, LOADS);
    const prisma = h.master.prisma;
    await prisma.currency.deleteMany({ where: { code: { in: createdCurrencies.filter((value) => value !== "THB" || createdProfile === false) }, createdBy: TAG } });
    if (createdProfile) await prisma.companyProfile.deleteMany({ where: { id: 1, updatedBy: TAG } });
    await prisma.currency.deleteMany({ where: { code: "THB", createdBy: TAG } });
    await h.close();
  });

  it("IT-SV-R2-1 AED 8,000 per piece at rate 10: list price / amount / profit-loss 80,000 / 320,000 / -30,600 (the cost of the load, nothing sold); header and the last detail row equal the list", async () => {
    const stoneCode = code("A");
    const stock = await seed({ stoneCode, pcs: 4, weightCt: "2.000", salePrice: "8000", unitCost: "7650", priceUnit: "PER_PCS", currency: "AED" });
    const { row } = await one(stoneCode);
    expect(row).toMatchObject({ unit: "PCS", price: "80000.0000", priceSource: "PRICE_LIST", amount: "320000.00", profitLoss: "-30600.00" });
    const key = await cardKeyOf(stock.id);
    const head = await viewer.call("GET", `/stock-value/cards/${key}`);
    expect(head.body).toMatchObject({ price: "80000.0000", priceSource: "PRICE_LIST", currentAmount: "320000.00", currentProfitLoss: "-30600.00" });
    const detail = await viewer.call("GET", `/stock-value/cards/${key}/transactions`);
    expect(detail.body.valuation).toMatchObject({ price: "80000.0000", priceSource: "PRICE_LIST" });
    const last = detail.body.items.at(-1);
    expect(last).toMatchObject({ amount: row.amount, profitLoss: row.profitLoss, price: "80000.0000" });
    expect(detail.body.totals).toMatchObject({ amount: "320000.00", profitLoss: "-30600.00" });
  });

  it("IT-SV-R2-2 a mixed THB + AED card averages the converted prices; the totals sum converted amounts", async () => {
    const stoneCode = code("M");
    await seed({ stoneCode, lot: "L1", pcs: 2, weightCt: "1.000", salePrice: "1000", unitCost: "0", priceUnit: "PER_PCS" });
    await seed({ stoneCode, lot: "L1", pcs: 2, weightCt: "1.000", salePrice: "8000", unitCost: "0", priceUnit: "PER_PCS", currency: "AED" });
    const { row, body } = await one(stoneCode);
    expect(row).toMatchObject({ balancePcs: 4, price: "40500.0000", priceSource: "PRICE_LIST", amount: "162000.00" });
    expect(body.totals).toMatchObject({ amount: "162000.00", pricedCards: 1, unpricedCards: 0 });
  });

  it("IT-SV-R2-3 a company-currency stock is rate 1: the result is the revision 1 result", async () => {
    const stoneCode = code("T");
    await seed({ stoneCode, pcs: 2, weightCt: "1.240", salePrice: "12500", unitCost: "8000" });
    expect((await one(stoneCode)).row).toMatchObject({ price: "12500.0000", amount: "15500.00", profitLoss: "-9920.00" });
  });

  it("IT-SV-R2-4 a currency without a rate: no Price list for the whole card (Last sale, else NONE, counted unpriced), one warning per statement result", async () => {
    const stoneCode = code("X");
    await seed({ stoneCode, lot: "L1", pcs: 2, weightCt: "1.000", salePrice: "1000", unitCost: "0" });
    const odd = await seed({ stoneCode, lot: "L1", pcs: 2, weightCt: "1.000", salePrice: "500", unitCost: "0", currency: "ZZZ" });
    const { row, body } = await one(stoneCode);
    expect(row).toMatchObject({ price: null, priceSource: "NONE", amount: null, profitLoss: "0.00" });
    expect(body.totals.unpricedCards).toBe(1);

    const seen: string[][] = [];
    const missing = (codes: string[]) => seen.push(codes);
    const rates = { company: "THB", rates: new Map([["AED", "10.0000"]]) };
    const page = await runReport(h.db, new ReportGuard(), { codes: STOCK_VALUE_CODES }, (tx) => readValueCards(tx, { page: 1, pageSize: 25, sort: "stoneCode", dir: "asc", q: stoneCode }, rates, missing));
    expect(page.totals.unpricedCards).toBe(1);
    expect(seen).toEqual([["ZZZ"]]);
    const key = await cardKeyOf(odd.id);
    const headSeen: string[][] = [];
    await runReport(h.db, new ReportGuard(), { codes: STOCK_VALUE_CODES }, (tx) => readValueHeader(tx, key, rates, (codes) => headSeen.push(codes)));
    expect(headSeen).toEqual([["ZZZ"]]);
    const txnSeen: string[][] = [];
    await runReport(h.db, new ReportGuard(), { codes: STOCK_VALUE_CODES, isolation: "RepeatableRead" }, (tx) => readValueTransactions(tx, key, { page: 1, pageSize: 25, sort: "date", dir: "asc" }, rates, (codes) => txnSeen.push(codes)));
    expect(txnSeen).toEqual([["ZZZ"]]);
    // a card of the company currency raises nothing
    const fine = code("Y");
    await seed({ stoneCode: fine, pcs: 1, weightCt: "1.000", salePrice: "100" });
    const none: string[][] = [];
    await runReport(h.db, new ReportGuard(), { codes: STOCK_VALUE_CODES }, (tx) => readValueCards(tx, { page: 1, pageSize: 25, sort: "stoneCode", dir: "asc", q: fine }, rates, (codes) => none.push(codes)));
    expect(none).toEqual([]);
  });

  it("IT-SV-R2-8 statement counts stay 1 / 1 / 2 with a converted card; the Selling Rate is one master call per 60 s", async () => {
    const stoneCode = code("Q");
    const stock = await seed({ stoneCode, pcs: 4, weightCt: "2.000", salePrice: "8000", unitCost: "7650", priceUnit: "PER_PCS", currency: "AED" });
    const key = await cardKeyOf(stock.id);
    const first = await h.measured(() => viewer.call("GET", `/stock-value/cards?q=${stoneCode}`));
    const head = await h.measured(() => viewer.call("GET", `/stock-value/cards/${key}`));
    const rows = await h.measured(() => viewer.call("GET", `/stock-value/cards/${key}/transactions`));
    expect([first.queries, head.queries, rows.queries]).toEqual([1, 1, 2]);
    expect([...head.master, ...rows.master]).toEqual([]);
    expect(first.master.length).toBeLessThanOrEqual(1);
  });
});
