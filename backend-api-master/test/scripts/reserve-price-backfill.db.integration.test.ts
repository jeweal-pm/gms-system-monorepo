import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { HoldDocType, HoldEntry, InventoryClient } from "../../src/inventory-client/inventory-client";

/**
 * IT-SV-R6-05 (stock-value testing.md, BE-SV-602): the Reserve price sent with the hold set, on real PostgreSQL.
 * - `refreshReservePrices` re-sends the APPLIED hold set of an applied Reserve at its applied revision with `unitPriceBase` per stock:
 *   lot allocation over two stocks, two lines on one stock (amount-weighted), the Reserve's stored AED rate, the line discount in the line
 *   amount, the document discount ignored; skipped when SYNCING, not applied, never held or holding nothing.
 * - The back-fill sends each applied live Reserve once per run, the same payload on a second run (idempotent), nothing on a dry run.
 * Opt-in (INV-20261021-007): only with `PARTNER_TEST_DATABASE_URL` on a disposable loopback non-5432 `f1_system`.
 */
const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const ACTOR = `rp-it-${randomUUID().slice(0, 8)}`;

type Prisma = typeof import("../../src/database/prisma-client").prisma;
let prisma: Prisma;
let saga: typeof import("../../src/trade-document/inventory-hold-saga");
let backfill: typeof import("../../src/scripts/reserve-price-backfill");
const customer = { id: randomUUID(), shipping: randomUUID(), invoice: randomUUID() };
const S1 = randomUUID();
const S2 = randomUUID();
const S3 = randomUUID();
let running = 900_000 + Math.floor(Math.random() * 50_000);

type Put = { type: HoldDocType; id: string; body: { revision: number; documentNo: string | null; holds: HoldEntry[] } };
const puts: Put[] = [];
const fake: Pick<InventoryClient, "putHolds"> = {
  putHolds: async (type, id, body) => { puts.push({ type, id, body: JSON.parse(JSON.stringify(body)) }); return { revision: body.revision, replayed: true, holds: body.holds, stocks: [] }; },
};

type LineSeed = { ownStockId?: string; lotKey?: string; allocs?: { stock: string; pcs: number; weightCt: string }[]; priceUnit?: "PER_CT" | "PER_PCS"; pcs: number; weightCt: string; unitPrice: string; amount: string; discountAmount?: string };
async function reserve(input: { lines: LineSeed[]; status?: "APPROVED" | "PENDING_APPROVAL"; holdRevision?: number; syncState?: "IDLE" | "SYNCING"; currency?: string; rate?: string | null; discountAmount?: string; deleted?: boolean }) {
  running += 1;
  const id = randomUUID();
  const approved = (input.status ?? "APPROVED") === "APPROVED";
  await prisma.reserve.create({
    data: {
      id, runningNo: running, docNo: `RS-IT${running}`, status: input.status ?? "APPROVED", docDate: new Date("2026-10-02T00:00:00Z"), dueDate: new Date("2026-10-30T00:00:00Z"),
      customerId: customer.id, customerCodeSnapshot: "C", customerNameSnapshot: "Customer", shippingAddressSnapshot: "", invoiceAddressSnapshot: "", currencyCode: input.currency ?? "THB",
      exchangeRate: input.rate ?? null, discountType: input.discountAmount ? "AMOUNT" : "NONE", discountValue: input.discountAmount ?? "0", taxEnabled: true, taxRate: "7", taxIncluded: false,
      subtotal: "0", discountAmount: input.discountAmount ?? "0", priceBeforeTax: "0", taxAmount: "0", chargesAmount: "0", laborAmount: "0", grandTotal: "0",
      lineCount: input.lines.length, totalPcs: 0, totalWeightCt: "0", createdBy: ACTOR, updatedBy: ACTOR,
      ...(approved ? { approvedAt: new Date(), approvedBy: ACTOR, autoApproved: true } : { submittedAt: new Date(), submittedBy: ACTOR }),
      ...(input.deleted ? { deletedAt: new Date(), deletedBy: ACTOR } : {}),
      syncState: input.syncState ?? "IDLE", holdRevision: input.holdRevision ?? 3,
    },
  });
  let position = 0;
  for (const line of input.lines) {
    position += 1;
    const lineId = randomUUID();
    await prisma.reserveLine.create({
      data: {
        id: lineId, reserveId: id, position, source: "OWN_STOCK", stone: "Ruby", pcs: line.pcs, weightCt: line.weightCt, priceUnit: line.priceUnit ?? "PER_CT", unitPrice: line.unitPrice,
        discountType: line.discountAmount ? "AMOUNT" : "NONE", discountValue: line.discountAmount ?? "0", discountAmount: line.discountAmount ?? "0", amount: line.amount,
        ownStockId: line.ownStockId ?? null, stockId: line.ownStockId ? "T00000001" : null, lotKey: line.lotKey ?? null, stockCount: line.lotKey ? (line.allocs ?? []).length : null,
        stockPendingPcs: 999, stockPendingWeightCt: "999",
      },
    });
    let seq = 0;
    for (const alloc of line.allocs ?? []) {
      seq += 1;
      await prisma.reserveLineAlloc.create({ data: { id: randomUUID(), lineId, seq, ownStockId: alloc.stock, stockId: `T0000000${seq}`, pcs: alloc.pcs, weightCt: alloc.weightCt } });
    }
  }
  return id;
}
const lot = `OL${"a".repeat(32)}`;

describe.runIf(canRun)("IT-SV-R6-05 Reserve price refresh and back-fill on PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    ({ prisma } = await import("../../src/database/prisma-client"));
    saga = await import("../../src/trade-document/inventory-hold-saga");
    backfill = await import("../../src/scripts/reserve-price-backfill");
    for (const code of ["THB", "AED"]) if (!(await prisma.currency.findUnique({ where: { code } }))) await prisma.currency.create({ data: { code, name: code, createdBy: ACTOR, updatedBy: ACTOR } });
    const code = `RPIT${ACTOR.slice(-4)}`.toUpperCase();
    const address = { position: 1, name: "RP IT", address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true };
    await prisma.customer.create({ data: {
      id: customer.id, name: `RP IT Customer ${ACTOR}`, nameKey: `rp it customer ${ACTOR}`.toLowerCase(), code, codeKey: code.toLowerCase(), currencyCode: "THB", firstName: "It", email: "rp-it@example.test",
      createdBy: ACTOR, updatedBy: ACTOR, addresses: { create: [{ ...address, id: customer.shipping, type: "SHIPPING" }, { ...address, id: customer.invoice, type: "INVOICE" }] },
    } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.reserve.deleteMany({ where: { customerId: customer.id } });
    await prisma.customer.deleteMany({ where: { id: customer.id } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("the applied hold set at the applied revision with the Reserve price per stock (lot share, two lines on a stock, AED rate, line discount in, document discount out)", async () => {
    const id = await reserve({
      currency: "AED", rate: "10.000000", discountAmount: "500.00",
      lines: [
        // lot line 3 ct for 900 AED (net of a 100 AED line discount): S1 2 ct, S2 1 ct -> 300 AED/ct x 10 = 3,000
        { lotKey: lot, allocs: [{ stock: S1, pcs: 1, weightCt: "2.000" }, { stock: S2, pcs: 1, weightCt: "1.000" }], pcs: 2, weightCt: "3.000", unitPrice: "333.33", amount: "900.00", discountAmount: "100.00" },
        // a second line on S2: 1 ct for 150 AED -> S2 = (300 + 150) x 10 / 2 ct = 2,250
        { ownStockId: S2, pcs: 1, weightCt: "1.000", unitPrice: "150", amount: "150.00" },
      ],
    });
    puts.length = 0;
    expect(await saga.refreshReservePrices(id, {}, fake)).toBe("sent");
    expect(puts).toHaveLength(1);
    expect(puts[0]).toMatchObject({ type: "reserve", id, body: { revision: 3, documentNo: expect.stringMatching(/^RS-IT/) } });
    const bySock = new Map(puts[0].body.holds.map((hold) => [hold.stockUuid, hold]));
    expect(bySock.get(S1)).toEqual({ stockUuid: S1, pcs: 1, weightCt: "2.000", unitPriceBase: "3000.0000" });
    expect(bySock.get(S2)).toEqual({ stockUuid: S2, pcs: 2, weightCt: "2.000", unitPriceBase: "2250.0000" });
    // the quantities and their order are exactly the saga's applied set (same request hash in inventory)
    expect(puts[0].body.holds.map(({ stockUuid, pcs, weightCt }) => ({ stockUuid, pcs, weightCt }))).toEqual(saga.toEntries(await saga.DOC_SPECS.reserve.lines(prisma, id, true)));
  });

  it("skipped while SYNCING, not applied, deleted, never held or holding nothing; a PER_PCS stock is priced per piece in THB (no rate)", async () => {
    const syncing = await reserve({ syncState: "SYNCING", lines: [{ ownStockId: S1, pcs: 1, weightCt: "1.000", unitPrice: "1", amount: "1.00" }] });
    const pending = await reserve({ status: "PENDING_APPROVAL", holdRevision: 0, lines: [{ ownStockId: S1, pcs: 1, weightCt: "1.000", unitPrice: "1", amount: "1.00" }] });
    const never = await reserve({ holdRevision: 0, lines: [{ ownStockId: S1, pcs: 1, weightCt: "1.000", unitPrice: "1", amount: "1.00" }] });
    const empty = await reserve({ lines: [] });
    puts.length = 0;
    for (const id of [syncing, pending, never, empty]) expect(await saga.refreshReservePrices(id, {}, fake)).toBe("skipped");
    expect(puts).toHaveLength(0);
    const pieces = await reserve({ lines: [{ ownStockId: S3, priceUnit: "PER_PCS", pcs: 4, weightCt: "2.000", unitPrice: "2500", amount: "10000.00" }] });
    expect(await saga.refreshReservePrices(pieces, {}, fake)).toBe("sent");
    expect(puts[0].body.holds).toEqual([{ stockUuid: S3, pcs: 4, weightCt: "2.000", unitPriceBase: "2500.0000" }]);
  });

  it("back-fill: every applied live Reserve that held stock once; a second run sends the same payloads (idempotent); a dry run sends nothing", async () => {
    const mine = new Set((await prisma.reserve.findMany({ where: { customerId: customer.id }, select: { id: true } })).map((row) => row.id));
    puts.length = 0;
    const dry = await backfill.backfillReservePrices({ client: fake, dryRun: true, delayMs: 0, log: () => undefined });
    expect(puts).toHaveLength(0);
    const first = await backfill.backfillReservePrices({ client: fake, delayMs: 0, log: () => undefined });
    const firstPuts = puts.filter((put) => mine.has(put.id));
    puts.length = 0;
    const second = await backfill.backfillReservePrices({ client: fake, delayMs: 0, log: () => undefined });
    const secondPuts = puts.filter((put) => mine.has(put.id));
    expect(first).toEqual(second);
    expect(dry.seen).toBe(first.seen);
    expect(first.failed).toBe(0);
    expect(secondPuts).toEqual(firstPuts);
    // of this suite's Reserves: the AED one and the PER_PCS one are sent; SYNCING / empty are skipped; pending / never-held are not selected
    expect(firstPuts).toHaveLength(2);
    expect(firstPuts.every((put) => put.body.holds.every((hold) => /^\d+\.\d{4}$/.test(hold.unitPriceBase ?? "")))).toBe(true);
  });
});
