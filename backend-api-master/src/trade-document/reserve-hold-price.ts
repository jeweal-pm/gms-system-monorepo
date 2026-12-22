import { prisma } from "../database/prisma-client";
import type { Tx } from "../common/persistence";
import { Prisma } from "../generated/prisma/client";
import type { HoldDocType, HoldEntry } from "../inventory-client/inventory-client";

/**
 * stock-value SA rev 6 D-R6-3 (BE-SV-602): the Reserve price master sends with each own-stock hold of a Reserve, so inventory's Stock
 * Value can value what is still reserved at the price of the Reserve (not the Price list).
 *
 * Per stock: `unitPriceBase = Σ(line.amount × allocated basis ÷ line basis × COALESCE(reserve.exchange_rate, 1)) ÷ Σ allocated basis`,
 * basis = weight for a PER_CT line, pieces otherwise (an own-stock line copies the stock's price_unit, so this is the stock's own unit).
 * `line.amount` is the line's net amount (after its own line discount); document-level discount, tax, charges and labor are excluded (as
 * Sale P/L, D-R3-2). The stored Reserve rate is used, never today's rate. 4 dp, half away from zero. A stock with no usable basis, mixed
 * line units or a negative result gets no price (inventory then values it at the card price).
 */
export type ReservePricePart = { stock: string; priceUnit: string; amount: string; linePcs: number; lineWeightCt: string; pcs: number; weightCt: string };

const Decimal = Prisma.Decimal;
type Dec = InstanceType<typeof Decimal>;

export function reserveUnitPrices(parts: readonly ReservePricePart[], rate: string | null): Map<string, string> {
  const byStock = new Map<string, { unit: string; mixed: boolean; amount: Dec; basis: Dec }>();
  for (const part of parts) {
    const perCt = part.priceUnit === "PER_CT";
    const lineBasis = new Decimal(perCt ? part.lineWeightCt : part.linePcs);
    const basis = new Decimal(perCt ? part.weightCt : part.pcs);
    if (lineBasis.lte(0) || basis.lte(0)) continue;
    const entry = byStock.get(part.stock) ?? { unit: part.priceUnit, mixed: false, amount: new Decimal(0), basis: new Decimal(0) };
    if (entry.unit !== part.priceUnit) entry.mixed = true;
    entry.amount = entry.amount.plus(new Decimal(part.amount).times(basis).div(lineBasis));
    entry.basis = entry.basis.plus(basis);
    byStock.set(part.stock, entry);
  }
  const factor = new Decimal(rate ?? 1);
  const prices = new Map<string, string>();
  for (const [stock, entry] of byStock) {
    if (entry.mixed || entry.basis.isZero()) continue;
    const price = entry.amount.times(factor).div(entry.basis).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
    if (price.isNegative()) continue;
    prices.set(stock, price.toFixed(4));
  }
  return prices;
}

/**
 * The own-stock lines of a Reserve with the quantities each line put on each stock and the Reserve's stored rate. `appliedOnly` (default):
 * only an APPROVED, not deleted Reserve (the same rows as `DOC_SPECS.reserve.lines`); otherwise the stored lines whatever the status (an
 * approval's acquire PUT prices the lines it is about to apply). One bounded statement (≤ 200 lines and their allocation rows).
 */
export async function readReservePriceParts(client: Tx | typeof prisma, id: string, appliedOnly = true): Promise<{ parts: ReservePricePart[]; rate: string | null }> {
  const applied = appliedOnly ? Prisma.sql`AND h.status = 'APPROVED' AND h.deleted_at IS NULL` : Prisma.empty;
  const rows = await client.$queryRaw<{ stock: string; price_unit: string; amount: string; line_pcs: number; line_w: string; pcs: number; w: string; rate: string | null }[]>(Prisma.sql`
    SELECT l.own_stock_id::text AS stock, l.price_unit, l.amount::text AS amount, l.pcs AS line_pcs, l.weight_ct::text AS line_w, l.pcs, l.weight_ct::text AS w, h.exchange_rate::text AS rate
    FROM "partner"."reserve_line" l JOIN "partner"."reserve" h ON h.id = l.reserve_id
    WHERE h.id = ${id}::uuid AND l.own_stock_id IS NOT NULL ${applied}
    UNION ALL
    SELECT a.own_stock_id::text, l.price_unit, l.amount::text, l.pcs, l.weight_ct::text, a.pcs, a.weight_ct::text, h.exchange_rate::text
    FROM "partner"."reserve_line_alloc" a JOIN "partner"."reserve_line" l ON l.id = a.line_id JOIN "partner"."reserve" h ON h.id = l.reserve_id
    WHERE h.id = ${id}::uuid AND l.lot_key LIKE 'O%' AND a.own_stock_id IS NOT NULL ${applied}`);
  return {
    parts: rows.map((row) => ({ stock: row.stock, priceUnit: row.price_unit, amount: row.amount, linePcs: Number(row.line_pcs), lineWeightCt: row.line_w, pcs: Number(row.pcs), weightCt: row.w })),
    rate: rows[0]?.rate ?? null,
  };
}

/** The Reserve price per stock of a Reserve's (applied) lines. */
export async function reservePrices(id: string, appliedOnly = true, client: Tx | typeof prisma = prisma): Promise<Map<string, string>> {
  const { parts, rate } = await readReservePriceParts(client, id, appliedOnly);
  return reserveUnitPrices(parts, rate);
}

/** The entries with `unitPriceBase` from `prices` (a stock without a price is sent without one). */
export function applyPrices(holds: readonly HoldEntry[], prices: ReadonlyMap<string, string>): HoldEntry[] {
  return holds.map((hold) => {
    const price = prices.get(hold.stockUuid);
    return price === undefined ? { stockUuid: hold.stockUuid, pcs: hold.pcs, weightCt: hold.weightCt } : { stockUuid: hold.stockUuid, pcs: hold.pcs, weightCt: hold.weightCt, unitPriceBase: price };
  });
}

/** Whether inventory already has the right price for every held stock (`known` = what it was last sent / holds). */
export function samePrices(holds: readonly HoldEntry[], known: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>): boolean {
  return holds.every((hold) => known.get(hold.stockUuid) === next.get(hold.stockUuid));
}

/** The hold entries with the Reserve price of each stock (Reserve only; other document types and unpriced stocks are sent as they are). */
export async function withReservePrices(type: HoldDocType, id: string, holds: readonly HoldEntry[], client: Tx | typeof prisma = prisma, appliedOnly = true): Promise<HoldEntry[]> {
  if (type !== "reserve" || holds.length === 0) return [...holds];
  return applyPrices(holds, await reservePrices(id, appliedOnly, client));
}
