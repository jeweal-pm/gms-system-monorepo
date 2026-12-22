import { Prisma } from "../generated/prisma/client";
import type { Tx } from "../common/persistence";
import { settleOldestFirst } from "../trade-document/lot-allocation";
import { readAllocations, type StoredAlloc } from "../trade-document/lot-apply";
import type { OwnUse } from "./sale-consumption-own";

/**
 * sale SA rev 2 / ADR-0069 D2/D3 (BE-SL-204): Sale lines taken From Memo Out. A line names one approved Memo Out line of the Sale's
 * customer and currency; its quantity is settled on the Memo Out line's allocation rows oldest seq first over `pcs − settled − sold`
 * (ADR-0055 D5) and recorded as `memo_out_line.sold` / `memo_out_line_alloc.sold`:
 * - a Memo Stock allocation row → a `sale_consumption_line` row (source MEMO_OUT); the item moves `reserved → sold` in the shared plan;
 * - an own-stock allocation row → a `sale_consumption_own_line` row (memo_out_line_id) returned to inventory as an `OWN_STOCK`
 *   allocation, which inventory moves `memo_out → sold` in tx1 (the Memo Out's hold rows stay: they record what was sent).
 * Lock order (after the Reserve locks, before Memo Stock; the order Memo Out Return takes, so the two queue instead of deadlocking):
 * Memo Out headers FOR SHARE → Memo Out lines FOR NO KEY UPDATE → their allocation rows FOR UPDATE (id order each).
 * Statements: 3 locks/reads + ≤ 2 updates (line sold, allocation sold), independent of the line count.
 */
const Decimal = Prisma.Decimal;
type Dec = Prisma.Decimal;
const ZERO = new Decimal(0);

/** A Memo Out line locked for the consumption, with its header state. */
export type LockedMemoOutLine = {
  id: string; memoOutId: string; memoStockId: string | null; ownStockId: string | null; lotKey: string | null; stockId: string | null;
  pcs: number; weightCt: Dec; returnedPcs: number; returnedWeightCt: Dec; soldPcs: number; soldWeightCt: Dec;
  live: boolean; customerId: string; currency: string;
};
/** One desired Memo Stock row of a From Memo Out line (merged into the shared Memo Stock plan). */
export type MemoOutStockRow = { lineId: string; source: "MEMO_OUT"; reserveLineId: null; memoOutLineId: string; memoStockId: string; pcs: number; weightCt: string };
export type MemoOutRequestLine = { lineId: string; memoOutLineId: string; pcs: number; weightCt: string };
export type MemoOutShort = { lineId: string; field: "pcs" | "weightCt"; code: "exceeds_outstanding"; availablePcs: number; availableWeightCt: string };
export type MemoOutExpansion = {
  unavailable: string[]; short: MemoOutShort[];
  stockRows: MemoOutStockRow[]; ownRows: OwnUse[];
  caps: { lineId: string; capPcs: number; capWeightCt: string }[];
};

type Qty = { pcs: number; weight: Dec };
const sumQty = (rows: readonly { pcs: number; weightCt: string | Dec }[]): Qty => rows.reduce((acc, row) => ({ pcs: acc.pcs + row.pcs, weight: acc.weight.plus(row.weightCt.toString()) }), { pcs: 0, weight: ZERO as Dec });

/**
 * Pure expansion (UT-SL-M21): per From Memo Out line, the per-stock rows it takes. A line equal to what this Sale already applied on
 * the same Memo Out line keeps its rows (deterministic replays / edits). Cap = qty − returned − sold + this Sale's applied quantity on
 * the Memo Out line; each allocation row's open = pcs − settled − sold + this Sale's applied quantity on it.
 */
export function expandMemoOut(input: {
  sale: { customerId: string; currency: string };
  lines: readonly MemoOutRequestLine[];
  appliedStock: readonly { lineId: string; memoOutLineId?: string | null; memoStockId: string; pcs: number; weightCt: string }[];
  appliedOwn: readonly OwnUse[];
  memoOutLines: ReadonlyMap<string, LockedMemoOutLine>;
  allocs: ReadonlyMap<string, readonly StoredAlloc[]>;
}): MemoOutExpansion {
  const result: MemoOutExpansion = { unavailable: [], short: [], stockRows: [], ownRows: [], caps: [] };
  const appliedStock = input.appliedStock.filter((row) => row.memoOutLineId);
  const appliedOwn = input.appliedOwn.filter((row) => row.memoOutLineId);
  for (const line of input.lines) {
    const out = input.memoOutLines.get(line.memoOutLineId);
    if (!out || !out.live || out.customerId !== input.sale.customerId || out.currency !== input.sale.currency || (!out.memoStockId && !out.ownStockId && !out.lotKey)) {
      result.unavailable.push(line.lineId);
      continue;
    }
    const mineStock = appliedStock.filter((row) => row.memoOutLineId === out.id);
    const mineOwn = appliedOwn.filter((row) => row.memoOutLineId === out.id);
    const mine = sumQty([...mineStock, ...mineOwn]);
    const capPcs = out.pcs - out.returnedPcs - out.soldPcs + mine.pcs;
    const capWeight = out.weightCt.minus(out.returnedWeightCt).minus(out.soldWeightCt).plus(mine.weight);
    result.caps.push({ lineId: line.lineId, capPcs, capWeightCt: capWeight.toFixed(3) });
    const want = { pcs: line.pcs, weight: new Decimal(line.weightCt) };
    const shortOf = (field: "pcs" | "weightCt"): MemoOutShort => ({ lineId: line.lineId, field, code: "exceeds_outstanding", availablePcs: capPcs, availableWeightCt: capWeight.toFixed(3) });
    if (want.pcs > capPcs || want.weight.gt(capWeight)) {
      if (want.pcs > capPcs) result.short.push(shortOf("pcs"));
      if (want.weight.gt(capWeight)) result.short.push(shortOf("weightCt"));
      continue;
    }
    // Same line, same Memo Out line, same quantity → the applied rows stay as they are.
    const ownLine = [...mineStock, ...mineOwn].every((row) => row.lineId === line.lineId);
    if ((mineStock.length > 0 || mineOwn.length > 0) && ownLine && mine.pcs === want.pcs && mine.weight.equals(want.weight)) {
      result.stockRows.push(...mineStock.map((row) => ({ lineId: line.lineId, source: "MEMO_OUT" as const, reserveLineId: null, memoOutLineId: out.id, memoStockId: row.memoStockId, pcs: row.pcs, weightCt: new Decimal(row.weightCt).toFixed(3) })));
      result.ownRows.push(...mineOwn);
      continue;
    }
    const rows = input.allocs.get(out.id) ?? [];
    if (rows.length === 0) {
      // A Memo Stock line applied before allocations existed: its one item (the line cap above bounds it).
      if (out.memoStockId) result.stockRows.push({ lineId: line.lineId, source: "MEMO_OUT", reserveLineId: null, memoOutLineId: out.id, memoStockId: out.memoStockId, pcs: want.pcs, weightCt: want.weight.toFixed(3) });
      else { result.short.push(shortOf("pcs")); }
      continue;
    }
    // open = pcs − (settled + sold) + mine on that row; readAllocations("memoOut") folds sold into settled.
    const open = rows.map((row) => {
      const taken = sumQty([
        ...mineStock.filter((use) => row.memoStockId !== null && use.memoStockId === row.memoStockId),
        ...mineOwn.filter((use) => row.ownStockId !== null && use.ownStockId === row.ownStockId),
      ]);
      return { ...row, settledPcs: row.settledPcs - taken.pcs, settledWeight: row.settledWeight.minus(taken.weight) };
    });
    const parts = settleOldestFirst(open, want);
    if (!parts) {
      const available = open.reduce((acc, row) => ({ pcs: acc.pcs + row.pcs - row.settledPcs, weight: acc.weight.plus(row.weight.minus(row.settledWeight)) }), { pcs: 0, weight: ZERO as Dec });
      result.short.push({ lineId: line.lineId, field: "pcs", code: "exceeds_outstanding", availablePcs: available.pcs, availableWeightCt: available.weight.toFixed(3) });
      continue;
    }
    const byId = new Map(rows.map((row) => [row.id, row]));
    for (const part of parts) {
      const alloc = byId.get(part.id)!;
      if (alloc.memoStockId) result.stockRows.push({ lineId: line.lineId, source: "MEMO_OUT", reserveLineId: null, memoOutLineId: out.id, memoStockId: alloc.memoStockId, pcs: part.pcs, weightCt: part.weight.toFixed(3) });
      else result.ownRows.push({ lineId: line.lineId, reserveLineId: null, memoOutLineId: out.id, ownStockId: alloc.ownStockId!, stockId: alloc.stockId, pcs: part.pcs, weightCt: part.weight.toFixed(3) });
    }
  }
  return result;
}

type HeaderRow = { id: string; live: boolean; customer_id: string; currency_code: string };
type LineRow = {
  id: string; memo_out_id: string; memo_stock_id: string | null; own_stock_id: string | null; lot_key: string | null; stock_id: string | null;
  pcs: number; weight_ct: string; returned_pcs: number; returned_weight_ct: string; sold_pcs: number; sold_weight_ct: string;
};

/** Locks the Memo Out headers (FOR SHARE), lines (FOR NO KEY UPDATE) and allocation rows (FOR UPDATE), id order each: 3 statements. */
export async function lockMemoOutLines(tx: Tx, ids: readonly string[]): Promise<{ lines: Map<string, LockedMemoOutLine>; allocs: Map<string, StoredAlloc[]> }> {
  if (ids.length === 0) return { lines: new Map(), allocs: new Map() };
  const headers = await tx.$queryRaw<HeaderRow[]>(Prisma.sql`
    SELECT o."id"::text AS "id", (o."status" = 'APPROVED' AND o."deleted_at" IS NULL) AS "live", o."customer_id"::text AS "customer_id", o."currency_code"
    FROM "partner"."memo_out" o
    WHERE o."id" IN (SELECT l."memo_out_id" FROM "partner"."memo_out_line" l WHERE l."id" = ANY(${[...ids]}::uuid[]))
    ORDER BY o."id" FOR SHARE OF o`);
  const headerById = new Map(headers.map((row) => [row.id, row]));
  const rows = await tx.$queryRaw<LineRow[]>(Prisma.sql`
    SELECT l."id"::text AS "id", l."memo_out_id"::text AS "memo_out_id", l."memo_stock_id"::text AS "memo_stock_id", l."own_stock_id"::text AS "own_stock_id", l."lot_key", l."stock_id",
      l."pcs", l."weight_ct"::text AS "weight_ct", l."returned_pcs", l."returned_weight_ct"::text AS "returned_weight_ct", l."sold_pcs", l."sold_weight_ct"::text AS "sold_weight_ct"
    FROM "partner"."memo_out_line" l WHERE l."id" = ANY(${[...ids]}::uuid[])
    ORDER BY l."id" FOR NO KEY UPDATE OF l`);
  const lines = new Map(rows.map((row) => {
    const head = headerById.get(row.memo_out_id);
    return [row.id, {
      id: row.id, memoOutId: row.memo_out_id, memoStockId: row.memo_stock_id, ownStockId: row.own_stock_id, lotKey: row.lot_key, stockId: row.stock_id,
      pcs: row.pcs, weightCt: new Decimal(row.weight_ct), returnedPcs: row.returned_pcs, returnedWeightCt: new Decimal(row.returned_weight_ct),
      soldPcs: row.sold_pcs, soldWeightCt: new Decimal(row.sold_weight_ct),
      live: head?.live === true, customerId: head?.customer_id ?? "", currency: head?.currency_code?.trim() ?? "",
    } satisfies LockedMemoOutLine];
  }));
  const allocRows = await readAllocations(tx, "memoOut", ids, true);
  const allocs = new Map<string, StoredAlloc[]>();
  for (const row of allocRows) allocs.set(row.lineId, [...(allocs.get(row.lineId) ?? []), row]);
  return { lines, allocs };
}

type SoldRow = { memoOutLineId: string; memoStockId?: string | null; ownStockId?: string | null; pcs: number; weightCt: string };

/** Net change of `sold` per Memo Out line and per allocation row (desired − applied). Pure. */
export function memoOutSoldDeltas(desired: readonly SoldRow[], applied: readonly SoldRow[], allocs: ReadonlyMap<string, readonly StoredAlloc[]>) {
  const line = new Map<string, Qty>();
  const alloc = new Map<string, Qty>();
  const add = (row: SoldRow, sign: 1 | -1) => {
    const w = new Decimal(row.weightCt).times(sign);
    const l = line.get(row.memoOutLineId) ?? { pcs: 0, weight: ZERO as Dec };
    line.set(row.memoOutLineId, { pcs: l.pcs + sign * row.pcs, weight: l.weight.plus(w) });
    const target = (allocs.get(row.memoOutLineId) ?? []).find((entry) => (row.memoStockId ? entry.memoStockId === row.memoStockId : entry.ownStockId === row.ownStockId));
    if (!target) return; // a legacy line without allocation rows: only the line carries it
    const a = alloc.get(target.id) ?? { pcs: 0, weight: ZERO as Dec };
    alloc.set(target.id, { pcs: a.pcs + sign * row.pcs, weight: a.weight.plus(w) });
  };
  desired.forEach((row) => add(row, 1));
  applied.forEach((row) => add(row, -1));
  const changed = ([, d]: [string, Qty]) => d.pcs !== 0 || !d.weight.isZero();
  return {
    lines: [...line].filter(changed).map(([id, d]) => ({ id, ...d })),
    allocs: [...alloc].filter(changed).map(([id, d]) => ({ id, ...d })),
  };
}

/** Writes the sold deltas (≤ 2 statements). The CHECKs `memo_out_line_sold_check` / `memo_out_line_alloc_sold_check` are the last guard. */
export async function writeMemoOutSold(tx: Tx, deltas: ReturnType<typeof memoOutSoldDeltas>): Promise<void> {
  if (deltas.lines.length > 0) {
    const values = deltas.lines.map((d) => Prisma.sql`(${d.id}::uuid, ${d.pcs}::int, ${d.weight.toFixed(3)}::numeric)`);
    await tx.$executeRaw(Prisma.sql`
      UPDATE "partner"."memo_out_line" AS l SET "sold_pcs" = l."sold_pcs" + d.pcs, "sold_weight_ct" = l."sold_weight_ct" + d.weight
      FROM (VALUES ${Prisma.join(values)}) AS d(id, pcs, weight) WHERE l."id" = d.id`);
  }
  if (deltas.allocs.length > 0) {
    const values = deltas.allocs.map((d) => Prisma.sql`(${d.id}::uuid, ${d.pcs}::int, ${d.weight.toFixed(3)}::numeric)`);
    await tx.$executeRaw(Prisma.sql`
      UPDATE "partner"."memo_out_line_alloc" AS a SET "sold_pcs" = a."sold_pcs" + d.pcs, "sold_weight_ct" = a."sold_weight_ct" + d.weight
      FROM (VALUES ${Prisma.join(values)}) AS d(id, pcs, weight) WHERE a."id" = d.id`);
  }
}
