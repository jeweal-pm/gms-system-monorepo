import { AppError } from "../../platform/errors";
import { Decimal, Prisma, type Client } from "../../platform/db";
import {
  CARD_COLUMNS, CARD_MAX_ENTRIES, CARD_MAX_MOVEMENTS, DIRECTION, ITEM_EXPR, LIST_ORDER, entriesSql, entryFilter, groupedCardsSql, headerGroupSql,
  likePattern, mapCard, mapTxn, saleAmountsCte, transactionStatsColumns, txnOrderBy, w3,
  type CardHeader, type CardListSort, type CardRow, type CardsParams, type Dir, type ListRow, type Txn, type TransactionSort, type TransactionsParams, type TxnRow,
} from "./card";
import { MOVEMENT_KINDS, PL_NEUTRAL_KINDS } from "./card-kinds";

/**
 * Stock Value read functions (stock-value SA rev 1, ADR-0057; architecture.md "Read paths" and "Valuation rules"). Read-only SQL
 * over the Stock Card read model (`card.ts`: cards, balance, entries, running balance - one definition for both reports) plus the
 * valuation of each card: Price list (quantity-weighted `stock.sale_price`), else Last sale (latest approved `sale_line` of the
 * stone through `sale_line.item_key`), else none. Profit/Loss (SA rev 3) = cumulative actual Sale amounts minus cumulative cost of
 * goods that came in (`stock_movement.cost_delta_base`); the remaining stock is not counted. The report module owns routes, schemas, the
 * guard and the transaction wrapper; this component owns the SQL.
 *
 * Statement budget (independent of the number of rows): list = 1, header = 1, options = 1 (Stock Card's), transactions = 2 (in
 * one REPEATABLE READ transaction). The last-sale probe is a LATERAL inside the same statement and runs only for cards without a
 * Price list. No user text enters SQL: sort / dir are enumerations; `q`, `location`, dates, the card key and the exact price / cost
 * handed from statement A to B are bound parameters.
 */
export type ValueListSort = CardListSort | "price" | "amount" | "profitLoss";
export type ValueTransactionSort = TransactionSort | "profitLoss";
export type ValueCardsParams = Omit<CardsParams, "sort"> & { sort: ValueListSort };
export type ValueTransactionsParams = Omit<TransactionsParams, "sort"> & { sort: ValueTransactionSort };

export type Money = string;
export type UnitPrice = string;
export type ValueUnit = "CT" | "PCS";
export type PriceSource = "PRICE_LIST" | "LAST_SALE" | "NONE";
export type PriceRef = { docType: "sale"; docId: string; docNo: string; docDate: string };
export type Valuation = {
  unit: ValueUnit; price: UnitPrice | null; priceSource: PriceSource; priceSourceLabel: "Price list" | "Last sale" | null; priceRef: PriceRef | null;
};
/** stock-value rev 4 D-R4-4 (additive): what is still out on Memo Out (not returned, not sold) and its cost, now or at Due. */
export type MemoOutFields = { memoOutPcs: number; memoOutWeightCt: string; memoOutCost: Money };
/**
 * stock-value rev 6 D-R6-5 (additive): what is still reserved (not sold, not released), now or at Due, and its value at the Reserve's own price
 * (`stock_hold.unit_price_base`; a hold without a price is valued at the card price, D-R6-2 fallback). Balance excludes it (D-R6-1).
 */
export type ReservedFields = { reservedPcs: number; reservedWeightCt: string; reservedValue: Money };
export type ValueRow = CardRow & Valuation & MemoOutFields & ReservedFields & { amount: Money | null; profitLoss: Money | null };
export type ValueTotals = MemoOutFields & ReservedFields & {
  balancePcs: number; balanceWeightCt: string; amount: Money; profitLoss: Money; pricedCards: number; unpricedCards: number; noCostCards: number;
};
export type ValueCardsPage = { items: ValueRow[]; total: number; page: number; pageSize: number; mode: "CURRENT" | "RANGE"; asOf: string | null; totals: ValueTotals };
export type ValueHeader = CardHeader & Valuation & MemoOutFields & ReservedFields & { currentAmount: Money | null; currentProfitLoss: Money | null };
export type ValueTxn = Txn & { price: UnitPrice | null; priceSource: PriceSource; amount: Money | null; profitLoss: Money | null };
export type ValueTransactionsPage = {
  items: ValueTxn[]; total: number; page: number; pageSize: number;
  opening: { pcs: number; weightCt: string; amount: Money | null; profitLoss: Money | null };
  totals: {
    inPcs: number; inWeightCt: string; outPcs: number; outWeightCt: string; balancePcs: number; balanceWeightCt: string;
    amount: Money | null; profitLoss: Money | null;
  };
  valuation: Valuation;
};

/**
 * stock-value rev 6 D-R6-1: Stock Value reads the Stock Card view rows (Reserve shown as OUT with the `soldFromReserve` add-back; Balance =
 * on hand) plus the P/L, memo and reserve channels.
 */
const VALUE_VIEW = { reserveOut: true, withPl: true } as const;

const SOURCE_LABEL: Record<PriceSource, Valuation["priceSourceLabel"]> = { PRICE_LIST: "Price list", LAST_SALE: "Last sale", NONE: null };

// ---------- pure valuation rules (UT-SV-01; PostgreSQL numeric is the engine of record, IT-SV-V1 compares both) ----------

/** 40 significant digits, half away from zero on ties (PostgreSQL `round`), so a weighted average is not rounded twice. */
const D = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
type Num = InstanceType<typeof D>;

export type StockForValue = {
  /**
   * stock-value SA rev 2 (INV-20261217-004): `salePrice` is in the stock's own currency; `rate` converts it to the company
   * currency (absent = 1: company currency or rev 1 callers; `null` = the currency has no Selling Rate).
   */
  rate?: string | null;
  priceUnit: "PER_CT" | "PER_PCS"; salePrice: string; unitCostBase: string; pcs: number; weightCt: string;
  onHandPcs: number; reservedPcs: number; onHandWeightCt: string; reservedWeightCt: string;
};
export type LastSaleLine = { priceUnit: "PER_CT" | "PER_PCS"; unitPrice: string; exchangeRate: string | null; pcs: number; weightCt: string };
export type CardValuation = {
  unit: ValueUnit; price: Num | null; priceSource: PriceSource; avgCost: Num | null;
  /** value of a balance (pcs, weight) at this price (Profit/Loss is cumulative since SA rev 3: see `cumulativePl`) */
  value(balance: { pcs: number; weightCt: string }): { amount: string | null };
};

/** Last sale price in the card unit and the company currency; `null` when the conversion needs a zero quantity. */
export function lastSalePrice(line: LastSaleLine, unit: ValueUnit): Num | null {
  const unitPrice = new D(line.unitPrice);
  const rate = new D(line.exchangeRate ?? 1);
  const cardUnit = unit === "PCS" ? "PER_PCS" : "PER_CT";
  let price: Num | null;
  if (line.priceUnit === cardUnit) price = unitPrice;
  else if (unit === "PCS") price = line.pcs > 0 ? unitPrice.times(line.weightCt).div(line.pcs) : null; // line per ct -> per piece
  else price = new D(line.weightCt).gt(0) ? unitPrice.times(line.pcs).div(line.weightCt) : null; // line per piece -> per ct
  return price === null ? null : price.times(rate);
}

/** Rules 1-6 of architecture.md "Valuation rules" over the ACTIVE stocks of one card. */
export function valuate(stocks: StockForValue[], lastSale: LastSaleLine | null): CardValuation {
  const book = stocks.map((s) => ({ bp: s.onHandPcs + s.reservedPcs, bw: new D(s.onHandWeightCt).plus(s.reservedWeightCt) }));
  const noBalance = book.reduce((sum, b) => sum + b.bp, 0) === 0 && book.reduce((sum, b) => sum.plus(b.bw), new D(0)).isZero();
  const weights = stocks.map((s, i) => ({ s, wp: new D(noBalance ? s.pcs : book[i].bp), ww: noBalance ? new D(s.weightCt) : book[i].bw }));
  const holding = weights.filter((x) => x.wp.gt(0) || x.ww.gt(0));
  const unit: ValueUnit = holding.length > 0 && holding.every((x) => x.s.priceUnit === "PER_PCS") ? "PCS" : "CT";
  const rows = weights.map((x) => ({ ...x, basis: unit === "PCS" ? x.wp : x.ww, own: x.s.priceUnit === "PER_CT" ? x.ww : x.wp }));
  const average = (pick: (s: StockForValue) => string) => {
    const set = rows.filter((x) => new D(pick(x.s)).gt(0) && x.basis.gt(0));
    const basis = set.reduce((sum, x) => sum.plus(x.basis), new D(0));
    return basis.isZero() ? null : set.reduce((sum, x) => sum.plus(new D(pick(x.s)).times(x.own)), new D(0)).div(basis);
  };
  // rev 2 D-R2-4: a priced holding stock without a rate removes the whole Price list (never a partial average).
  const rateGap = rows.some((x) => new D(x.s.salePrice).gt(0) && x.basis.gt(0) && x.s.rate === null);
  const listPrice = rateGap ? null : average((s) => new D(s.salePrice).times(s.rate ?? 1).toString());
  const avgCost = average((s) => s.unitCostBase);
  const sale = listPrice === null && lastSale ? lastSalePrice(lastSale, unit) : null;
  const price = listPrice ?? sale;
  const priceSource: PriceSource = listPrice !== null ? "PRICE_LIST" : sale !== null ? "LAST_SALE" : "NONE";
  return {
    unit, price, priceSource, avgCost,
    value(balance) {
      const basis = unit === "PCS" ? new D(balance.pcs) : new D(balance.weightCt);
      const amount = price ? price.times(basis).toDecimalPlaces(2) : null;
      return { amount: amount ? amount.toFixed(2) : null };
    },
  };
}

// ---------- Memo Out at cost (stock-value rev 4, owner amendment A-2; the SQL `memoAmountOf` is the engine of record) ----------

/**
 * Amount of a balance with stones out on memo: round(price x in-hand basis, 2) + round(memo cost, 2). No price: the memo cost alone
 * when nothing is in hand and something is out on memo, else `null` (nothing out on memo keeps the rev 1 rule: no price, no amount).
 */
export function memoAmount(price: string | null, basis: string, memo: { pcs: number; weightCt: string; cost: string }): string | null {
  return valueAmount(price, basis, memo, NO_RESERVE);
}

// ---------- Reserve at the Reserve price (stock-value rev 6 D-R6-2; the SQL `amountOf` is the engine of record) ----------

/**
 * What is still reserved: quantity, the value of the part whose hold has a Reserve price (Σ held quantity in the stock's price unit x
 * `unit_price_base`) and the card-unit basis of the part without a price (valued at the card price).
 */
export type ReservePart = { pcs: number; weightCt: string; priced: string; unpricedBasis: string };
export const NO_RESERVE: ReservePart = { pcs: 0, weightCt: "0", priced: "0", unpricedBasis: "0" };

/** Value of the reserved part: round(priced + price x unpriced basis, 2); no card price = the priced part only. */
export function reservedValue(price: string | null, reserve: ReservePart): string {
  const fallback = price === null ? new D(0) : new D(price).times(reserve.unpricedBasis);
  return new D(reserve.priced).plus(fallback).toDecimalPlaces(2).toFixed(2);
}

/**
 * Amount = round(price x in-hand basis, 2) + round(memo cost, 2) + round(reserved value, 2). No card price: `null` while anything in hand
 * (or reserved without a Reserve price, today's fallback) needs it; else the memo cost + the priced reserved value when something is out on
 * memo or reserved; else `null` (rev 1 rule).
 */
export function valueAmount(price: string | null, basis: string, memo: { pcs: number; weightCt: string; cost: string }, reserve: ReservePart): string | null {
  const memoOut = memo.pcs !== 0 || !new D(memo.weightCt).isZero();
  const reserved = reserve.pcs !== 0 || !new D(reserve.weightCt).isZero();
  const cost = new D(memo.cost).toDecimalPlaces(2);
  const held = new D(reservedValue(price, reserve));
  if (price !== null) return new D(price).times(basis).toDecimalPlaces(2).plus(cost).plus(held).toFixed(2);
  return new D(basis).plus(reserve.unpricedBasis).isZero() && (memoOut || reserved) ? cost.plus(held).toFixed(2) : null;
}

// ---------- cumulative Profit/Loss (SA rev 3, D-R3-1 / D-R3-2; the SQL is the engine of record, IT-SV-R3-1 compares both) ----------

/** One Sale line's part on a card: the line amount, the allocated quantity on the card and the line quantity (weight for PER_CT, pieces otherwise). */
export type SaleAmountPart = { amount: string; allocated: string; total: string };

/** A Sale's amount on one card: `round(sum(line.amount x allocated / total) x rate, 2)`, one rounding, half away from zero; rate absent = company currency. */
export function saleAmount(parts: SaleAmountPart[], rate: string | null = null): string {
  const sum = parts.reduce((total, part) => (new D(part.total).isZero() ? total : total.plus(new D(part.amount).times(part.allocated).div(part.total))), new D(0));
  return sum.times(rate ?? 1).toDecimalPlaces(2).toFixed(2);
}

/** One document entry of a card: the signed `cost_delta_base` of its movements and the Sale amount of the document (0 or one value). */
export type PlEntry = { costDeltas: string[]; saleAmounts: string[] };

/** The cost a movement adds to the P/L cost side: its `cost_delta_base`, or 0 for a P/L-neutral kind (Stock Adjustment, SA rev 5). */
export function plCost(kind: string, costDeltaBase: string): string {
  return PL_NEUTRAL_KINDS.includes(kind) ? "0" : costDeltaBase;
}

/** Running Profit/Loss per entry in chronological order: `sum(saleAmounts) - sum(costDeltas)` accumulated; `-0` shows `0.00`. */
export function cumulativePl(entries: PlEntry[]): string[] {
  let running = new D(0);
  return entries.map((entry) => {
    const sales = entry.saleAmounts.reduce((total, value) => total.plus(value), new D(0));
    const cost = entry.costDeltas.reduce((total, value) => total.plus(value), new D(0));
    running = running.plus(sales).minus(cost);
    return running.isZero() ? "0.00" : running.toFixed(2);
  });
}

// ---------- currency conversion (SA rev 2) ----------

/** Selling Rates read from master before the report transaction (`MasterApi.currencyRates`); `company` null = every stock is rate 1. */
export type FxRates = { company: string | null; rates: ReadonlyMap<string, string> };
export const NO_FX: FxRates = { company: null, rates: new Map() };
/** Called once per statement result with the stock currency codes that had no rate (the route logs it once per request). */
export type RateMissing = (codes: string[]) => void;

function fxCte(fx: FxRates): Prisma.Sql {
  return Prisma.sql`fx AS (SELECT f."code", f."rate" FROM unnest(${[...fx.rates.keys()]}::text[], ${[...fx.rates.values()]}::numeric[]) AS f("code", "rate"))`;
}
const reportGaps = (rows: { rate_gap: string | null }[], onMissing?: RateMissing) => {
  const codes = [...new Set(rows.flatMap((row) => (row.rate_gap ? row.rate_gap.split(",") : [])))].sort();
  if (codes.length > 0) onMissing?.(codes);
};

// ---------- shared SQL ----------

/**
 * CTEs `sa` .. `sd` (per ACTIVE stock: weights, card unit, basis, own quantity) and `v` (one row per card: `item_key`, `is_pcs`,
 * `pl_price` = Price list, `no_cost` = every ACTIVE stock has unit cost 0). `stockFilter` is a condition on the stock alias `s` that selects the cards.
 * Window sums see the whole card because the filter selects whole cards (`card_key IN (...)` / `card_key = ...`).
 */
function valuationCtes(stockFilter: Prisma.Sql, fx: FxRates): Prisma.Sql {
  return Prisma.sql`
  ${fxCte(fx)},
  sa AS (
    SELECT s."card_key", s."item_key", s."price_unit", s."sale_price", s."unit_cost_base", s."pcs", s."weight_ct",
      CASE WHEN ${fx.company}::text IS NULL OR s."currency_code" = ${fx.company}::text THEN 1::numeric ELSE fx."rate" END AS "fx_rate",
      s."currency_code" AS "cur",
      s."on_hand_pcs" + s."reserved_pcs" AS "bp", s."on_hand_weight_ct" + s."reserved_weight_ct" AS "bw",
      sum(s."on_hand_pcs" + s."reserved_pcs") OVER (PARTITION BY s."card_key") AS "cbp",
      sum(s."on_hand_weight_ct" + s."reserved_weight_ct") OVER (PARTITION BY s."card_key") AS "cbw"
    FROM "inventory"."stock" s LEFT JOIN fx ON fx."code" = s."currency_code" WHERE s."status" = 'ACTIVE' AND ${stockFilter}
  ),
  sb AS (
    SELECT sa.*, CASE WHEN "cbp" = 0 AND "cbw" = 0 THEN "pcs" ELSE "bp" END AS "wp", CASE WHEN "cbp" = 0 AND "cbw" = 0 THEN "weight_ct" ELSE "bw" END AS "ww" FROM sa
  ),
  sc AS (
    SELECT sb.*, COALESCE(bool_and("price_unit" = 'PER_PCS') FILTER (WHERE "wp" > 0 OR "ww" > 0) OVER (PARTITION BY "card_key"), false) AS "is_pcs" FROM sb
  ),
  sd AS (
    SELECT sc.*, CASE WHEN "is_pcs" THEN "wp"::numeric ELSE "ww" END AS "basis", CASE WHEN "price_unit" = 'PER_CT' THEN "ww" ELSE "wp"::numeric END AS "own" FROM sc
  ),
  v AS (
    SELECT "card_key", min("item_key") AS "item_key", bool_or("is_pcs") AS "is_pcs", NOT bool_or("unit_cost_base" > 0) AS "no_cost",
      CASE WHEN bool_or("sale_price" > 0 AND "basis" > 0 AND "fx_rate" IS NULL) THEN NULL
        ELSE sum("sale_price" * "fx_rate" * "own") FILTER (WHERE "sale_price" > 0 AND "basis" > 0) / NULLIF(sum("basis") FILTER (WHERE "sale_price" > 0 AND "basis" > 0), 0) END AS "pl_price",
      string_agg(DISTINCT "cur", ',' ORDER BY "cur") FILTER (WHERE "sale_price" > 0 AND "basis" > 0 AND "fx_rate" IS NULL) AS "rate_gap"
    FROM sd GROUP BY "card_key"
  )`;
}

/**
 * LATERAL probe (alias `ls`) of the latest applied Invoice line of the stone (`sale_line_item_key_idx`), converted to the unit
 * selected by `isPcs` and the company currency. Shared by Stock Value (per card) and Aging Stock (per Stock ID, aging-stock
 * ADR-0061 D6). The `needed` test sits INSIDE the subquery so PostgreSQL skips the probe (one-time filter) for every row that has
 * a Price list. A latest line that cannot be converted (zero quantity) yields a NULL price: the row is NONE. The three arguments
 * are static SQL fragments over column names (never user text).
 */
export function lastSaleJoin(needed: string, itemKey: string, isPcs: string): Prisma.Sql {
  return Prisma.raw(`
  LEFT JOIN LATERAL (
    SELECT sa2."id" AS "sale_id", sa2."doc_no", to_char(sa2."doc_date", 'YYYY-MM-DD') AS "doc_date",
      CASE WHEN sl."price_unit" = CASE WHEN ${isPcs} THEN 'PER_PCS' ELSE 'PER_CT' END THEN sl."unit_price"
        WHEN ${isPcs} THEN CASE WHEN sl."pcs" > 0 THEN sl."unit_price" * sl."weight_ct" / sl."pcs" END
        ELSE CASE WHEN sl."weight_ct" > 0 THEN sl."unit_price" * sl."pcs" / sl."weight_ct" END
      END * COALESCE(sa2."exchange_rate", 1) AS "price"
    FROM "inventory"."sale_line" sl JOIN "inventory"."sale" sa2 ON sa2."id" = sl."sale_id"
    WHERE ${needed} AND ${itemKey} IS NOT NULL AND sl."item_key" = ${itemKey}
      AND sa2."status" = 'APPROVED' AND sa2."deleted_at" IS NULL AND NOT sa2."provisional"
    ORDER BY sa2."doc_date" DESC, sa2."created_at" DESC, sl."position" DESC
    LIMIT 1
  ) ls ON true`);
}

/** Stock Value's card probe: skipped when the card has a Price list. */
const LAST_SALE_JOIN = lastSaleJoin('v."pl_price" IS NULL', 'v."item_key"', 'v."is_pcs"');

/** Static expression fragments over column names (never user text). */
const raw = (text: string) => Prisma.raw(text);
const basisOf = (isPcs: string, pcs: string, weight: string) => `(CASE WHEN ${isPcs} THEN ${pcs}::numeric ELSE ${weight}::numeric END)`;
/** Column names of one place's memo and reserve channel (static fragments). */
type Channel = { moPcs: string; moW: string; moCost: string; rsPcs: string; rsW: string; rsVal: string; npBasis: string };
/** stock-value rev 6 D-R6-2: the reserved part at the Reserve price, the part without a price at the card price (see `reservedValue`). */
const reservedValueOf = (price: string, c: Channel) => `round(COALESCE(${c.rsVal}, 0) + COALESCE(${price} * ${c.npBasis}, 0), 2)`;
/**
 * stock-value rev 4 A-2 + rev 6 D-R6-2: in-hand basis at price + what is still out on memo at cost + what is still reserved at the Reserve
 * price (see `valueAmount`, the pure mirror).
 */
const amountOf = (price: string, basis: string, c: Channel) =>
  `(CASE WHEN ${price} IS NOT NULL THEN round(${price} * ${basis}, 2) + round(COALESCE(${c.moCost}, 0), 2) + ${reservedValueOf(price, c)}
    WHEN ${basis} + COALESCE(${c.npBasis}, 0) = 0 AND (COALESCE(${c.moPcs}, 0) <> 0 OR COALESCE(${c.moW}, 0) <> 0 OR COALESCE(${c.rsPcs}, 0) <> 0 OR COALESCE(${c.rsW}, 0) <> 0)
      THEN round(COALESCE(${c.moCost}, 0), 2) + round(COALESCE(${c.rsVal}, 0), 2) END)`;
/** The channel of a row whose columns carry the prefix (`""` for the list / header CTE, `run_` / `close_` / `open_` in the detail). */
const channel = (prefix: string, isPcs: string): Channel => ({
  moPcs: `"${prefix}mo_pcs"`, moW: `"${prefix}mo_w"`, moCost: `"${prefix}mo_cost"`, rsPcs: `"${prefix}rs_pcs"`, rsW: `"${prefix}rs_w"`, rsVal: `"${prefix}rs_val"`,
  npBasis: basisOf(isPcs, `"${prefix}rs_np_pcs"`, `"${prefix}rs_np_w"`),
});
const qualified = (alias: string, c: Channel): Channel => Object.fromEntries(Object.entries(c).map(([key, value]) => [key, key === "npBasis" ? value : `${alias}.${value}`])) as Channel;

/**
 * SA rev 3 D-R3-4, CURRENT mode (no Start / Due): CTEs `sl` (Sale amounts per card and Sale), `pdoc` (net cost per card and document, a
 * zero-net document is dropped exactly like the detail) and `plc` (cumulative Profit/Loss per card) over the cards of `g`. One
 * aggregate pass, no per-card statement. Written with a leading comma after the `g` CTE.
 */
function currentPlCtes(): Prisma.Sql {
  return Prisma.sql`${saleAmountsCte(Prisma.sql`s."card_key" IN (SELECT "card_key" FROM g)`)},
  pdoc AS (
    SELECT s."card_key", m."document_type", m."document_id", sum(CASE WHEN m."kind" = ANY(${[...PL_NEUTRAL_KINDS]}::text[]) THEN 0 ELSE m."cost_delta_base" END) AS "cost"
    FROM "inventory"."stock" s JOIN "inventory"."stock_movement" m ON m."stock_uuid" = s."id"
    WHERE s."card_key" IN (SELECT "card_key" FROM g) AND m."kind" = ANY(${[...MOVEMENT_KINDS]}::text[])
    GROUP BY s."card_key", m."document_type", m."document_id"
    HAVING sum(m."pcs_delta") <> 0 OR sum(m."weight_delta") <> 0
  ),
  plc AS (
    SELECT p."card_key", COALESCE(sum(sl."amount"), 0) - sum(p."cost") AS "pl"
    FROM pdoc p LEFT JOIN sl ON p."document_type" = 'sale' AND sl."card_key" = p."card_key" AND sl."sale_id" = p."document_id"
    GROUP BY p."card_key"
  )`;
}

/**
 * CTEs `valued` and `calc` over the cards of `g`: price, source, last-sale reference, balance value, cumulative Profit/Loss (list and
 * header). `ranged`: `g` already carries `pl` (summed up to Due); else `plc` (CURRENT) is joined.
 */
const calcCtes = (ranged: boolean) => Prisma.sql`
  valued AS (
    SELECT g."card_key", g."bal_pcs", g."bal_w", g."newest_id", g."vendor_count", v."is_pcs", v."no_cost", v."rate_gap", g."mo_pcs", g."mo_w", g."mo_cost",
      g."rs_pcs", g."rs_w", g."rs_val", g."rs_np_pcs", g."rs_np_w",
      ${ranged ? Prisma.sql`g."pl"` : Prisma.sql`COALESCE(plc."pl", 0)`} AS "pl",
      COALESCE(v."pl_price", ls."price") AS "price",
      CASE WHEN v."pl_price" IS NOT NULL THEN 'PRICE_LIST' WHEN ls."price" IS NOT NULL THEN 'LAST_SALE' ELSE 'NONE' END AS "source",
      ls."sale_id", ls."doc_no" AS "ref_no", ls."doc_date" AS "ref_date",
      CASE WHEN v."is_pcs" THEN g."bal_pcs"::numeric ELSE g."bal_w" END AS "basis"
    FROM g JOIN v ON v."card_key" = g."card_key" ${ranged ? Prisma.empty : Prisma.sql`LEFT JOIN plc ON plc."card_key" = g."card_key"`} ${LAST_SALE_JOIN}
  ),
  calc AS (
    SELECT valued.*, ${raw(amountOf('"price"', '"basis"', channel("", '"is_pcs"')))} AS "amount", ${raw(reservedValueOf('"price"', channel("", '"is_pcs"')))} AS "rs_value",
      "pl" AS "profit_loss" FROM valued
  )`;

const VALUE_COLUMNS = Prisma.sql`
  g."is_pcs", round(g."price", 4)::text AS "price_t", g."source", g."sale_id", g."ref_no", g."ref_date", g."amount"::text AS "amount_t", g."profit_loss"::text AS "profit_loss_t",
  COALESCE(g."mo_pcs", 0)::int AS "mo_pcs", COALESCE(g."mo_w", 0)::text AS "mo_w", round(COALESCE(g."mo_cost", 0), 2)::text AS "mo_cost",
  COALESCE(g."rs_pcs", 0)::int AS "rs_pcs", COALESCE(g."rs_w", 0)::text AS "rs_w", g."rs_value"::text AS "rs_value"`;

type ValueFields = { is_pcs: boolean; price_t: string | null; source: PriceSource; sale_id: string | null; ref_no: string | null; ref_date: string | null; amount_t: string | null; profit_loss_t: string | null };
type MemoFields = { mo_pcs: number; mo_w: string; mo_cost: string; rs_pcs: number; rs_w: string; rs_value: string };
const memoOutOf = (row: Partial<MemoFields>): MemoOutFields & ReservedFields => ({
  memoOutPcs: row.mo_pcs ?? 0, memoOutWeightCt: w3(row.mo_w), memoOutCost: m2(row.mo_cost ?? "0")!,
  reservedPcs: row.rs_pcs ?? 0, reservedWeightCt: w3(row.rs_w), reservedValue: m2(row.rs_value ?? "0")!,
});

const m2 = (value: string | null | undefined) => (value === null || value === undefined ? null : new Decimal(value).toFixed(2));
const p4 = (value: string | null | undefined) => (value === null || value === undefined ? null : new Decimal(value).toFixed(4));

function valuationOf(row: Omit<ValueFields, "profit_loss_t">): Valuation {
  const source: PriceSource = row.price_t === null ? "NONE" : row.source;
  return {
    unit: row.is_pcs ? "PCS" : "CT", price: p4(row.price_t), priceSource: source, priceSourceLabel: SOURCE_LABEL[source],
    priceRef: source === "LAST_SALE" && row.sale_id && row.ref_no !== null && row.ref_date ? { docType: "sale", docId: row.sale_id, docNo: row.ref_no, docDate: row.ref_date } : null,
  };
}

// ---------- list ----------

type ValueListRow = ListRow & ValueFields & MemoFields & {
  t_pcs: number; t_w: string; t_amount: string; t_pl: string; priced: number; unpriced: number; no_cost: number; gap_codes: string | null;
  t_mo_pcs: number; t_mo_w: string; t_mo_cost: string; t_rs_pcs: number; t_rs_w: string; t_rs_value: string;
};

const VALUE_ORDER = { price: '"price"', amount: '"amount"', profitLoss: '"profit_loss"' } as const;

/** Enumerated ORDER BY: the value sorts put missing values last in both directions; the others are Stock Card's keys. */
export function valueOrderBy(sort: ValueListSort, dir: Dir): Prisma.Sql {
  if (sort === "price" || sort === "amount" || sort === "profitLoss") {
    return Prisma.raw(`g.${VALUE_ORDER[sort]} ${DIRECTION[dir]} NULLS LAST, ${ITEM_EXPR}, n."location", n."lot", g."card_key"`);
  }
  const [first, ...rest] = LIST_ORDER[sort];
  return Prisma.raw(`${first} ${DIRECTION[dir]}, ${rest.join(", ")}`);
}

export async function readValueCards(client: Client, params: ValueCardsParams, fx: FxRates = NO_FX, onMissing?: RateMissing): Promise<ValueCardsPage> {
  const offset = (params.page - 1) * params.pageSize;
  const { sql: grouped, ranged } = groupedCardsSql(params, VALUE_VIEW);
  // One statement: cards + balance (`g`, Stock Card's), valuation of those cards (`v`), probe for cards without a Price list,
  // totals over the whole set (`t`) and the page (lateral). The page alias `g` shadows the CTE only inside the lateral.
  const rows = await client.$queryRaw<ValueListRow[]>(Prisma.sql`
    WITH ${grouped}${ranged ? Prisma.empty : currentPlCtes()},
    ${valuationCtes(Prisma.sql`s."card_key" IN (SELECT "card_key" FROM g)`, fx)},
    ${calcCtes(ranged)},
    t AS (
      SELECT count(*)::int AS "total", COALESCE(sum("bal_pcs"), 0)::int AS "t_pcs", COALESCE(sum("bal_w"), 0)::text AS "t_w",
        COALESCE(sum("amount"), 0)::text AS "t_amount", COALESCE(sum("profit_loss"), 0)::text AS "t_pl", count("amount")::int AS "priced",
        (count(*) FILTER (WHERE "price" IS NULL))::int AS "unpriced",
        (count(*) FILTER (WHERE "no_cost" AND ("bal_pcs" <> 0 OR "bal_w" <> 0 OR "mo_pcs" <> 0 OR "mo_w" <> 0 OR "rs_pcs" <> 0 OR "rs_w" <> 0)))::int AS "no_cost",
        COALESCE(sum("mo_pcs"), 0)::int AS "t_mo_pcs", COALESCE(sum("mo_w"), 0)::text AS "t_mo_w", COALESCE(sum(round("mo_cost", 2)), 0)::text AS "t_mo_cost",
        COALESCE(sum("rs_pcs"), 0)::int AS "t_rs_pcs", COALESCE(sum("rs_w"), 0)::text AS "t_rs_w", COALESCE(sum("rs_value"), 0)::text AS "t_rs_value",
        string_agg(DISTINCT "rate_gap", ',') FILTER (WHERE "rate_gap" IS NOT NULL) AS "gap_codes"
      FROM calc
    )
    SELECT t.*, p.*
    FROM t LEFT JOIN LATERAL (
      SELECT ${CARD_COLUMNS}, ${VALUE_COLUMNS}
      FROM calc g JOIN "inventory"."stock" n ON n."id" = g."newest_id"
      ORDER BY ${valueOrderBy(params.sort, params.dir)}
      LIMIT ${params.pageSize} OFFSET ${offset}
    ) p ON true`);
  const head = rows[0];
  reportGaps([{ rate_gap: head?.gap_codes ?? null }], onMissing);
  const items = rows.filter((row): row is ValueListRow & { card_key: string } => row.card_key !== null).map((row): ValueRow => ({
    ...mapCard(row), ...valuationOf(row), ...memoOutOf(row), amount: m2(row.amount_t), profitLoss: m2(row.profit_loss_t),
  }));
  return {
    items, total: head?.total ?? 0, page: params.page, pageSize: params.pageSize, mode: ranged ? "RANGE" : "CURRENT", asOf: params.to ?? null,
    totals: {
      balancePcs: head?.t_pcs ?? 0, balanceWeightCt: w3(head?.t_w), amount: m2(head?.t_amount ?? "0")!, profitLoss: m2(head?.t_pl ?? "0")!,
      pricedCards: head?.priced ?? 0, unpricedCards: head?.unpriced ?? 0, noCostCards: head?.no_cost ?? 0,
      ...memoOutOf({ mo_pcs: head?.t_mo_pcs, mo_w: head?.t_mo_w, mo_cost: head?.t_mo_cost, rs_pcs: head?.t_rs_pcs, rs_w: head?.t_rs_w, rs_value: head?.t_rs_value }),
    },
  };
}

// ---------- header ----------

export async function readValueHeader(client: Client, cardKey: string, fx: FxRates = NO_FX, onMissing?: RateMissing): Promise<ValueHeader> {
  const [row] = await client.$queryRaw<(ListRow & ValueFields & MemoFields & { card_key: string; rate_gap: string | null })[]>(Prisma.sql`
    WITH ${headerGroupSql(cardKey, VALUE_VIEW)}${currentPlCtes()},
    ${valuationCtes(Prisma.sql`s."card_key" = ${cardKey}`, fx)},
    ${calcCtes(false)}
    SELECT ${CARD_COLUMNS}, ${VALUE_COLUMNS}, g."rate_gap"
    FROM calc g JOIN "inventory"."stock" n ON n."id" = g."newest_id"`);
  if (!row) throw new AppError(404, "STOCK_VALUE_NOT_FOUND");
  reportGaps([row], onMissing);
  const { balancePcs, balanceWeightCt, ...rest } = mapCard(row);
  return { ...rest, currentBalancePcs: balancePcs, currentBalanceWeightCt: balanceWeightCt, ...valuationOf(row), ...memoOutOf(row), currentAmount: m2(row.amount_t), currentProfitLoss: m2(row.profit_loss_t) };
}

// ---------- transactions ----------

type ValueTxnRow = TxnRow & { amount_t: string | null; profit_loss_t: string | null };

/** Detail ORDER BY: Stock Card's keys plus `profitLoss` (missing values last in both directions; ties chronological). */
export function valueTxnOrderBy(sort: ValueTransactionSort, dir: Dir): Prisma.Sql {
  if (sort === "profitLoss") return Prisma.raw(`"profit_loss" ${DIRECTION[dir]} NULLS LAST, "doc_date", "first_at", "document_id", "document_type", "stock_id"`);
  return txnOrderBy(sort, dir);
}

/**
 * Two statements, to run in one REPEATABLE READ READ ONLY transaction by the caller:
 * (A) Stock Card's statement A + the card's valuation (exact price, cost, unit, source, last-sale reference) + the opening and
 *     closing balances valued in SQL (existence, entry counts, totals);
 * (B) the page rows with the TRUE running balance; `amount` / `profit_loss` are computed in SQL from the exact price and cost of (A)
 *     bound as parameters, so the page can be sorted by `profitLoss` and every row keeps its own value.
 */
export async function readValueTransactions(client: Client, cardKey: string, params: ValueTransactionsParams, fx: FxRates = NO_FX, onMissing?: RateMissing): Promise<ValueTransactionsPage> {
  const pattern = params.q ? likePattern(params.q) : null;
  const start = params.from ?? null;
  const due = params.to ?? null;
  const entries = entriesSql(Prisma.sql`s."card_key" = ${cardKey}`, pattern, VALUE_VIEW);
  const filter = entryFilter(start, due, pattern);
  const closing = basisOf('x."is_pcs"', 'x."bal_pcs"', 'x."bal_w"');
  const opening = basisOf('x."is_pcs"', 'x."opening_pcs"', 'x."opening_w"');

  const [stats] = await client.$queryRaw<(Omit<ValueFields, "profit_loss_t"> & {
    card_exists: boolean; entries: number; movements: number; total: number; opening_pcs: number; opening_w: string;
    in_pcs: number; in_w: string; out_pcs: number; out_w: string; bal_pcs: number; bal_w: string;
    price_exact: string | null; open_amount: string | null; open_pl: string | null; close_pl: string | null; rate_gap: string | null;
  })[]>(Prisma.sql`
    WITH ${entries},
    ${valuationCtes(Prisma.sql`s."card_key" = ${cardKey}`, fx)},
    st AS (SELECT ${transactionStatsColumns(cardKey, start, due, filter)}),
    vl AS (
      SELECT v."is_pcs", v."rate_gap", COALESCE(v."pl_price", ls."price") AS "price",
        CASE WHEN v."pl_price" IS NOT NULL THEN 'PRICE_LIST' WHEN ls."price" IS NOT NULL THEN 'LAST_SALE' ELSE 'NONE' END AS "source",
        ls."sale_id", ls."doc_no" AS "ref_no", ls."doc_date" AS "ref_date"
      FROM v ${LAST_SALE_JOIN}
    ),
    -- stock-value rev 4 A-2: what is still out on memo at Due (close) and before Start (open), with its cost.
    mo AS (
      SELECT COALESCE(sum("mo_pcs") FILTER (WHERE ${due}::date IS NULL OR "doc_date" <= ${due}::date), 0) AS "close_mo_pcs",
        COALESCE(sum("mo_w") FILTER (WHERE ${due}::date IS NULL OR "doc_date" <= ${due}::date), 0) AS "close_mo_w",
        COALESCE(sum("mo_cost") FILTER (WHERE ${due}::date IS NULL OR "doc_date" <= ${due}::date), 0) AS "close_mo_cost",
        COALESCE(sum("mo_pcs") FILTER (WHERE ${start}::date IS NOT NULL AND "doc_date" < ${start}::date), 0) AS "open_mo_pcs",
        COALESCE(sum("mo_w") FILTER (WHERE ${start}::date IS NOT NULL AND "doc_date" < ${start}::date), 0) AS "open_mo_w",
        COALESCE(sum("mo_cost") FILTER (WHERE ${start}::date IS NOT NULL AND "doc_date" < ${start}::date), 0) AS "open_mo_cost",
        ${Prisma.join(["rs_pcs", "rs_w", "rs_val", "rs_np_pcs", "rs_np_w"].flatMap((name) => [
          Prisma.sql`COALESCE(sum(${raw(`"${name}"`)}) FILTER (WHERE ${due}::date IS NULL OR "doc_date" <= ${due}::date), 0) AS ${raw(`"close_${name}"`)}`,
          Prisma.sql`COALESCE(sum(${raw(`"${name}"`)}) FILTER (WHERE ${start}::date IS NOT NULL AND "doc_date" < ${start}::date), 0) AS ${raw(`"open_${name}"`)}`,
        ]), ",\n        ")}
      FROM dated
    ),
    x AS (SELECT st.*, vl.*, mo.* FROM st LEFT JOIN vl ON true CROSS JOIN mo)
    SELECT x."card_exists", x."entries", x."movements", x."total", x."opening_pcs", x."opening_w", x."in_pcs", x."in_w", x."out_pcs", x."out_w", x."bal_pcs", x."bal_w",
      COALESCE(x."is_pcs", false) AS "is_pcs", round(x."price", 4)::text AS "price_t", x."price"::text AS "price_exact", COALESCE(x."source", 'NONE') AS "source",
      x."sale_id", x."ref_no", x."ref_date", x."rate_gap",
      ${raw(amountOf('x."price"', closing, qualified("x", channel("close_", 'x."is_pcs"'))))}::text AS "amount_t",
      ${raw(amountOf('x."price"', opening, qualified("x", channel("open_", 'x."is_pcs"'))))}::text AS "open_amount",
      (SELECT COALESCE(sum("pl_delta"), 0)::text FROM dated WHERE ${start}::date IS NOT NULL AND "doc_date" < ${start}::date) AS "open_pl",
      (SELECT COALESCE(sum("pl_delta"), 0)::text FROM dated WHERE (${due}::date IS NULL OR "doc_date" <= ${due}::date)) AS "close_pl"
    FROM x`);
  if (!stats?.card_exists) throw new AppError(404, "STOCK_VALUE_NOT_FOUND");
  if (stats.entries > CARD_MAX_ENTRIES || stats.movements > CARD_MAX_MOVEMENTS) {
    throw new AppError(422, "STOCK_VALUE_TOO_LARGE", { entries: stats.entries, movements: stats.movements, limit: CARD_MAX_ENTRIES });
  }
  reportGaps([stats], onMissing);
  const valuation = valuationOf(stats);

  const offset = (params.page - 1) * params.pageSize;
  const rows = stats.total === 0 || offset >= stats.total ? [] : await client.$queryRaw<ValueTxnRow[]>(Prisma.sql`
    WITH ${entries},
    ordered AS (
      SELECT dated.*, sum("pcs") OVER w AS "bal_pcs", sum("weight") OVER w AS "bal_w", sum("pl_delta") OVER w AS "pl",
        sum("mo_pcs") OVER w AS "run_mo_pcs", sum("mo_w") OVER w AS "run_mo_w", sum("mo_cost") OVER w AS "run_mo_cost",
        sum("rs_pcs") OVER w AS "run_rs_pcs", sum("rs_w") OVER w AS "run_rs_w", sum("rs_val") OVER w AS "run_rs_val",
        sum("rs_np_pcs") OVER w AS "run_rs_np_pcs", sum("rs_np_w") OVER w AS "run_rs_np_w"
      FROM dated
      WINDOW w AS (ORDER BY "doc_date", "first_at", "document_id", "document_type", "stock_id" ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
    ),
    pv AS (SELECT ${stats.price_exact}::numeric AS "price", ${stats.is_pcs}::boolean AS "is_pcs"),
    valued AS (
      SELECT o.*, ${raw(amountOf('pv."price"', basisOf('pv."is_pcs"', 'o."bal_pcs"', 'o."bal_w"'), qualified("o", channel("run_", 'pv."is_pcs"'))))} AS "amount",
        o."pl" AS "profit_loss"
      FROM ordered o CROSS JOIN pv
    )
    SELECT "document_type", "document_id", "doc_no", to_char("doc_date", 'YYYY-MM-DD') AS "doc_date", "stock_id", "stock_count", "account_id", "account_name",
      "pcs", "weight"::text AS "weight", "bal_pcs"::int AS "bal_pcs", "bal_w"::text AS "bal_w", "amount"::text AS "amount_t", "profit_loss"::text AS "profit_loss_t"
    FROM valued
    WHERE ${filter}
    ORDER BY ${valueTxnOrderBy(params.sort, params.dir)}
    LIMIT ${params.pageSize} OFFSET ${offset}`);

  return {
    items: rows.map((row): ValueTxn => ({ ...mapTxn(row), price: valuation.price, priceSource: valuation.priceSource, amount: m2(row.amount_t), profitLoss: m2(row.profit_loss_t) })),
    total: stats.total, page: params.page, pageSize: params.pageSize,
    opening: { pcs: stats.opening_pcs, weightCt: w3(stats.opening_w), amount: m2(stats.open_amount), profitLoss: m2(stats.open_pl) },
    totals: {
      inPcs: stats.in_pcs, inWeightCt: w3(stats.in_w), outPcs: stats.out_pcs, outWeightCt: w3(stats.out_w), balancePcs: stats.bal_pcs, balanceWeightCt: w3(stats.bal_w),
      amount: m2(stats.amount_t), profitLoss: m2(stats.close_pl),
    },
    valuation,
  };
}
