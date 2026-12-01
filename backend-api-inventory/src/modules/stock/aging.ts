import { Decimal, Prisma, type Client } from "../../platform/db";
import { DIRECTION, ITEM_EXPR, likePattern, locationFilter, stockMatch, w3, type Dir, type StoneAttrs } from "./card";
import { lastSaleJoin, type Money, type PriceRef, type PriceSource, type UnitPrice } from "./value";

/**
 * Aging Stock read function (aging-stock SA rev 1, ADR-0061 D2/D6/D7/D8; api-contract.md "Rules"). Read-only SQL over
 * `inventory.stock` (and `sale` / `sale_line` for the Last sale price): one row per ACTIVE own Stock ID with a book balance
 * (on hand + reserved, pieces > 0 or weight > 0). The report module owns routes, schemas, the shared guard and the transaction
 * wrapper; this component owns the SQL.
 *
 * - Aging: `agingDays = greatest(0, asOf - aging_start_date)`, `asOf = (now() AT TIME ZONE 'Asia/Bangkok')::date`, both computed by
 *   PostgreSQL in the same statement. The start is stored by the stock writers (ADR-0061 D3).
 * - Price per Stock ID: `sale_price > 0` -> PRICE_LIST; else the latest approved Sale line of the same stone (`item_key`, the
 *   Stock Value probe `lastSaleJoin`) converted to the stock's own unit -> LAST_SALE; else NONE. `amount = round(price x basis, 2)`
 *   with basis = balance weight (PER_CT) or pieces (PER_PCS), in PostgreSQL numeric (half away from zero).
 * - Statement budget: ONE statement per call, independent of the number of rows. For every sort except `amount` the page
 *   (<= 50 rows) is cut first and the probe runs only for its rows without a Price list; for `amount` the latest line of every
 *   distinct unpriced stone of the filtered set is read once, set-based (DISTINCT ON, same rules as the probe), and converted per
 *   row. Report transactions run with JIT off (PF-AG-03: JIT compilation alone cost ~2.3 s).
 * - No user text enters SQL: sort / dir come from enumerations; `q`, `location` and dates are bound parameters.
 */
export const AGING_PAGE_SIZES = [10, 25, 50] as const;
export const AGING_MAX_PAGE = 200;

export type AgingSort = "aging" | "stockId" | "loadDate" | "loadNo" | "account" | "stoneCode" | "balancePcs" | "balanceWeightCt" | "amount";
export const AGING_SORTS: readonly AgingSort[] = ["aging", "stockId", "loadDate", "loadNo", "account", "stoneCode", "balancePcs", "balanceWeightCt", "amount"];
export type AgingStartKind = "LOAD" | "TRANSFER" | "MERGE_SPLIT";
export type AgingParams = { q?: string; location?: string; from?: string; to?: string; sort: AgingSort; dir: Dir; page: number; pageSize: number };

export type AgingRow = StoneAttrs & {
  stockUuid: string; stockId: string; loadId: string; loadDate: string; loadNo: string; account: string; location: string; lot: string;
  agingStartDate: string; agingStartKind: AgingStartKind; agingRestarted: boolean; agingDays: number;
  balancePcs: number; balanceWeightCt: string; priceUnit: "CT" | "PCS";
  price: UnitPrice | null; priceSource: PriceSource; priceRef: PriceRef | null; amount: Money | null;
};
export type AgingPage = { items: AgingRow[]; total: number; page: number; pageSize: number; asOf: string };

/** Static SQL fragments over column names of the stock alias `s` (never user text). */
const ITEM = ITEM_EXPR.replaceAll('n."', 's."');
const ORDER_KEY: Record<Exclude<AgingSort, "aging" | "amount">, string> = {
  stockId: 's."stock_id"', loadDate: 's."ref_doc_date"', loadNo: 's."ref_doc_no"', account: 's."vendor_name_snapshot"', stoneCode: ITEM,
  balancePcs: 's."bal_p"', balanceWeightCt: 's."bal_w"',
};

/**
 * Enumerated ORDER BY over stock alias `s` (computed `amount` for that sort), always followed by `stock_id ASC`. `aging` orders
 * by the start date reversed (desc aging = oldest start first); `amount` puts missing values last in both directions.
 */
export function agingOrderBy(sort: AgingSort, dir: Dir): string {
  if (sort === "aging") return `s."aging_start_date" ${DIRECTION[dir === "desc" ? "asc" : "desc"]}, s."stock_id" ASC`;
  if (sort === "amount") return `s."amount" ${DIRECTION[dir]} NULLS LAST, s."stock_id" ASC`;
  if (sort === "stockId") return `s."stock_id" ${DIRECTION[dir]}`;
  return `${ORDER_KEY[sort]} ${DIRECTION[dir]}, s."stock_id" ASC`;
}

/** Row predicate (ADR-0061 D2) and the filters (D7) over stock alias `s`; every value is bound. */
export function agingFilter(params: Pick<AgingParams, "q" | "location" | "from" | "to">): Prisma.Sql {
  const pattern = params.q ? likePattern(params.q) : null;
  return Prisma.sql`s."status" = 'ACTIVE' AND (s."on_hand_pcs" + s."reserved_pcs" > 0 OR s."on_hand_weight_ct" + s."reserved_weight_ct" > 0)
    ${locationFilter(params.location)}
    ${pattern ? Prisma.sql`AND (${stockMatch(pattern)} OR s."ref_doc_no" ILIKE ${pattern})` : Prisma.empty}
    ${params.from ? Prisma.sql`AND s."ref_doc_date" >= ${params.from}::date` : Prisma.empty}
    ${params.to ? Prisma.sql`AND s."ref_doc_date" <= ${params.to}::date` : Prisma.empty}`;
}

/** Columns of one stock row (alias `s`) the response needs, plus its book balance. */
const ROW_COLUMNS = `s."id", s."stock_id", s."load_id", s."ref_doc_date", s."ref_doc_no", s."vendor_name_snapshot", s."location", s."lot", s."stone_code",
  s."stone", s."shape", s."size", s."color", s."clarity", s."cutting", s."quality", s."aging_start_date", s."aging_start_kind", s."price_unit", s."sale_price",
  s."item_key", s."on_hand_pcs" + s."reserved_pcs" AS "bal_p", s."on_hand_weight_ct" + s."reserved_weight_ct" AS "bal_w"`;
const IS_PCS = `(p."price_unit" = 'PER_PCS')`;
const PRICE = `CASE WHEN p."sale_price" > 0 THEN p."sale_price" ELSE ls."price" END`;
const SOURCE = `CASE WHEN p."sale_price" > 0 THEN 'PRICE_LIST' WHEN ls."price" IS NOT NULL THEN 'LAST_SALE' ELSE 'NONE' END`;
const BASIS = `CASE WHEN ${IS_PCS} THEN p."bal_p"::numeric ELSE p."bal_w" END`;
/** `p` (rows) + `ls` (probe) -> priced rows. */
const PRICED = `p.*, ${PRICE} AS "price", ${SOURCE} AS "source", ls."sale_id", ls."doc_no" AS "ref_no", ls."doc_date" AS "ref_date",
  CASE WHEN (${PRICE}) IS NOT NULL THEN round((${PRICE}) * (${BASIS}), 2) END AS "amount"`;
const OUTPUT = `s."id"::text AS "stock_uuid", s."stock_id", s."load_id"::text AS "load_id", to_char(s."ref_doc_date", 'YYYY-MM-DD') AS "load_date", s."ref_doc_no",
  s."vendor_name_snapshot", s."location", s."lot", s."stone_code" AS "stoneCode", s."stone", s."shape", s."size", s."color", s."clarity", s."cutting", s."quality",
  to_char(s."aging_start_date", 'YYYY-MM-DD') AS "aging_start_date", s."aging_start_kind", s."aging_days", s."bal_p"::int AS "bal_p", s."bal_w"::text AS "bal_w",
  s."price_unit", round(s."price", 4)::text AS "price_t", s."source", s."sale_id"::text AS "sale_id", s."ref_no", s."ref_date", s."amount"::text AS "amount_t"`;

type AgingDbRow = StoneAttrs & {
  total: number; as_of: string; stock_uuid: string | null; stock_id: string; load_id: string; load_date: string; ref_doc_no: string; vendor_name_snapshot: string;
  location: string; lot: string; aging_start_date: string; aging_start_kind: AgingStartKind; aging_days: number; bal_p: number; bal_w: string; price_unit: string;
  price_t: string | null; source: PriceSource; sale_id: string | null; ref_no: string | null; ref_date: string | null; amount_t: string | null;
};

const m2 = (value: string | null) => (value === null ? null : new Decimal(value).toFixed(2));
const p4 = (value: string | null) => (value === null ? null : new Decimal(value).toFixed(4));

export function mapAgingRow(row: AgingDbRow & { stock_uuid: string }): AgingRow {
  const source: PriceSource = row.price_t === null ? "NONE" : row.source;
  return {
    stockUuid: row.stock_uuid, stockId: row.stock_id, loadId: row.load_id, loadDate: row.load_date, loadNo: row.ref_doc_no, account: row.vendor_name_snapshot ?? "",
    location: row.location, lot: row.lot, stoneCode: row.stoneCode, stone: row.stone, shape: row.shape, size: row.size, color: row.color, clarity: row.clarity,
    cutting: row.cutting, quality: row.quality,
    agingStartDate: row.aging_start_date, agingStartKind: row.aging_start_kind, agingRestarted: row.aging_start_kind !== "LOAD", agingDays: Math.max(0, row.aging_days),
    balancePcs: row.bal_p, balanceWeightCt: w3(row.bal_w), priceUnit: row.price_unit === "PER_PCS" ? "PCS" : "CT",
    price: p4(row.price_t), priceSource: source,
    priceRef: source === "LAST_SALE" && row.sale_id && row.ref_no !== null && row.ref_date ? { docType: "sale", docId: row.sale_id, docNo: row.ref_no, docDate: row.ref_date } : null,
    amount: m2(row.amount_t),
  };
}

const AS_OF = Prisma.raw(`(now() AT TIME ZONE 'Asia/Bangkok')::date`);

/**
 * The one statement of `GET /aging-stock/rows`. `t` carries the exact total and `asOf` (so a page beyond the end still reports
 * both); the page is a LATERAL ordered by `rn` (row_number over the same enumerated order).
 */
export function agingRowsSql(params: AgingParams): Prisma.Sql {
  const offset = (params.page - 1) * params.pageSize;
  const filter = agingFilter(params);
  const order = agingOrderBy(params.sort, params.dir);
  if (params.sort === "amount") {
    // Every filtered row is valued (the sort needs it) over NARROW rows; one latest Sale line per distinct unpriced stone (kl);
    // only the page's rows (<= 50) are joined back to `stock` for their display columns (PF-AG-03).
    return Prisma.sql`
    WITH f AS MATERIALIZED (
      SELECT s."id", s."stock_id", s."item_key", s."price_unit", s."sale_price", s."on_hand_pcs" + s."reserved_pcs" AS "bal_p",
        s."on_hand_weight_ct" + s."reserved_weight_ct" AS "bal_w"
      FROM "inventory"."stock" s WHERE ${filter}
    ),
    kl AS MATERIALIZED (
      SELECT DISTINCT ON (sl."item_key") sl."item_key", sl."price_unit" AS "line_unit", sl."unit_price", sl."pcs", sl."weight_ct", COALESCE(sa2."exchange_rate", 1) AS "rate",
        sa2."id" AS "sale_id", sa2."doc_no", to_char(sa2."doc_date", 'YYYY-MM-DD') AS "doc_date"
      FROM "inventory"."sale_line" sl JOIN "inventory"."sale" sa2 ON sa2."id" = sl."sale_id"
      WHERE sl."item_key" IN (SELECT f."item_key" FROM f WHERE NOT (f."sale_price" > 0) AND f."item_key" IS NOT NULL)
        AND sa2."status" = 'APPROVED' AND sa2."deleted_at" IS NULL AND NOT sa2."provisional"
      ORDER BY sl."item_key", sa2."doc_date" DESC, sa2."created_at" DESC, sl."position" DESC
    ),
    ls AS (
      SELECT p."id", kl."sale_id", kl."doc_no", kl."doc_date",
        CASE WHEN kl."line_unit" = p."price_unit" THEN kl."unit_price"
          WHEN ${Prisma.raw(IS_PCS)} THEN CASE WHEN kl."pcs" > 0 THEN kl."unit_price" * kl."weight_ct" / kl."pcs" END
          ELSE CASE WHEN kl."weight_ct" > 0 THEN kl."unit_price" * kl."pcs" / kl."weight_ct" END
        END * kl."rate" AS "price"
      FROM f p JOIN kl ON kl."item_key" = p."item_key" WHERE NOT (p."sale_price" > 0)
    ),
    c AS (
      SELECT p."id", p."stock_id", ${Prisma.raw(PRICE)} AS "price", ${Prisma.raw(SOURCE)} AS "source", ls."sale_id", ls."doc_no" AS "ref_no", ls."doc_date" AS "ref_date",
        CASE WHEN (${Prisma.raw(PRICE)}) IS NOT NULL THEN round((${Prisma.raw(PRICE)}) * (${Prisma.raw(BASIS)}), 2) END AS "amount"
      FROM f p LEFT JOIN ls ON ls."id" = p."id"
    ),
    t AS (SELECT count(*)::int AS "total", to_char(${AS_OF}, 'YYYY-MM-DD') AS "as_of" FROM f)
    SELECT t."total", t."as_of", pg.*
    FROM t LEFT JOIN LATERAL (
      SELECT ${Prisma.raw(OUTPUT)}, s."rn"
      FROM (
        SELECT r.*, x."price", x."source", x."sale_id", x."ref_no", x."ref_date", x."amount", (${AS_OF} - r."aging_start_date") AS "aging_days", x."rn"
        FROM (
          SELECT s.*, row_number() OVER (ORDER BY ${Prisma.raw(order)}) AS "rn"
          FROM c s ORDER BY ${Prisma.raw(order)} LIMIT ${params.pageSize} OFFSET ${offset}
        ) x
        JOIN (SELECT ${Prisma.raw(ROW_COLUMNS)} FROM "inventory"."stock" s) r ON r."id" = x."id"
      ) s
    ) pg ON true
    ORDER BY pg."rn"`;
  }
  // Page first: count over the filter, cut the page in the enumerated order, then value only those rows.
  return Prisma.sql`
    WITH t AS (SELECT count(*)::int AS "total", to_char(${AS_OF}, 'YYYY-MM-DD') AS "as_of" FROM "inventory"."stock" s WHERE ${filter})
    SELECT t."total", t."as_of", pg.*
    FROM t LEFT JOIN LATERAL (
      SELECT ${Prisma.raw(OUTPUT)}, s."rn"
      FROM (
        SELECT ${Prisma.raw(PRICED)}, (${AS_OF} - p."aging_start_date") AS "aging_days"
        FROM (
          SELECT s.*, row_number() OVER (ORDER BY ${Prisma.raw(order)}) AS "rn"
          FROM (SELECT ${Prisma.raw(ROW_COLUMNS)} FROM "inventory"."stock" s WHERE ${filter}) s
          ORDER BY ${Prisma.raw(order)} LIMIT ${params.pageSize} OFFSET ${offset}
        ) p ${lastSaleJoin('NOT (p."sale_price" > 0)', 'p."item_key"', IS_PCS)}
      ) s
    ) pg ON true
    ORDER BY pg."rn"`;
}

export async function readAgingRows(client: Client, params: AgingParams): Promise<AgingPage> {
  const rows = await client.$queryRaw<AgingDbRow[]>(agingRowsSql(params));
  const head = rows[0];
  return {
    items: rows.filter((row): row is AgingDbRow & { stock_uuid: string } => row.stock_uuid !== null).map(mapAgingRow),
    total: head?.total ?? 0, page: params.page, pageSize: params.pageSize, asOf: head?.as_of ?? "",
  };
}
