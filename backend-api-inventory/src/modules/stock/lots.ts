import { AppError, validationError } from "../../platform/errors";
import type { Client } from "../../platform/db";
import { Prisma } from "../../platform/db";
import { locationScopeSql, type LocationScope } from "./location-scope";

/**
 * Own stock lot reads for api-master (lot-based-stock SA rev 1 / ADR-0055 D3/D7, api-contract "Inventory internal").
 * A lot group = the open stocks (ACTIVE, on-hand > 0) sharing the generated `stock.lot_key` (Revision 2, SA-LOT-R2-01/03:
 * every item detail EXCEPT price, empty lot included; OS+id only for a stock with a cer no.). Cost never leaves inventory;
 * the picker shows the quantity-weighted average Sale Price (SA-LOT-R2-05). The Stock ID never reaches the browser
 * (master keeps it server-side, owner Q-LOT-10).
 * - `resolveOwnLotKeys`: SA-LOT-R2-08, a stored `OS…` key (a stock that may now sit in a merged group) → the stock's
 *   current `lot_key`; one batched PK statement, none when no `OS` key is given.
 * - `lotsAvailablePage`: one row per group for `fromStock.lots`; ONE statement (matching keys + aggregate in CTEs) on
 *   `stock_lot_open_idx`. A group is listed when ANY of its open stocks matches q / dates; quantities always cover the
 *   whole group. Order (newest ref date DESC, lot_key DESC), keyset cursor `base64url(YYYY-MM-DD|lotKey)`.
 * - `lotCandidates`: the open stocks of ≤ 200 groups in FIFO order (ref date ASC, Stock ID ASC), no lock (master
 *   allocates, then the unchanged hold PUT re-checks under inventory's lock). > 500 stocks in one group → 422
 *   STOCK_LOT_TOO_LARGE. Each output group carries `currentLotKey` (the resolved key; rows = that group). ≤ 2 statements.
 */
export const LOT_KEY = /^(ML|OL)[0-9a-f]{32}$|^(MS|OS)[0-9a-f-]{36}$/;
export const OWN_LOT_KEY = /^OL[0-9a-f]{32}$|^OS[0-9a-f-]{36}$/;
export const LOT_GROUP_MAX = 500;
export const LOT_KEYS_MAX = 200;
/** ≤ 2,000 candidate stocks per call (the per-apply bound, D6), so the response stays ≤ ~300 KiB. */
export const LOT_CANDIDATES_MAX = 2_000;

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (character) => `\\${character}`);

/** Opaque keyset cursor shared with master: base64url(`YYYY-MM-DD|lotKey`); invalid → 422 VALIDATION_ERROR `cursor invalid` (inventory envelope). */
export function decodeLotCursor(value: string): { date: string; lotKey: string } {
  const invalid = () => validationError([{ path: "cursor", code: "invalid" }]);
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(value)) throw invalid();
  const match = /^(\d{4}-\d{2}-\d{2})\|(.+)$/.exec(Buffer.from(value, "base64url").toString("utf8"));
  // INV-20261121-002 H3: a calendar date (Date.parse accepts 2026-02-31, PostgreSQL's ::date does not).
  if (!match || Number.isNaN(Date.parse(match[1])) || new Date(`${match[1]}T00:00:00Z`).toISOString().slice(0, 10) !== match[1] || !LOT_KEY.test(match[2])) throw invalid();
  return { date: match[1], lotKey: match[2] };
}
export function encodeLotCursor(date: string, lotKey: string): string {
  return Buffer.from(`${date}|${lotKey}`, "utf8").toString("base64url");
}

export type LotFilters = { q?: string; from?: string; to?: string; location?: string; locations?: readonly string[]; cursor?: string; limit: number };

type GroupRow = {
  lot_key: string; lot: string; stone_code: string; stone: string; shape: string; size: string; color: string; clarity: string; cutting: string;
  quality: string; cer_type: string; cer_no: string; location: string; item_note: string; price_unit: string; currency_code: string;
  load_id: string; ref_doc_no: string; ref_doc_date: string; ref_count: number; on_hand_pcs: number; on_hand_weight_ct: string; d: string;
  /** Σ sale_price·q and Σ q over priced open rows (q = weight for PER_CT, pcs for PER_PCS), SA-LOT-R2-05. */
  sale_num: string | null; sale_den: string | null;
  /** Tester list 2026-12 #2: the stock photos (file ids, ≤ 5) of the lot's latest stock that has any. */
  photo_ids?: string[] | null;
};

/** api-contract `LotGroupRow` of our stock: bucket = on-hand, no price / cost / vendor (master merges vendor-free rows). */
export function lotGroupRow(row: GroupRow) {
  const merged = row.lot_key.startsWith("OL");
  return {
    lotKey: row.lot_key,
    source: "OWN_STOCK" as const,
    lot: row.lot,
    merged,
    stoneCode: row.stone_code, stone: row.stone, shape: row.shape, size: row.size, color: row.color, clarity: row.clarity,
    cutting: row.cutting, quality: row.quality, cerType: row.cer_type, cerNo: merged ? "" : row.cer_no,
    location: row.location,
    itemNote: row.item_note,
    ref: { type: "LOAD" as const, id: row.load_id, docNo: row.ref_doc_no, docDate: row.ref_doc_date },
    refCount: Number(row.ref_count),
    pendingPcs: Number(row.on_hand_pcs),
    pendingWeightCt: new Prisma.Decimal(row.on_hand_weight_ct).toFixed(3),
    priceUnit: row.price_unit as "PER_CT" | "PER_PCS",
    unitPrice: null, netUnitPrice: null, amount: null,
    currency: null, vendor: null,
    // ADR-0058 D7 / SA-LOT-R2-05: the group's quantity-weighted average Sale Price (company currency per price unit) so Sale From
    // Stock can prefill its editable unit price (prefill only; cost and allocation stay per Stock ID); no cost, no vendor.
    ...ownSalePricing(row.price_unit, row.sale_num, row.sale_den, row.on_hand_pcs, row.on_hand_weight_ct),
    // Tester list 2026-12 #2: documents that pick the lot reference these stock photos (no copy).
    photoIds: row.photo_ids ?? [],
  };
}
export type OwnLotGroupRow = ReturnType<typeof lotGroupRow>;

/**
 * SA-LOT-R2-05 (Q-LOT-22): `salePrice` = round2_half_up(Σ sale_price·q / Σ q) over the priced open rows (`num` / `den` from SQL),
 * `0.00` when none is priced; `saleAmount` = round2_half_up(salePrice × the group's available in the price unit).
 */
export function ownSalePricing(priceUnit: string, num: string | null, den: string | null, onHandPcs: number | string, onHandWeightCt: string) {
  const denominator = new Prisma.Decimal(den ?? 0);
  const price = denominator.gt(0) ? new Prisma.Decimal(num ?? 0).div(denominator).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP) : new Prisma.Decimal(0);
  const quantity = new Prisma.Decimal(priceUnit === "PER_CT" ? onHandWeightCt : onHandPcs);
  return { salePrice: price.toFixed(2), saleAmount: price.times(quantity).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2) };
}

/** Quantity in the price unit (weight ct for PER_CT, pcs for PER_PCS) of an open row (SQL). */
const PRICE_QTY = Prisma.sql`(CASE WHEN s."price_unit" = 'PER_CT' THEN s."on_hand_weight_ct" ELSE s."on_hand_pcs"::numeric END)`;
const PRICED = Prisma.sql`s."sale_price" > 0 AND ${PRICE_QTY} > 0`;

/** SA-LOT-R2-08: stored own keys → current group key; an `OL` key (or an unknown stock) maps to itself. ≤ 1 statement. */
/**
 * Tester list 2026-12 #2: the stock photos (≤ 5 file ids) of each own lot — the latest stock of the lot that has photos, as on the
 * From Stock picker. `OS…` keys resolve to the stock's current group. One statement; keys without photos are absent.
 */
export async function lotPhotoIds(client: Client, lotKeys: readonly string[]): Promise<Map<string, string[]>> {
  const own = [...new Set(lotKeys.filter((key) => key.startsWith("O")))].slice(0, 200);
  if (own.length === 0) return new Map();
  const resolved = await resolveOwnLotKeys(client, own);
  const current = [...new Set(resolved.values())];
  const rows = await client.$queryRaw<{ lot_key: string; photo_ids: string[] }[]>(Prisma.sql`
    SELECT k."lot_key", ARRAY(SELECT p."file_id"::text FROM "inventory"."stock_photo" p WHERE p."stock_uuid" = (
      SELECT s2."id" FROM "inventory"."stock" s2 WHERE s2."lot_key" = k."lot_key" AND EXISTS (SELECT 1 FROM "inventory"."stock_photo" q WHERE q."stock_uuid" = s2."id")
      ORDER BY s2."ref_doc_date" DESC, s2."stock_id" DESC LIMIT 1) ORDER BY p."position" LIMIT 5) AS "photo_ids"
    FROM unnest(${current}::varchar[]) AS k("lot_key")`);
  const byCurrent = new Map(rows.filter((row) => row.photo_ids.length > 0).map((row) => [row.lot_key, row.photo_ids]));
  const out = new Map<string, string[]>();
  for (const [key, currentKey] of resolved) {
    const ids = byCurrent.get(currentKey);
    if (ids) out.set(key, ids);
  }
  return out;
}

export async function resolveOwnLotKeys(client: Client, lotKeys: readonly string[]): Promise<Map<string, string>> {
  const keys = [...new Set(lotKeys)];
  const resolved = new Map(keys.map((key) => [key, key]));
  const ids = keys.flatMap((key) => (/^OS[0-9a-f-]{36}$/.test(key) ? [key.slice(2)] : []));
  if (ids.length === 0) return resolved;
  const rows = await client.$queryRaw<{ id: string; lot_key: string }[]>(Prisma.sql`
    SELECT s."id"::text AS "id", s."lot_key" FROM "inventory"."stock" s WHERE s."id" = ANY(${ids}::uuid[])`);
  for (const row of rows) resolved.set(`OS${row.id}`, row.lot_key);
  return resolved;
}

export type AdjustmentStockFilters = { location: string; q?: string; exclude: string[]; cursor?: string; limit: number };
type AdjustmentStockRow = {
  id: string; stock_id: string; lot_key: string; ref_doc_no: string; ref_doc_date: string; price_unit: string;
  on_hand_pcs: number; on_hand_weight_ct: string; stock_price: string; stone_code: string; stone: string; shape: string;
  size: string; color: string; clarity: string; cutting: string; quality: string; lot: string; location: string; cer_type: string; cer_no: string;
};
function adjustmentCursor(value: string): { date: string; stockId: string; id: string } {
  const invalid = () => validationError([{ path: "cursor", code: "invalid" }]);
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(value)) throw invalid();
  let body: Partial<{ date: string; stockId: string; id: string }>;
  try { body = JSON.parse(Buffer.from(value, "base64url").toString("utf8")); } catch { throw invalid(); }
  if (!body || typeof body.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.date) || typeof body.stockId !== "string" || typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) throw invalid();
  return { date: body.date, stockId: body.stockId, id: body.id };
}

/** Stock Adjustment picker: own ACTIVE stock at the selected location, positive on-hand, one keyset query per page. */
export async function stockAdjustmentPage(client: Client, input: AdjustmentStockFilters, scope: LocationScope = null) {
  const where: Prisma.Sql[] = [OPEN, Prisma.sql`lower(s."location") = lower(${input.location})`];
  if (scope !== null) where.push(locationScopeSql([...scope])); // ADR-0068 Phase 2
  if (input.exclude.length) where.push(Prisma.sql`NOT (s."id" = ANY(${input.exclude}::uuid[]))`);
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    where.push(Prisma.sql`(s."stock_id" ILIKE ${pattern} ESCAPE '\\' OR s."lot" ILIKE ${pattern} ESCAPE '\\' OR s."stone_code" ILIKE ${pattern} ESCAPE '\\' OR s."ref_doc_no" ILIKE ${pattern} ESCAPE '\\')`);
  }
  if (input.cursor) {
    const after = adjustmentCursor(input.cursor);
    where.push(Prisma.sql`(s."ref_doc_date", s."stock_id", s."id") > (${after.date}::date, ${after.stockId}, ${after.id}::uuid)`);
  }
  const rows = await client.$queryRaw<AdjustmentStockRow[]>(Prisma.sql`
    SELECT s."id", s."stock_id", s."lot_key", s."ref_doc_no", to_char(s."ref_doc_date", 'YYYY-MM-DD') AS "ref_doc_date", s."price_unit",
      s."on_hand_pcs", s."on_hand_weight_ct"::text AS "on_hand_weight_ct", s."stock_price"::text AS "stock_price",
      s."stone_code", s."stone", s."shape", s."size", s."color", s."clarity", s."cutting", s."quality", s."lot", s."location", s."cer_type", s."cer_no"
    FROM "inventory"."stock" s WHERE ${Prisma.join(where, " AND ")}
    ORDER BY s."ref_doc_date" ASC, s."stock_id" ASC, s."id" ASC LIMIT ${input.limit + 1}`);
  const page = rows.slice(0, input.limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => ({
      stockUuid: row.id, stockId: row.stock_id, lotKey: row.lot_key, refDocNo: row.ref_doc_no, refDocDate: row.ref_doc_date,
      priceUnit: row.price_unit as "PER_CT" | "PER_PCS", onHandPcs: row.on_hand_pcs, onHandWeightCt: new Prisma.Decimal(row.on_hand_weight_ct).toFixed(3), stockPrice: new Prisma.Decimal(row.stock_price).toFixed(2),
      attrs: { stoneCode: row.stone_code, stone: row.stone, shape: row.shape, size: row.size, color: row.color, clarity: row.clarity, cutting: row.cutting, quality: row.quality, lot: row.lot, location: row.location, cerType: row.cer_type, cerNo: row.cer_no },
    })),
    nextCursor: rows.length > input.limit && last ? Buffer.from(JSON.stringify({ date: last.ref_doc_date, stockId: last.stock_id, id: last.id })).toString("base64url") : null,
  };
}

const OPEN = Prisma.sql`s."status" = 'ACTIVE' AND (s."on_hand_pcs" > 0 OR s."on_hand_weight_ct" > 0)`;

export async function lotsAvailablePage(client: Client, input: LotFilters): Promise<OwnLotGroupRow[]> {
  const where: Prisma.Sql[] = [OPEN];
  // Location is part of the key (uniform per group), so it filters rows.
  if (input.location) where.push(Prisma.sql`lower(s."location") = lower(${input.location})`);
  if (input.locations) where.push(locationScopeSql(input.locations));
  const having: Prisma.Sql[] = [];
  if (input.q) {
    // Q-LOT-10a: Lot, Stone, Stone Code, Cer No. and source doc no.; never the Stock ID.
    const pattern = `%${escapeLike(input.q)}%`;
    having.push(Prisma.sql`bool_or(s."lot" ILIKE ${pattern} OR s."stone" ILIKE ${pattern} OR s."stone_code" ILIKE ${pattern} OR s."cer_no" ILIKE ${pattern} OR s."ref_doc_no" ILIKE ${pattern} OR s."location" ILIKE ${pattern})`);
  }
  if (input.from || input.to) {
    const from = input.from ? Prisma.sql`s."ref_doc_date" >= ${input.from}::date` : Prisma.sql`TRUE`;
    const to = input.to ? Prisma.sql`s."ref_doc_date" <= ${input.to}::date` : Prisma.sql`TRUE`;
    having.push(Prisma.sql`bool_or(${from} AND ${to})`);
  }
  if (input.cursor) {
    const after = decodeLotCursor(input.cursor);
    having.push(Prisma.sql`(max(s."ref_doc_date"), s."lot_key") < (${after.date}::date, ${after.lotKey}::varchar)`);
  }
  const rows = await client.$queryRaw<GroupRow[]>(Prisma.sql`
    WITH k AS (
      SELECT s."lot_key", max(s."ref_doc_date") AS d FROM "inventory"."stock" s
      WHERE ${Prisma.join(where, " AND ")}
      GROUP BY s."lot_key"
      ${having.length > 0 ? Prisma.sql`HAVING ${Prisma.join(having, " AND ")}` : Prisma.empty}
      ORDER BY d DESC, s."lot_key" DESC
      LIMIT ${input.limit}
    ), g AS (
      SELECT s."lot_key", sum(s."on_hand_pcs") AS on_hand_pcs, sum(s."on_hand_weight_ct") AS on_hand_weight_ct, count(DISTINCT s."load_id") AS ref_count,
        sum(s."sale_price" * ${PRICE_QTY}) FILTER (WHERE ${PRICED}) AS sale_num, sum(${PRICE_QTY}) FILTER (WHERE ${PRICED}) AS sale_den
      FROM "inventory"."stock" s WHERE s."lot_key" IN (SELECT "lot_key" FROM k) AND ${OPEN} GROUP BY s."lot_key"
    ), n AS (
      SELECT DISTINCT ON (s."lot_key") s."lot_key", s."lot", s."stone_code", s."stone", s."shape", s."size", s."color", s."clarity", s."cutting", s."quality",
        s."cer_type", s."cer_no", s."location", s."item_note", s."price_unit", s."currency_code", s."load_id", s."ref_doc_no", to_char(s."ref_doc_date", 'YYYY-MM-DD') AS "ref_doc_date"
      FROM "inventory"."stock" s WHERE s."lot_key" IN (SELECT "lot_key" FROM k) AND ${OPEN}
      ORDER BY s."lot_key", s."ref_doc_date" DESC, s."stock_id" DESC
    )
    SELECT n.*, g."ref_count"::int AS "ref_count", g."on_hand_pcs"::int AS "on_hand_pcs", g."on_hand_weight_ct"::text AS "on_hand_weight_ct", to_char(k.d, 'YYYY-MM-DD') AS d,
      g."sale_num"::text AS "sale_num", g."sale_den"::text AS "sale_den",
      ARRAY(SELECT p."file_id"::text FROM "inventory"."stock_photo" p WHERE p."stock_uuid" = (
        SELECT s2."id" FROM "inventory"."stock" s2 WHERE s2."lot_key" = k."lot_key" AND EXISTS (SELECT 1 FROM "inventory"."stock_photo" q WHERE q."stock_uuid" = s2."id")
        ORDER BY s2."ref_doc_date" DESC, s2."stock_id" DESC LIMIT 1) ORDER BY p."position" LIMIT 5) AS "photo_ids"
    FROM k JOIN g ON g."lot_key" = k."lot_key" JOIN n ON n."lot_key" = k."lot_key"
    ORDER BY k.d DESC, k."lot_key" DESC`);
  return rows.map(lotGroupRow);
}

type CandidateRow = { lot_key: string; id: string; stock_id: string; ref_doc_date: string; on_hand_pcs: number; on_hand_weight_ct: string; load_syncing: boolean; n: number };

/**
 * FIFO candidates of ≤ 200 own lots (no lock); a group above 500 stocks → 422 STOCK_LOT_TOO_LARGE {lotKey, limit}. A stored `OS…` key
 * resolves to its stock's current group (SA-LOT-R2-08): the output keeps the input `lotKey`, adds `currentLotKey` and lists the
 * current group's rows. Two input keys of one group return the same rows (master refuses that with `duplicate_lot`).
 * INV-20261209-001: `heldIds` (stocks the edited document holds) are listed even with 0 on hand, so master can add the
 * document's own holds back; other callers still see only open stocks.
 */
export async function lotCandidates(client: Client, lotKeys: readonly string[], heldIds: readonly string[] = []) {
  if (lotKeys.length === 0) return { groups: [] };
  const resolved = await resolveOwnLotKeys(client, lotKeys);
  const current = [...new Set(resolved.values())];
  const rows = await client.$queryRaw<CandidateRow[]>(Prisma.sql`
    SELECT x.* FROM (
      SELECT s."lot_key", s."id", s."stock_id", to_char(s."ref_doc_date", 'YYYY-MM-DD') AS "ref_doc_date", s."on_hand_pcs", s."on_hand_weight_ct"::text AS "on_hand_weight_ct",
        (l."sync_state" = 'SYNCING') AS "load_syncing",
        row_number() OVER (PARTITION BY s."lot_key" ORDER BY s."ref_doc_date", s."stock_id")::int AS n
      FROM "inventory"."stock" s JOIN "inventory"."load_to_stock" l ON l."id" = s."load_id"
      WHERE s."lot_key" = ANY(${current}::varchar[])
        AND s."status" = 'ACTIVE' AND (s."on_hand_pcs" > 0 OR s."on_hand_weight_ct" > 0 OR s."id" = ANY(${[...heldIds]}::uuid[]))
    ) x WHERE x.n <= ${LOT_GROUP_MAX + 1}
    ORDER BY x."lot_key", x.n
    LIMIT ${LOT_CANDIDATES_MAX + 1}`);
  const tooLarge = rows.find((row) => row.n > LOT_GROUP_MAX);
  if (tooLarge) throw new AppError(422, "STOCK_LOT_TOO_LARGE", { lotKey: tooLarge.lot_key, limit: LOT_GROUP_MAX });
  if (rows.length > LOT_CANDIDATES_MAX) throw new AppError(422, "STOCK_LOT_TOO_LARGE", { limit: LOT_CANDIDATES_MAX });
  const groups = new Map<string, { stockUuid: string; stockId: string; refDocDate: string; onHandPcs: number; onHandWeightCt: string; loadSyncing: boolean }[]>();
  for (const key of current) groups.set(key, []);
  for (const row of rows) {
    groups.get(row.lot_key)?.push({
      stockUuid: row.id, stockId: row.stock_id, refDocDate: row.ref_doc_date, onHandPcs: row.on_hand_pcs,
      onHandWeightCt: new Prisma.Decimal(row.on_hand_weight_ct).toFixed(3), loadSyncing: row.load_syncing,
    });
  }
  return {
    groups: lotKeys.map((lotKey) => {
      const currentLotKey = resolved.get(lotKey) ?? lotKey;
      return { lotKey, currentLotKey, rows: groups.get(currentLotKey) ?? [] };
    }),
  };
}

// ---------- Stock Transfer Location From Stock picker (ADR-0060 D11) ----------

export type TransferStockFilters = { q?: string; location?: string; exclude: readonly string[]; cursor?: string; limit: number };

/** Opaque keyset cursor of the transfer picker: base64url(`YYYY-MM-DD|stockId`); invalid → 422 VALIDATION_ERROR `cursor invalid`. */
export function decodeStockCursor(value: string): { date: string; stockId: string } {
  const invalid = () => validationError([{ path: "cursor", code: "invalid" }]);
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(value)) throw invalid();
  const match = /^(\d{4}-\d{2}-\d{2})\|([A-Za-z0-9-]{1,10})$/.exec(Buffer.from(value, "base64url").toString("utf8"));
  if (!match || Number.isNaN(Date.parse(match[1])) || new Date(`${match[1]}T00:00:00Z`).toISOString().slice(0, 10) !== match[1]) throw invalid();
  return { date: match[1], stockId: match[2] };
}
export function encodeStockCursor(date: string, stockId: string): string {
  return Buffer.from(`${date}|${stockId}`, "utf8").toString("base64url");
}

type TransferStockRow = {
  id: string; stock_id: string; lot_key: string; ref_doc_no: string; ref_doc_date: string; location: string; price_unit: string; stock_price: string; currency_code: string;
  on_hand_pcs: number; on_hand_weight_ct: string; stone_code: string; stone: string; shape: string; size: string; color: string; clarity: string; cutting: string;
  quality: string; lot: string; cer_type: string; cer_no: string;
};

/**
 * One page of our own open stocks (ACTIVE, on hand > 0) at any location for Stock Transfer Location: one row per Stock ID (own lot
 * = one stock, ADR-0055), oldest ref date first (ref date, Stock ID), keyset ≤ 50, ONE statement on `stock_picker_idx`. `q`
 * matches Stock ID, lot, stone code, the Load number or location; `exclude` drops the lots already on the document. No cost or vendor.
 */
export async function transferStockPage(client: Client, input: TransferStockFilters, scope: LocationScope = null) {
  const where: Prisma.Sql[] = [OPEN];
  if (scope !== null) where.push(locationScopeSql([...scope])); // ADR-0068 Phase 2: the From side only
  if (input.location) where.push(Prisma.sql`upper(btrim(s."location")) = upper(btrim(${input.location}))`);
  if (input.exclude.length > 0) where.push(Prisma.sql`s."id" <> ALL(${[...input.exclude]}::uuid[])`);
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    where.push(Prisma.sql`(s."stock_id" ILIKE ${pattern} OR s."lot" ILIKE ${pattern} OR s."stone_code" ILIKE ${pattern} OR s."ref_doc_no" ILIKE ${pattern} OR s."location" ILIKE ${pattern})`);
  }
  if (input.cursor) {
    const after = decodeStockCursor(input.cursor);
    where.push(Prisma.sql`(s."ref_doc_date", s."stock_id") > (${after.date}::date, ${after.stockId}::varchar)`);
  }
  const rows = await client.$queryRaw<TransferStockRow[]>(Prisma.sql`
    SELECT s."id", s."stock_id", s."lot_key", s."ref_doc_no", to_char(s."ref_doc_date", 'YYYY-MM-DD') AS "ref_doc_date", s."location", s."price_unit",
      s."stock_price"::text AS "stock_price", s."currency_code", s."on_hand_pcs", s."on_hand_weight_ct"::text AS "on_hand_weight_ct", s."stone_code", s."stone", s."shape",
      s."size", s."color", s."clarity", s."cutting", s."quality", s."lot", s."cer_type", s."cer_no"
    FROM "inventory"."stock" s
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY s."ref_doc_date", s."stock_id"
    LIMIT ${input.limit + 1}`);
  const page = rows.slice(0, input.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => ({
      stockUuid: row.id, stockId: row.stock_id, lotKey: row.lot_key, refDocNo: row.ref_doc_no, refDocDate: row.ref_doc_date, location: row.location,
      priceUnit: row.price_unit as "PER_CT" | "PER_PCS", stockPrice: new Prisma.Decimal(row.stock_price).toFixed(2), currency: row.currency_code,
      onHandPcs: Number(row.on_hand_pcs), onHandWeightCt: new Prisma.Decimal(row.on_hand_weight_ct).toFixed(3),
      attrs: {
        stoneCode: row.stone_code, stone: row.stone, shape: row.shape, size: row.size, color: row.color, clarity: row.clarity, cutting: row.cutting,
        quality: row.quality, lot: row.lot, location: row.location, cerType: row.cer_type, cerNo: row.cer_no,
      },
    })),
    nextCursor: rows.length > input.limit && last ? encodeStockCursor(last.ref_doc_date, last.stock_id) : null,
  };
}
