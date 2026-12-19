import { describe, expect, it } from "vitest";
import { Prisma } from "../../src/generated/prisma/client";
import { expandMemoOut, memoOutSoldDeltas, type LockedMemoOutLine } from "../../src/inventory-internal/sale-consumption-memo-out";
import { saleConsumptionPutSchema, salePrepareSchema } from "../../src/inventory-internal/inventory-internal.schemas";
import type { StoredAlloc } from "../../src/trade-document/lot-apply";
import type { OwnUse } from "../../src/inventory-internal/sale-consumption-own";

/** UT-SL-M21 (sale SA rev 2, ADR-0069 D2/D3): Sale lines From Memo Out settle the Memo Out line's allocation oldest seq first. Pure. */
const D = (value: string | number) => new Prisma.Decimal(value);
const CUSTOMER = "e0000000-0000-4000-8000-000000000001";
const MOL = "c0000000-0000-4000-8000-000000000001";
const S1 = "a0000000-0000-4000-8000-000000000001";
const S2 = "a0000000-0000-4000-8000-000000000002";
const MS = "b0000000-0000-4000-8000-000000000001";
const LINE = "d0000000-0000-4000-8000-000000000001";
const sale = { customerId: CUSTOMER, currency: "THB" };
const out = (patch: Partial<LockedMemoOutLine> = {}): LockedMemoOutLine => ({
  id: MOL, memoOutId: "f0000000-0000-4000-8000-000000000001", memoStockId: null, ownStockId: null, lotKey: "O123", stockId: null,
  pcs: 7, weightCt: D("3.5"), returnedPcs: 0, returnedWeightCt: D(0), soldPcs: 0, soldWeightCt: D(0), live: true, customerId: CUSTOMER, currency: "THB", ...patch,
});
const alloc = (id: string, seq: number, stock: string, pcs: number, weight: string, settledPcs = 0, settledWeight = "0", memo = false): StoredAlloc =>
  ({ id, lineId: MOL, seq, memoStockId: memo ? stock : null, ownStockId: memo ? null : stock, stockId: stock === S1 ? "T0000001" : "T0000002", pcs, weight: D(weight), settledPcs, settledWeight: D(settledWeight) });
const allocs = new Map([[MOL, [alloc("x1", 1, S1, 3, "1.5"), alloc("x2", 2, S2, 4, "2")]]]);
const request = (pcs: number, weightCt: string) => ({ lineId: LINE, memoOutLineId: MOL, pcs, weightCt });
const run = (lines: ReturnType<typeof request>[], options: { line?: LockedMemoOutLine; applied?: OwnUse[]; allocs?: Map<string, StoredAlloc[]> } = {}) =>
  expandMemoOut({ sale, lines, appliedStock: [], appliedOwn: options.applied ?? [], memoOutLines: new Map([[MOL, options.line ?? out()]]), allocs: options.allocs ?? allocs });

describe("UT-SL-M21 Sale From Memo Out expansion", () => {
  it("settles own-stock allocation rows oldest seq first; cap = qty - returned - sold", () => {
    const result = run([request(5, "2.5")]);
    expect(result.short).toEqual([]);
    expect(result.unavailable).toEqual([]);
    expect(result.ownRows.map((row) => [row.ownStockId, row.memoOutLineId, row.reserveLineId, row.pcs, row.weightCt])).toEqual([[S1, MOL, null, 3, "1.500"], [S2, MOL, null, 2, "1.000"]]);
    expect(result.caps).toEqual([{ lineId: LINE, capPcs: 7, capWeightCt: "3.500" }]);
  });

  it("a Memo Stock allocation row becomes a MEMO_OUT stock row", () => {
    const memo = new Map([[MOL, [alloc("x1", 1, MS, 3, "1.5", 0, "0", true)]]]);
    const result = run([request(2, "1")], { allocs: memo, line: out({ pcs: 3, weightCt: D("1.5") }) });
    expect(result.stockRows).toEqual([{ lineId: LINE, source: "MEMO_OUT", reserveLineId: null, memoOutLineId: MOL, memoStockId: MS, pcs: 2, weightCt: "1.000" }]);
    expect(result.ownRows).toEqual([]);
  });

  it("over what is still out (returned and sold counted) is short with exceeds_outstanding", () => {
    const result = run([request(5, "2.5")], { line: out({ returnedPcs: 1, returnedWeightCt: D("0.5"), soldPcs: 2, soldWeightCt: D(1) }) });
    expect(result.ownRows).toEqual([]);
    expect(result.short).toEqual([{ lineId: LINE, field: "pcs", code: "exceeds_outstanding", availablePcs: 4, availableWeightCt: "2.000" }, { lineId: LINE, field: "weightCt", code: "exceeds_outstanding", availablePcs: 4, availableWeightCt: "2.000" }]);
  });

  it("a deleted / other customer / other currency Memo Out line is unavailable", () => {
    expect(run([request(1, "0.5")], { line: out({ live: false }) }).unavailable).toEqual([LINE]);
    expect(run([request(1, "0.5")], { line: out({ customerId: S1 }) }).unavailable).toEqual([LINE]);
    expect(run([request(1, "0.5")], { line: out({ currency: "USD" }) }).unavailable).toEqual([LINE]);
    expect(expandMemoOut({ sale, lines: [request(1, "0.5")], appliedStock: [], appliedOwn: [], memoOutLines: new Map(), allocs }).unavailable).toEqual([LINE]);
  });

  it("an edit counts this Sale's applied quantity as open again; an unchanged line keeps its rows", () => {
    const applied: OwnUse[] = [{ lineId: LINE, reserveLineId: null, memoOutLineId: MOL, ownStockId: S1, stockId: "T0000001", pcs: 3, weightCt: "1.500" }];
    const settled = new Map([[MOL, [alloc("x1", 1, S1, 3, "1.5", 3, "1.5"), alloc("x2", 2, S2, 4, "2")]]]);
    const line = out({ soldPcs: 3, soldWeightCt: D("1.5") });
    expect(run([request(3, "1.500")], { line, applied, allocs: settled }).ownRows).toEqual(applied);
    const more = run([request(7, "3.5")], { line, applied, allocs: settled });
    expect(more.short).toEqual([]);
    expect(more.ownRows.map((row) => [row.ownStockId, row.pcs])).toEqual([[S1, 3], [S2, 4]]);
    expect(more.caps[0]).toEqual({ lineId: LINE, capPcs: 7, capWeightCt: "3.500" });
  });

  it("sold deltas: desired minus applied per Memo Out line and per allocation row; a release is negative", () => {
    const row = (stock: string, pcs: number, weightCt: string) => ({ memoOutLineId: MOL, ownStockId: stock, pcs, weightCt });
    const up = memoOutSoldDeltas([row(S1, 3, "1.500"), row(S2, 2, "1.000")], [row(S1, 3, "1.500")], allocs);
    expect(up.lines.map((d) => [d.id, d.pcs, d.weight.toFixed(3)])).toEqual([[MOL, 2, "1.000"]]);
    expect(up.allocs.map((d) => [d.id, d.pcs])).toEqual([["x2", 2]]);
    const release = memoOutSoldDeltas([], [row(S1, 3, "1.500")], allocs);
    expect(release.lines.map((d) => [d.pcs, d.weight.toFixed(3)])).toEqual([[-3, "-1.500"]]);
    expect(release.allocs.map((d) => [d.id, d.pcs])).toEqual([["x1", -3]]);
    expect(memoOutSoldDeltas([row(S1, 1, "0.500")], [row(S1, 1, "0.500")], allocs)).toEqual({ lines: [], allocs: [] });
  });
});

describe("UT-SL-M21 internal schemas", () => {
  const base = { saleDocNo: "SL-1", customerId: CUSTOMER, currency: "THB", revision: 1 };
  const line = (patch: Record<string, unknown>) => ({ lineId: LINE, pcs: 1, weightCt: "0.500", ...patch });

  it("prepare accepts memoOutLineIds (default empty)", () => {
    expect(salePrepareSchema.parse({ currency: "THB", reserveLineIds: [], memoStockIds: [] }).memoOutLineIds).toEqual([]);
    expect(salePrepareSchema.parse({ currency: "THB", reserveLineIds: [], memoStockIds: [], memoOutLineIds: [MOL] }).memoOutLineIds).toEqual([MOL]);
  });

  it("a MEMO_OUT line needs one unique memoOutLineId and nothing else; other sources refuse it", () => {
    expect(saleConsumptionPutSchema.safeParse({ ...base, lines: [line({ source: "MEMO_OUT", memoOutLineId: MOL })] }).success).toBe(true);
    expect(saleConsumptionPutSchema.safeParse({ ...base, lines: [line({ source: "MEMO_OUT" })] }).success).toBe(false);
    expect(saleConsumptionPutSchema.safeParse({ ...base, lines: [line({ source: "MEMO_OUT", memoOutLineId: MOL, memoStockId: MS })] }).success).toBe(false);
    expect(saleConsumptionPutSchema.safeParse({ ...base, lines: [line({ source: "MEMO_OUT", memoOutLineId: MOL }), line({ lineId: S2, source: "MEMO_OUT", memoOutLineId: MOL })] }).success).toBe(false);
    expect(saleConsumptionPutSchema.safeParse({ ...base, lines: [line({ source: "STOCK", memoStockId: MS, memoOutLineId: MOL })] }).success).toBe(false);
  });
});
