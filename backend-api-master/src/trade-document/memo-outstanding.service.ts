import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { partnerException } from "../common/errors";
import { EXPORT_ROWS_MAX, exportOf, exportPage, exportTooLarge } from "../common/report-export";
import { escapeLike, isStatementTimeout, type Tx } from "../common/persistence";
import { prisma } from "../database/prisma-client";
import { fromDbDate, toDbDate } from "../document-setup/document-setup.service";
import { Prisma } from "../generated/prisma/client";
import { documentErrors } from "./document-errors";
import { memoReceiveErrors } from "./memo-receive.service";
import type {
  MemoOutstandingCustomerFilters,
  MemoOutstandingCustomerItemsInput,
  MemoOutstandingCustomerListInput,
  MemoOutstandingCustomerExportInput,
  MemoOutstandingCustomerSortKey,
  MemoOutstandingExportInput,
  PurchaseOutstandingExportInput,
  MemoOutstandingFilters,
  MemoOutstandingItemsInput,
  MemoOutstandingListInput,
  MemoOutstandingSortKey,
  PurchaseOutstandingListInput,
  PurchaseOutstandingSortKey,
} from "./memo-outstanding.schemas";

const Decimal = Prisma.Decimal;
type Dec = Prisma.Decimal;
type Num = Dec | string | number | bigint;

/** Asia/Bangkok has no daylight saving: UTC+7 all year. */
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;
export const MEMO_OUTSTANDING_VENDOR_OPTIONS_MAX = 1_000;
const APPROVED = "APPROVED";

/** Today's calendar date in Asia/Bangkok as YYYY-MM-DD (SA-MOV-07). */
export function bangkokToday(now: Date): string {
  return new Date(now.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Open value of one item (SA-MOV-06): line_amount × (reserved + pending basis) ÷ received basis, basis = weight for
 * PER_CT and pcs for PER_PCS; a zero received basis uses net_unit_price × open quantity. PostgreSQL `round(numeric, 2)`
 * rounds half away from zero, which is half-up for these non-negative amounts.
 */
const OPEN_VALUE = Prisma.sql`round(CASE WHEN s.price_unit = 'PER_CT' THEN
    CASE WHEN s.received_weight_ct = 0 THEN s.net_unit_price * (s.reserved_weight_ct + s.pending_weight_ct)
      ELSE s.line_amount * (s.reserved_weight_ct + s.pending_weight_ct) / s.received_weight_ct END
  ELSE
    CASE WHEN s.received_pcs = 0 THEN s.net_unit_price * (s.reserved_pcs + s.pending_pcs)
      ELSE s.line_amount * (s.reserved_pcs + s.pending_pcs) / s.received_pcs END
  END, 2)`;

/**
 * SA-MOV-04: a document is listed while any of its items has Reserve or Outstanding above 0. INV-20261029-004: applied
 * as an `EXISTS` before grouping (not `HAVING bool_or(…)` after it), so settled history is pruned through the partial
 * index `memo_stock_open_idx` (same predicate) and only open documents are joined and aggregated.
 */
const HAS_OPEN_ITEM = Prisma.sql`EXISTS (SELECT 1 FROM "partner"."memo_stock" o WHERE o.memo_receive_id = r.id
  AND (o.pending_pcs > 0 OR o.pending_weight_ct > 0 OR o.reserved_pcs > 0 OR o.reserved_weight_ct > 0))`;

/**
 * INV-20261029-004: report aggregations read all qualifying item history. Keep a finite report-specific budget
 * separate from the ordinary 2.5 s READ_TX used by interactive list queries.
 */
export const REPORT_STATEMENT_TIMEOUT_MS = 15_000;
const REPORT_READ_TX = {
  timeout: 16_000,
  maxWait: 2_000,
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
} as const;
/** Keep report sorts/aggregates in memory without changing PostgreSQL's database-wide work_mem default. */
export const REPORT_WORK_MEM_MB = 16;
const reportLogger = new Logger("MemoOutstanding");
/**
 * INV-20261113-001 Part A: a statement over the report budget is a retryable `503 PARTNER_UNAVAILABLE` (as the
 * INV-20261029-004 resolution states), never a 500 carrying the raw Prisma / PostgreSQL message.
 */
async function reportRead<T>(run: (tx: Tx) => Promise<T>, options: { disableNestedLoop?: boolean } = {}): Promise<T> {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${REPORT_STATEMENT_TIMEOUT_MS}`);
      await tx.$executeRawUnsafe(`SET LOCAL work_mem = '${REPORT_WORK_MEM_MB}MB'`);
      if (options.disableNestedLoop) await tx.$executeRawUnsafe("SET LOCAL enable_nestloop = off");
      return run(tx);
    }, REPORT_READ_TX);
  } catch (error) {
    if (!isStatementTimeout(error)) throw error;
    reportLogger.warn({ event: "memo_outstanding.report_timeout", timeoutMs: REPORT_STATEMENT_TIMEOUT_MS });
    throw partnerException("PARTNER_UNAVAILABLE", HttpStatus.SERVICE_UNAVAILABLE);
  }
}

/**
 * Page rows carry `count(*) OVER ()` (the total of the filtered, pruned documents), so a list is one statement. Only a
 * page past the end returns no row to read it from; then the pruned count runs once in the same transaction.
 */
type Counted = { total: Num };
async function pagedTotal(tx: Tx, rows: Counted[], docs: Prisma.Sql, page: number): Promise<number> {
  if (rows.length > 0) return Number(rows[0].total);
  if (page === 1) return 0;
  const counted = await tx.$queryRaw<{ total: Num }[]>(Prisma.sql`WITH docs AS (${docs}) SELECT count(*)::bigint AS total FROM docs`);
  return Number(counted[0]?.total ?? 0);
}

/**
 * export-print BE-EP-004: the item reads of an export take an internal LIMIT (`EXPORT_ROWS_MAX + 1`); the page reads pass none
 * (their ids are already bounded to 25 by the schema).
 */
const itemBound = (bound: number | undefined) => (bound === undefined ? Prisma.empty : Prisma.sql` LIMIT ${bound}`);

/** Document sums of every item (Q-MOV-02/09: the document row is always the sum of its items). */
const DOC_SUMS = Prisma.sql`
  sum(s.received_pcs)::bigint AS memo_pcs, sum(s.received_weight_ct) AS memo_wt,
  sum(s.returned_pcs)::bigint AS return_pcs, sum(s.returned_weight_ct) AS return_wt,
  sum(s.sold_pcs)::bigint AS sold_pcs, sum(s.sold_weight_ct) AS sold_wt,
  sum(s.reserved_pcs)::bigint AS reserve_pcs, sum(s.reserved_weight_ct) AS reserve_wt,
  sum(s.pending_pcs)::bigint AS outstanding_pcs, sum(s.pending_weight_ct) AS outstanding_wt,
  sum(${OPEN_VALUE}) AS open_value`;

/** Whitelisted ORDER BY columns of the grouped `docs` CTE (SA-MOV-05). Never built from client text. */
const SORT_COLUMNS: Record<MemoOutstandingSortKey, Prisma.Sql> = {
  docNo: Prisma.sql`doc_no`,
  dueDate: Prisma.sql`due_date`,
  vendorName: Prisma.sql`vendor_name_snapshot`,
  memoPcs: Prisma.sql`memo_pcs`,
  returnPcs: Prisma.sql`return_pcs`,
  soldPcs: Prisma.sql`sold_pcs`,
  reservePcs: Prisma.sql`reserve_pcs`,
  outstandingPcs: Prisma.sql`outstanding_pcs`,
  openValue: Prisma.sql`open_value`,
};

type BucketSums = {
  memo_pcs: Num; memo_wt: Num; return_pcs: Num; return_wt: Num; sold_pcs: Num; sold_wt: Num;
  reserve_pcs: Num; reserve_wt: Num; outstanding_pcs: Num; outstanding_wt: Num; open_value: Num;
};
type DocRow = BucketSums & {
  id: string; doc_no: string; doc_date: Date; due_date: Date; due_in_days: number;
  vendor_id: string; vendor_code_snapshot: string; vendor_name_snapshot: string; currency_code: string;
};
type ItemRow = BucketSums & {
  id: string; memo_receive_id: string; position: number; stock_id: string; lot: string; location: string;
  stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  cer_type: string; cer_no: string; item_note: string; photo_count: Num; price_unit: string; net_unit_price: Num; currency_code: string;
};
type SummaryRow = { documents: Num; overdue: Num; due_in_7_days: Num; grand_total: Num | null; company_currency: string | null };

const dec = (value: Num | null) => new Decimal((value ?? 0).toString());
const qty = (pcs: Num, weight: Num) => ({ pcs: Number(pcs), weightCt: dec(weight).toFixed(3) });
const buckets = (row: BucketSums) => ({
  memo: qty(row.memo_pcs, row.memo_wt),
  return: qty(row.return_pcs, row.return_wt),
  sold: qty(row.sold_pcs, row.sold_wt),
  reserve: qty(row.reserve_pcs, row.reserve_wt),
  outstanding: qty(row.outstanding_pcs, row.outstanding_wt),
});

/** Header filters on `memo_receive r` (SA-MOV-04): approved only, escaped ILIKE, vendor ids, doc date range. */
function receiveFilters(input: MemoOutstandingFilters): Prisma.Sql {
  const filters: Prisma.Sql[] = [Prisma.sql`r.status = ${APPROVED} AND r.deleted_at IS NULL`];
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    filters.push(Prisma.sql`(r.doc_no ILIKE ${pattern} OR r.vendor_name_snapshot ILIKE ${pattern})`);
  }
  if (input.vendorIds && input.vendorIds.length > 0) {
    const ids = [...new Set(input.vendorIds)].map((id) => Prisma.sql`${id}::uuid`);
    filters.push(Prisma.sql`r.vendor_id IN (${Prisma.join(ids)})`);
  }
  if (input.from) filters.push(Prisma.sql`r.doc_date >= ${toDbDate(input.from)}::date`);
  if (input.to) filters.push(Prisma.sql`r.doc_date <= ${toDbDate(input.to)}::date`);
  return Prisma.join(filters, " AND ");
}

// ---- Purchase Outstanding (purchase-outstanding SA-POS-01…06, ADR-0044): Memo Stock owed to the vendor ----

/** SA-POS-02: balance = received − returned − purchased (the sold part waiting for Purchase is still owed). */
const PU_BALANCE_PCS = Prisma.sql`(s.received_pcs - s.returned_pcs - s.purchased_pcs)`;
const PU_BALANCE_WT = Prisma.sql`(s.received_weight_ct - s.returned_weight_ct - s.purchased_weight_ct)`;

/** SA-POS-04: balance value = line_amount × balance basis ÷ received basis, 2 dp half-up (the SA-MOV-06 rule). */
const PU_OPEN_VALUE = Prisma.sql`round(CASE WHEN s.price_unit = 'PER_CT' THEN
    CASE WHEN s.received_weight_ct = 0 THEN s.net_unit_price * ${PU_BALANCE_WT}
      ELSE s.line_amount * ${PU_BALANCE_WT} / s.received_weight_ct END
  ELSE
    CASE WHEN s.received_pcs = 0 THEN s.net_unit_price * ${PU_BALANCE_PCS}
      ELSE s.line_amount * ${PU_BALANCE_PCS} / s.received_pcs END
  END, 2)`;

/**
 * SA-POS-03: a document is listed while any of its items has a balance above 0. INV-20261029-004: an `EXISTS` before
 * grouping through the partial index `memo_stock_balance_open_idx` (same predicate), not `HAVING` after it.
 */
const PU_HAS_BALANCE = Prisma.sql`EXISTS (SELECT 1 FROM "partner"."memo_stock" o WHERE o.memo_receive_id = r.id
  AND ((o.received_pcs - o.returned_pcs - o.purchased_pcs) > 0 OR (o.received_weight_ct - o.returned_weight_ct - o.purchased_weight_ct) > 0))`;

/** Per-item buckets of SA-POS-02; the document row sums them. */
const PU_ITEM_BUCKETS = Prisma.sql`
  s.received_pcs AS memo_pcs, s.received_weight_ct AS memo_wt,
  s.returned_pcs AS return_pcs, s.returned_weight_ct AS return_wt,
  s.purchased_pcs AS purchase_pcs, s.purchased_weight_ct AS purchase_wt,
  (s.sold_pcs - s.purchased_pcs) AS sale_pcs, (s.sold_weight_ct - s.purchased_weight_ct) AS sale_wt,
  ${PU_BALANCE_PCS} AS balance_pcs, ${PU_BALANCE_WT} AS balance_wt,
  ${PU_OPEN_VALUE} AS open_value`;
const PU_DOC_SUMS = Prisma.sql`
  sum(s.received_pcs)::bigint AS memo_pcs, sum(s.received_weight_ct) AS memo_wt,
  sum(s.returned_pcs)::bigint AS return_pcs, sum(s.returned_weight_ct) AS return_wt,
  sum(s.purchased_pcs)::bigint AS purchase_pcs, sum(s.purchased_weight_ct) AS purchase_wt,
  sum(s.sold_pcs - s.purchased_pcs)::bigint AS sale_pcs, sum(s.sold_weight_ct - s.purchased_weight_ct) AS sale_wt,
  sum(${PU_BALANCE_PCS})::bigint AS balance_pcs, sum(${PU_BALANCE_WT}) AS balance_wt,
  sum(${PU_OPEN_VALUE}) AS open_value`;

/** Whitelisted ORDER BY columns (SA-POS-05). Never built from client text. */
const PU_SORT_COLUMNS: Record<PurchaseOutstandingSortKey, Prisma.Sql> = {
  docNo: Prisma.sql`doc_no`,
  dueDate: Prisma.sql`due_date`,
  vendorName: Prisma.sql`vendor_name_snapshot`,
  memoPcs: Prisma.sql`memo_pcs`,
  returnPcs: Prisma.sql`return_pcs`,
  purchasePcs: Prisma.sql`purchase_pcs`,
  salePcs: Prisma.sql`sale_pcs`,
  balancePcs: Prisma.sql`balance_pcs`,
  openValue: Prisma.sql`open_value`,
};

type PurchaseSums = {
  memo_pcs: Num; memo_wt: Num; return_pcs: Num; return_wt: Num; purchase_pcs: Num; purchase_wt: Num;
  sale_pcs: Num; sale_wt: Num; balance_pcs: Num; balance_wt: Num; open_value: Num;
};
const purchaseBuckets = (row: PurchaseSums) => ({
  memo: qty(row.memo_pcs, row.memo_wt),
  return: qty(row.return_pcs, row.return_wt),
  purchase: qty(row.purchase_pcs, row.purchase_wt),
  sale: qty(row.sale_pcs, row.sale_wt),
  balance: qty(row.balance_pcs, row.balance_wt),
});

// ---- From Customer (memo-outstanding-customer SA-MOC-01…10, ADR-0039): approved Memo Outs and their stock lines ----

const memoOutErrors = documentErrors("MEMO_OUT", "MemoOut", "memo_out");
export const MEMO_OUTSTANDING_CUSTOMER_OPTIONS_MAX = 1_000;

/**
 * SA-MOC-02: a From Stock line of a Memo Out; lines typed by hand can't be returned and are left out. ADR-0052 D20
 * (Q-LS-P2-04): lines of our stock (own_stock_id) are From Stock lines too; items carry `source` and `location`.
 */
const STOCK_LINE = Prisma.sql`(l.memo_stock_id IS NOT NULL OR l.own_stock_id IS NOT NULL OR l.lot_key IS NOT NULL)`;

/**
 * SA-MOC-05: open value = amount × outstanding basis ÷ lent basis (weight for PER_CT, pcs for PER_PCS), 2 dp half-up, in
 * the document currency; a zero basis uses the unit price × outstanding quantity. sale SA rev 2 / ADR-0069 D4 (SQ-SL-09): Sold = the
 * quantity Sales took From Memo Out (`memo_out_line.sold_*`); Outstanding = Memo − Return − Sold.
 */
const CUSTOMER_OPEN_VALUE = Prisma.sql`round(CASE WHEN l.price_unit = 'PER_CT' THEN
    CASE WHEN l.weight_ct = 0 THEN l.unit_price * (l.weight_ct - l.returned_weight_ct - l.sold_weight_ct)
      ELSE l.amount * (l.weight_ct - l.returned_weight_ct - l.sold_weight_ct) / l.weight_ct END
  ELSE
    CASE WHEN l.pcs = 0 THEN l.unit_price * (l.pcs - l.returned_pcs - l.sold_pcs)
      ELSE l.amount * (l.pcs - l.returned_pcs - l.sold_pcs) / l.pcs END
  END, 2)`;

/** SA-MOC-05: the Sale Price after the line discount per ct or per pcs (4 dp; the page shows 2). */
const CUSTOMER_NET_PRICE = Prisma.sql`round(CASE WHEN l.price_unit = 'PER_CT'
    THEN CASE WHEN l.weight_ct = 0 THEN l.unit_price ELSE l.amount / l.weight_ct END
    ELSE CASE WHEN l.pcs = 0 THEN l.unit_price ELSE l.amount / l.pcs END END, 4)`;

/**
 * SA-MOC-03: a document is listed while any stock line still has something out. INV-20261029-004: an `EXISTS` before
 * grouping through the partial index `memo_out_line_open_idx` (same predicate), not `HAVING` after it.
 */
const CUSTOMER_LINE_OPEN = Prisma.sql`(l.returned_pcs + l.sold_pcs < l.pcs OR l.returned_weight_ct + l.sold_weight_ct < l.weight_ct)`;
const HAS_OUT_LINE = Prisma.sql`EXISTS (SELECT 1 FROM "partner"."memo_out_line" x WHERE x.memo_out_id = o.id
  AND (x.memo_stock_id IS NOT NULL OR x.own_stock_id IS NOT NULL OR x.lot_key IS NOT NULL) AND (x.returned_pcs + x.sold_pcs < x.pcs OR x.returned_weight_ct + x.sold_weight_ct < x.weight_ct))`;

const CUSTOMER_DOC_SUMS = Prisma.sql`
  sum(l.pcs)::bigint AS memo_pcs, sum(l.weight_ct) AS memo_wt,
  sum(l.returned_pcs)::bigint AS return_pcs, sum(l.returned_weight_ct) AS return_wt,
  sum(l.sold_pcs)::bigint AS sold_pcs, sum(l.sold_weight_ct) AS sold_wt,
  sum(l.pcs - l.returned_pcs - l.sold_pcs)::bigint AS outstanding_pcs, sum(l.weight_ct - l.returned_weight_ct - l.sold_weight_ct) AS outstanding_wt,
  sum(${CUSTOMER_OPEN_VALUE}) AS open_value`;

/** Whitelisted ORDER BY columns of the grouped customer `docs` CTE (SA-MOC-04). Never built from client text. */
const CUSTOMER_SORT_COLUMNS: Record<MemoOutstandingCustomerSortKey, Prisma.Sql> = {
  docNo: Prisma.sql`doc_no`,
  dueDate: Prisma.sql`due_date`,
  customerName: Prisma.sql`customer_name_snapshot`,
  memoPcs: Prisma.sql`memo_pcs`,
  returnPcs: Prisma.sql`return_pcs`,
  soldPcs: Prisma.sql`sold_pcs`,
  outstandingPcs: Prisma.sql`outstanding_pcs`,
  openValue: Prisma.sql`open_value`,
};

type CustomerSums = Omit<BucketSums, "reserve_pcs" | "reserve_wt">;
type CustomerDocRow = CustomerSums & {
  id: string; doc_no: string; doc_date: Date; due_date: Date; due_in_days: number;
  customer_id: string; customer_code_snapshot: string; customer_name_snapshot: string; currency_code: string;
};
type CustomerItemRow = CustomerSums & {
  id: string; memo_out_id: string; position: number; stock_id: string | null; lot: string; location: string; own_stock: boolean;
  stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  cer_type: string; cer_no: string; item_note: string; price_unit: string; net_unit_price: Num; currency_code: string;
};

const customerBuckets = (row: CustomerSums) => ({
  memo: qty(row.memo_pcs, row.memo_wt),
  return: qty(row.return_pcs, row.return_wt),
  sold: qty(row.sold_pcs, row.sold_wt),
  outstanding: qty(row.outstanding_pcs, row.outstanding_wt),
});

/** Header filters on `memo_out o` (SA-MOC-03): approved only, escaped ILIKE, customer ids, doc date range. */
function memoOutFilters(input: MemoOutstandingCustomerFilters): Prisma.Sql {
  const filters: Prisma.Sql[] = [Prisma.sql`o.status = ${APPROVED} AND o.deleted_at IS NULL`];
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    filters.push(Prisma.sql`(o.doc_no ILIKE ${pattern} OR o.customer_name_snapshot ILIKE ${pattern})`);
  }
  if (input.customerIds && input.customerIds.length > 0) {
    const ids = [...new Set(input.customerIds)].map((id) => Prisma.sql`${id}::uuid`);
    filters.push(Prisma.sql`o.customer_id IN (${Prisma.join(ids)})`);
  }
  if (input.from) filters.push(Prisma.sql`o.doc_date >= ${toDbDate(input.from)}::date`);
  if (input.to) filters.push(Prisma.sql`o.doc_date <= ${toDbDate(input.to)}::date`);
  return Prisma.join(filters, " AND ");
}

/**
 * memoOutstanding.* (memo-outstanding-vendor SA-MOV-01…09, ADR-0035): read-only report over approved Memo Receive
 * documents and their Memo Stock buckets. Bound parameters only; summary 1 query, list 2, items 1, options 1.
 */
@Injectable()
export class MemoOutstandingService {
  /** Injectable for tests (Bangkok date boundary). */
  clock: () => Date = () => new Date();

  /**
   * export-print SA rev 1 api-contract §4 (BE-EP-004): `memoOutstanding.vendorExport` — the page read once (page 1, size
   * limit + 1) and the items read once for the returned memos (LIMIT 5,001; more than 5,000 items -> EXPORT_TOO_LARGE).
   */
  async vendorExport(input: MemoOutstandingExportInput) {
    const { limit, ...filters } = input;
    const page = await this.vendorList({ ...filters, ...exportPage(limit) } as MemoOutstandingListInput);
    const result = exportOf(page.items, page.total, limit);
    const items = result.rows.length === 0 ? [] : (await this.vendorItems({ memoReceiveIds: result.rows.map((row) => row.memoReceiveId) }, EXPORT_ROWS_MAX + 1)).items;
    if (items.length > EXPORT_ROWS_MAX) throw exportTooLarge();
    return { ...result, items };
  }

  /** `memoOutstanding.customerExport` (BE-EP-004): as `vendorExport` over Memo Outs. */
  async customerExport(input: MemoOutstandingCustomerExportInput) {
    const { limit, ...filters } = input;
    const page = await this.customerList({ ...filters, ...exportPage(limit) } as MemoOutstandingCustomerListInput);
    const result = exportOf(page.items, page.total, limit);
    const items = result.rows.length === 0 ? [] : (await this.customerItems({ memoOutIds: result.rows.map((row) => row.memoOutId) }, EXPORT_ROWS_MAX + 1)).items;
    if (items.length > EXPORT_ROWS_MAX) throw exportTooLarge();
    return { ...result, items };
  }

  /** `purchaseOutstanding.export` (BE-EP-004): list rows + their items (api-contract §4 table). */
  async purchaseExport(input: PurchaseOutstandingExportInput) {
    const { limit, ...filters } = input;
    const page = await this.purchaseList({ ...filters, ...exportPage(limit) } as PurchaseOutstandingListInput);
    const result = exportOf(page.items, page.total, limit);
    const items = result.rows.length === 0 ? [] : (await this.purchaseItems({ memoReceiveIds: result.rows.map((row) => row.memoReceiveId) }, EXPORT_ROWS_MAX + 1)).items;
    if (items.length > EXPORT_ROWS_MAX) throw exportTooLarge();
    return { ...result, items };
  }

  async vendorSummary(input: MemoOutstandingFilters) {
    const today = toDbDate(bangkokToday(this.clock()));
    // The default report scans broad history. A hash join/seq scan measured far faster than 62k per-document index probes;
    // keep filtered requests on the original plan, where the selective filters can make those probes cheaper.
    const broadUnfiltered = !input.q && !input.vendorIds?.length && !input.from && !input.to;
    try {
      const [row] = await reportRead((tx) => broadUnfiltered
        ? tx.$queryRaw<SummaryRow[]>(Prisma.sql`
          WITH company AS MATERIALIZED (
            SELECT currency_code FROM "partner"."company_profile" WHERE id = 1
          ), docs AS MATERIALIZED (
            SELECT r.id, r.due_date, r.currency_code, r.exchange_rate
            FROM "partner"."memo_receive" r
            WHERE ${receiveFilters(input)} AND ${HAS_OPEN_ITEM}
          ), amounts AS (
            SELECT round(sum(${OPEN_VALUE} * CASE WHEN d.currency_code = c.currency_code THEN 1
              ELSE COALESCE(d.exchange_rate, 1) END), 2) AS grand_total
            FROM "partner"."memo_stock" s
            JOIN docs d ON d.id = s.memo_receive_id
            CROSS JOIN company c
          )
          SELECT count(*)::bigint AS documents,
            count(*) FILTER (WHERE d.due_date < ${today}::date)::bigint AS overdue,
            count(*) FILTER (WHERE d.due_date >= ${today}::date AND d.due_date <= ${today}::date + 7)::bigint AS due_in_7_days,
            (SELECT grand_total FROM amounts) AS grand_total,
            (SELECT currency_code FROM company) AS company_currency
          FROM docs d`)
        : tx.$queryRaw<SummaryRow[]>(Prisma.sql`
          WITH company AS (SELECT currency_code FROM "partner"."company_profile" WHERE id = 1),
          docs AS (
            SELECT r.id, r.due_date, r.currency_code, r.exchange_rate, sum(${OPEN_VALUE}) AS open_value
            FROM "partner"."memo_receive" r
            JOIN "partner"."memo_stock" s ON s.memo_receive_id = r.id
            WHERE ${receiveFilters(input)} AND ${HAS_OPEN_ITEM}
            GROUP BY r.id
          )
          SELECT count(*)::bigint AS documents,
            count(*) FILTER (WHERE d.due_date < ${today}::date)::bigint AS overdue,
            count(*) FILTER (WHERE d.due_date >= ${today}::date AND d.due_date <= ${today}::date + 7)::bigint AS due_in_7_days,
            round(sum(d.open_value * CASE WHEN d.currency_code = (SELECT currency_code FROM company) THEN 1
              ELSE COALESCE(d.exchange_rate, 1) END), 2) AS grand_total,
            (SELECT currency_code FROM company) AS company_currency
          FROM docs d`), { disableNestedLoop: broadUnfiltered });
      return {
        documents: Number(row?.documents ?? 0),
        overdue: Number(row?.overdue ?? 0),
        dueIn7Days: Number(row?.due_in_7_days ?? 0),
        grandTotal: dec(row?.grand_total ?? 0).toFixed(2),
        companyCurrency: row?.company_currency?.trim() ?? "",
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "memo_outstanding.vendor_summary");
    }
  }

  async vendorList(input: MemoOutstandingListInput) {
    const today = toDbDate(bangkokToday(this.clock()));
    const dir = input.dir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const sort = input.sort ?? "dueDate";
    const orderBy = sort === "dueDate"
      ? Prisma.sql`due_date ${dir}, doc_no ASC, id ASC`
      : Prisma.sql`${SORT_COLUMNS[sort]} ${dir}, id ASC`;
    // Due Date is the entry-page default. Select that page before reading every item for each document;
    // aggregate-based sorts keep the full docs query below because they must compare all documents.
    const docs = Prisma.sql`
      SELECT r.id, r.doc_no, r.doc_date, r.due_date, r.vendor_id, r.vendor_code_snapshot, r.vendor_name_snapshot, r.currency_code,
        ${DOC_SUMS}
      FROM "partner"."memo_receive" r
      JOIN "partner"."memo_stock" s ON s.memo_receive_id = r.id
      WHERE ${receiveFilters(input)} AND ${HAS_OPEN_ITEM}
      GROUP BY r.id`;
    const openDocs = Prisma.sql`
      SELECT r.id, r.doc_no, r.doc_date, r.due_date, r.vendor_id, r.vendor_code_snapshot, r.vendor_name_snapshot, r.currency_code
      FROM "partner"."memo_receive" r
      WHERE ${receiveFilters(input)} AND ${HAS_OPEN_ITEM}`;
    try {
      const { rows, total } = await reportRead(async (tx) => {
        const rows = sort === "dueDate"
          ? await tx.$queryRaw<(DocRow & Counted)[]>(Prisma.sql`
            WITH open_docs AS MATERIALIZED (${openDocs}),
            page AS MATERIALIZED (
              SELECT *, count(*) OVER ()::bigint AS total
              FROM open_docs
              ORDER BY due_date ${dir}, doc_no ASC, id ASC
              LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}
            ), sums AS (
              SELECT s.memo_receive_id AS id, ${DOC_SUMS}
              FROM page p
              JOIN "partner"."memo_stock" s ON s.memo_receive_id = p.id
              GROUP BY s.memo_receive_id
            )
            SELECT p.id::text AS id, p.doc_no, p.doc_date, p.due_date, (p.due_date - ${today}::date)::int AS due_in_days,
              p.vendor_id::text AS vendor_id, p.vendor_code_snapshot, p.vendor_name_snapshot, p.currency_code,
              sums.memo_pcs, sums.memo_wt, sums.return_pcs, sums.return_wt, sums.sold_pcs, sums.sold_wt,
              sums.reserve_pcs, sums.reserve_wt, sums.outstanding_pcs, sums.outstanding_wt, sums.open_value, p.total
            FROM page p JOIN sums ON sums.id = p.id
            ORDER BY p.due_date ${dir}, p.doc_no ASC, p.id ASC`)
          : await tx.$queryRaw<(DocRow & Counted)[]>(Prisma.sql`
            WITH docs AS (${docs})
            SELECT id::text AS id, doc_no, doc_date, due_date, (due_date - ${today}::date)::int AS due_in_days,
              vendor_id::text AS vendor_id, vendor_code_snapshot, vendor_name_snapshot, currency_code,
              memo_pcs, memo_wt, return_pcs, return_wt, sold_pcs, sold_wt, reserve_pcs, reserve_wt, outstanding_pcs, outstanding_wt, open_value,
              count(*) OVER ()::bigint AS total
            FROM docs
            ORDER BY ${orderBy}
            LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`);
        return { rows, total: await pagedTotal(tx, rows, docs, input.page) };
      });
      return {
        items: rows.map((row) => ({
          memoReceiveId: row.id,
          docNo: row.doc_no,
          docDate: fromDbDate(row.doc_date),
          dueDate: fromDbDate(row.due_date),
          dueInDays: Number(row.due_in_days),
          vendor: { id: row.vendor_id, code: row.vendor_code_snapshot, name: row.vendor_name_snapshot },
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...buckets(row),
        })),
        total,
        page: input.page,
        pageSize: input.pageSize,
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "memo_outstanding.vendor_list");
    }
  }

  /**
   * SA-MOV-08: every item of the given documents that are listed (approved, with an open item, SA-MOV-04), so the items
   * sum to the document row; unknown, unapproved or fully settled ids are skipped. Doc number, then line order.
   */
  async vendorItems(input: MemoOutstandingItemsInput, bound?: number) {
    const ids = [...new Set(input.memoReceiveIds)].map((id) => Prisma.sql`${id}::uuid`);
    try {
      const rows = await prisma.$queryRaw<ItemRow[]>(Prisma.sql`
        SELECT s.id::text AS id, s.memo_receive_id::text AS memo_receive_id, l.position, s.stock_id, s.lot, s.location,
          s.stone, s.shape, s.size, s.color, s.clarity, s.cutting, s.quality, s.cer_type, s.cer_no, s.item_note,
          s.received_pcs AS memo_pcs, s.received_weight_ct AS memo_wt, s.returned_pcs AS return_pcs, s.returned_weight_ct AS return_wt,
          s.sold_pcs, s.sold_weight_ct AS sold_wt, s.reserved_pcs AS reserve_pcs, s.reserved_weight_ct AS reserve_wt,
          s.pending_pcs AS outstanding_pcs, s.pending_weight_ct AS outstanding_wt,
          ${OPEN_VALUE} AS open_value, s.price_unit, s.net_unit_price, s.currency_code,
          (SELECT count(*) FROM "partner"."memo_receive_line_photo" p WHERE p.line_id = s.memo_receive_line_id)::bigint AS photo_count
        FROM "partner"."memo_stock" s
        JOIN "partner"."memo_receive" r ON r.id = s.memo_receive_id
        JOIN "partner"."memo_receive_line" l ON l.id = s.memo_receive_line_id
        WHERE r.status = ${APPROVED} AND r.deleted_at IS NULL AND r.id IN (${Prisma.join(ids)})
          AND ${HAS_OPEN_ITEM}
        ORDER BY r.doc_no ASC, r.id ASC, l.position ASC${itemBound(bound)}`);
      return {
        items: rows.map((row) => ({
          id: row.id,
          memoReceiveId: row.memo_receive_id,
          position: Number(row.position),
          stockId: row.stock_id,
          lot: row.lot,
          location: row.location as "Memo",
          stone: row.stone,
          shape: row.shape,
          size: row.size,
          color: row.color,
          clarity: row.clarity,
          cutting: row.cutting,
          quality: row.quality,
          cerType: row.cer_type,
          cerNo: row.cer_no,
          itemNote: row.item_note,
          photoCount: Number(row.photo_count),
          priceUnit: (row.price_unit === "PER_CT" ? "CTS" : "PCS") as "CTS" | "PCS",
          netUnitPrice: dec(row.net_unit_price).toFixed(4),
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...buckets(row),
        })),
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "memo_outstanding.vendor_items");
    }
  }

  /** SA-MOC-06: KPIs of the listed Memo Outs and their open value in the company currency. */
  async customerSummary(input: MemoOutstandingCustomerFilters) {
    const today = toDbDate(bangkokToday(this.clock()));
    try {
      // Fully returned lines contribute zero open value. Read only open stock lines so PostgreSQL can use
      // memo_out_line_open_idx instead of probing all historical/manual lines for every eligible document.
      const [row] = await reportRead((tx) => tx.$queryRaw<SummaryRow[]>(Prisma.sql`
        WITH company AS (SELECT currency_code FROM "partner"."company_profile" WHERE id = 1)
        SELECT count(DISTINCT o.id)::bigint AS documents,
          count(DISTINCT o.id) FILTER (WHERE o.due_date < ${today}::date)::bigint AS overdue,
          count(DISTINCT o.id) FILTER (WHERE o.due_date >= ${today}::date AND o.due_date <= ${today}::date + 7)::bigint AS due_in_7_days,
          round(sum(${CUSTOMER_OPEN_VALUE} * CASE WHEN o.currency_code = (SELECT currency_code FROM company) THEN 1
            ELSE COALESCE(o.exchange_rate, 1) END), 2) AS grand_total,
          (SELECT currency_code FROM company) AS company_currency
        FROM "partner"."memo_out" o
        JOIN "partner"."memo_out_line" l ON l.memo_out_id = o.id AND ${STOCK_LINE} AND ${CUSTOMER_LINE_OPEN}
        WHERE ${memoOutFilters(input)}`));
      return {
        documents: Number(row?.documents ?? 0),
        overdue: Number(row?.overdue ?? 0),
        dueIn7Days: Number(row?.due_in_7_days ?? 0),
        grandTotal: dec(row?.grand_total ?? 0).toFixed(2),
        companyCurrency: row?.company_currency?.trim() ?? "",
      };
    } catch (error) {
      throw memoOutErrors.map(error, "memo_outstanding.customer_summary");
    }
  }

  /** SA-MOC-03/04: listed Memo Outs with their line sums, whitelisted sort, offset paging. */
  async customerList(input: MemoOutstandingCustomerListInput) {
    const today = toDbDate(bangkokToday(this.clock()));
    const dir = input.dir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const sort = input.sort ?? "dueDate";
    const orderBy = sort === "dueDate"
      ? Prisma.sql`due_date ${dir}, doc_no ASC, id ASC`
      : Prisma.sql`${CUSTOMER_SORT_COLUMNS[sort]} ${dir}, id ASC`;
    // The entry-page default sorts by Due Date. Select those headers first, then sum all stock lines only for that page.
    const docs = Prisma.sql`
      SELECT o.id, o.doc_no, o.doc_date, o.due_date, o.customer_id, o.customer_code_snapshot, o.customer_name_snapshot, o.currency_code,
        ${CUSTOMER_DOC_SUMS}
      FROM "partner"."memo_out" o
      JOIN "partner"."memo_out_line" l ON l.memo_out_id = o.id AND ${STOCK_LINE}
      WHERE ${memoOutFilters(input)} AND ${HAS_OUT_LINE}
      GROUP BY o.id`;
    const openDocs = Prisma.sql`
      SELECT o.id, o.doc_no, o.doc_date, o.due_date, o.customer_id, o.customer_code_snapshot, o.customer_name_snapshot, o.currency_code
      FROM "partner"."memo_out" o
      WHERE ${memoOutFilters(input)} AND ${HAS_OUT_LINE}`;
    try {
      const { rows, total } = await reportRead(async (tx) => {
        const rows = sort === "dueDate"
          ? await tx.$queryRaw<(CustomerDocRow & Counted)[]>(Prisma.sql`
            WITH open_docs AS MATERIALIZED (${openDocs}),
            page AS MATERIALIZED (
              SELECT *, count(*) OVER ()::bigint AS total
              FROM open_docs
              ORDER BY due_date ${dir}, doc_no ASC, id ASC
              LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}
            ), sums AS (
              SELECT l.memo_out_id AS id, ${CUSTOMER_DOC_SUMS}
              FROM page p
              JOIN "partner"."memo_out_line" l ON l.memo_out_id = p.id AND ${STOCK_LINE}
              GROUP BY l.memo_out_id
            )
            SELECT p.id::text AS id, p.doc_no, p.doc_date, p.due_date, (p.due_date - ${today}::date)::int AS due_in_days,
              p.customer_id::text AS customer_id, p.customer_code_snapshot, p.customer_name_snapshot, p.currency_code,
              sums.memo_pcs, sums.memo_wt, sums.return_pcs, sums.return_wt, sums.sold_pcs, sums.sold_wt,
              sums.outstanding_pcs, sums.outstanding_wt, sums.open_value, p.total
            FROM page p JOIN sums ON sums.id = p.id
            ORDER BY p.due_date ${dir}, p.doc_no ASC, p.id ASC`)
          : await tx.$queryRaw<(CustomerDocRow & Counted)[]>(Prisma.sql`
            WITH docs AS (${docs})
            SELECT id::text AS id, doc_no, doc_date, due_date, (due_date - ${today}::date)::int AS due_in_days,
              customer_id::text AS customer_id, customer_code_snapshot, customer_name_snapshot, currency_code,
              memo_pcs, memo_wt, return_pcs, return_wt, sold_pcs, sold_wt, outstanding_pcs, outstanding_wt, open_value,
              count(*) OVER ()::bigint AS total
            FROM docs
            ORDER BY ${orderBy}
            LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`);
        return { rows, total: await pagedTotal(tx, rows, docs, input.page) };
      });
      return {
        items: rows.map((row) => ({
          memoOutId: row.id,
          docNo: row.doc_no,
          docDate: fromDbDate(row.doc_date),
          dueDate: fromDbDate(row.due_date),
          dueInDays: Number(row.due_in_days),
          customer: { id: row.customer_id, code: row.customer_code_snapshot, name: row.customer_name_snapshot },
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...customerBuckets(row),
        })),
        total,
        page: input.page,
        pageSize: input.pageSize,
      };
    } catch (error) {
      throw memoOutErrors.map(error, "memo_outstanding.customer_list");
    }
  }

  /**
   * SA-MOC-07: every stock line of the given listed Memo Outs (approved, with a line still out), so the lines sum to the
   * document row; unknown, unapproved or fully returned ids are skipped. Doc number, then line order.
   */
  async customerItems(input: MemoOutstandingCustomerItemsInput, bound?: number) {
    const ids = [...new Set(input.memoOutIds)].map((id) => Prisma.sql`${id}::uuid`);
    try {
      const rows = await prisma.$queryRaw<CustomerItemRow[]>(Prisma.sql`
        SELECT l.id::text AS id, l.memo_out_id::text AS memo_out_id, l.position, l.stock_id, l.lot, l.location, (l.own_stock_id IS NOT NULL OR l.lot_key LIKE 'O%') AS own_stock,
          l.stone, l.shape, l.size, l.color, l.clarity, l.cutting, l.quality, l.cer_type, l.cer_no, l.item_note,
          l.pcs AS memo_pcs, l.weight_ct AS memo_wt, l.returned_pcs AS return_pcs, l.returned_weight_ct AS return_wt,
          l.sold_pcs, l.sold_weight_ct AS sold_wt, (l.pcs - l.returned_pcs - l.sold_pcs) AS outstanding_pcs, (l.weight_ct - l.returned_weight_ct - l.sold_weight_ct) AS outstanding_wt,
          ${CUSTOMER_OPEN_VALUE} AS open_value, l.price_unit, ${CUSTOMER_NET_PRICE} AS net_unit_price, o.currency_code
        FROM "partner"."memo_out_line" l
        JOIN "partner"."memo_out" o ON o.id = l.memo_out_id
        WHERE o.status = ${APPROVED} AND o.deleted_at IS NULL AND o.id IN (${Prisma.join(ids)}) AND ${STOCK_LINE}
          AND ${HAS_OUT_LINE}
        ORDER BY o.doc_no ASC, o.id ASC, l.position ASC${itemBound(bound)}`);
      return {
        items: rows.map((row) => ({
          id: row.id,
          memoOutId: row.memo_out_id,
          position: Number(row.position),
          stockId: row.stock_id ?? "",
          lot: row.lot,
          location: row.location,
          source: (row.own_stock ? "OWN_STOCK" : "MEMO_STOCK") as "OWN_STOCK" | "MEMO_STOCK",
          stone: row.stone,
          shape: row.shape,
          size: row.size,
          color: row.color,
          clarity: row.clarity,
          cutting: row.cutting,
          quality: row.quality,
          cerType: row.cer_type,
          cerNo: row.cer_no,
          itemNote: row.item_note,
          priceUnit: (row.price_unit === "PER_CT" ? "CTS" : "PCS") as "CTS" | "PCS",
          netUnitPrice: dec(row.net_unit_price).toFixed(4),
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...customerBuckets(row),
        })),
      };
    } catch (error) {
      throw memoOutErrors.map(error, "memo_outstanding.customer_items");
    }
  }

  /** SA-MOC-08: distinct customers with approved Memo Out documents, by name, at most 1,000. */
  async customerOptions() {
    try {
      const rows = await prisma.$queryRaw<{ id: string; code: string; name: string }[]>(Prisma.sql`
        SELECT c.id::text AS id, c.code, c.name
        FROM "partner"."customer" c
        WHERE EXISTS (SELECT 1 FROM "partner"."memo_out" o WHERE o.customer_id = c.id AND o.status = ${APPROVED} AND o.deleted_at IS NULL)
        ORDER BY c.name_key ASC, c.id ASC
        LIMIT ${MEMO_OUTSTANDING_CUSTOMER_OPTIONS_MAX}`);
      return { customers: rows.map((row) => ({ id: row.id, code: row.code, name: row.name })) };
    } catch (error) {
      throw memoOutErrors.map(error, "memo_outstanding.customer_options");
    }
  }

  // ---- Purchase Outstanding (SA-POS-04…06) ----

  async purchaseSummary(input: MemoOutstandingFilters) {
    const today = toDbDate(bangkokToday(this.clock()));
    // Same plan as vendorSummary (37b4e29): the unfiltered default scans broad history, where a hash join measured far
    // faster than per-document index probes; filtered requests keep the original plan (2026-11-20, 2.2M Memo Stock rows).
    const broadUnfiltered = !input.q && !input.vendorIds?.length && !input.from && !input.to;
    try {
      const [row] = await reportRead((tx) => broadUnfiltered
        ? tx.$queryRaw<SummaryRow[]>(Prisma.sql`
          WITH company AS MATERIALIZED (
            SELECT currency_code FROM "partner"."company_profile" WHERE id = 1
          ), docs AS MATERIALIZED (
            SELECT r.id, r.due_date, r.currency_code, r.exchange_rate
            FROM "partner"."memo_receive" r
            WHERE ${receiveFilters(input)} AND ${PU_HAS_BALANCE}
          ), amounts AS (
            SELECT round(sum(${PU_OPEN_VALUE} * CASE WHEN d.currency_code = c.currency_code THEN 1
              ELSE COALESCE(d.exchange_rate, 1) END), 2) AS grand_total
            FROM "partner"."memo_stock" s
            JOIN docs d ON d.id = s.memo_receive_id
            CROSS JOIN company c
          )
          SELECT count(*)::bigint AS documents,
            count(*) FILTER (WHERE d.due_date < ${today}::date)::bigint AS overdue,
            count(*) FILTER (WHERE d.due_date >= ${today}::date AND d.due_date <= ${today}::date + 7)::bigint AS due_in_7_days,
            (SELECT grand_total FROM amounts) AS grand_total,
            (SELECT currency_code FROM company) AS company_currency
          FROM docs d`)
        : tx.$queryRaw<SummaryRow[]>(Prisma.sql`
          WITH company AS (SELECT currency_code FROM "partner"."company_profile" WHERE id = 1),
          docs AS (
            SELECT r.id, r.due_date, r.currency_code, r.exchange_rate, sum(${PU_OPEN_VALUE}) AS open_value
            FROM "partner"."memo_receive" r
            JOIN "partner"."memo_stock" s ON s.memo_receive_id = r.id
            WHERE ${receiveFilters(input)} AND ${PU_HAS_BALANCE}
            GROUP BY r.id
          )
          SELECT count(*)::bigint AS documents,
            count(*) FILTER (WHERE d.due_date < ${today}::date)::bigint AS overdue,
            count(*) FILTER (WHERE d.due_date >= ${today}::date AND d.due_date <= ${today}::date + 7)::bigint AS due_in_7_days,
            round(sum(d.open_value * CASE WHEN d.currency_code = (SELECT currency_code FROM company) THEN 1
              ELSE COALESCE(d.exchange_rate, 1) END), 2) AS grand_total,
            (SELECT currency_code FROM company) AS company_currency
          FROM docs d`), { disableNestedLoop: broadUnfiltered });
      return {
        documents: Number(row?.documents ?? 0),
        overdue: Number(row?.overdue ?? 0),
        dueIn7Days: Number(row?.due_in_7_days ?? 0),
        grandTotal: dec(row?.grand_total ?? 0).toFixed(2),
        companyCurrency: row?.company_currency?.trim() ?? "",
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "purchase_outstanding.summary");
    }
  }

  async purchaseList(input: PurchaseOutstandingListInput) {
    const today = toDbDate(bangkokToday(this.clock()));
    const dir = input.dir === "desc" ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const sort = input.sort ?? "dueDate";
    const orderBy = sort === "dueDate"
      ? Prisma.sql`due_date ${dir}, doc_no ASC, id ASC`
      : Prisma.sql`${PU_SORT_COLUMNS[sort]} ${dir}, id ASC`;
    const docs = Prisma.sql`
      SELECT r.id, r.doc_no, r.doc_date, r.due_date, r.vendor_id, r.vendor_code_snapshot, r.vendor_name_snapshot, r.currency_code,
        ${PU_DOC_SUMS}
      FROM "partner"."memo_receive" r
      JOIN "partner"."memo_stock" s ON s.memo_receive_id = r.id
      WHERE ${receiveFilters(input)} AND ${PU_HAS_BALANCE}
      GROUP BY r.id`;
    // Due Date is the entry-page default: pick that page of headers first, then sum items only for it (as vendorList).
    const openDocs = Prisma.sql`
      SELECT r.id, r.doc_no, r.doc_date, r.due_date, r.vendor_id, r.vendor_code_snapshot, r.vendor_name_snapshot, r.currency_code
      FROM "partner"."memo_receive" r
      WHERE ${receiveFilters(input)} AND ${PU_HAS_BALANCE}`;
    try {
      const { rows, total } = await reportRead(async (tx) => {
        type Row = Omit<DocRow, keyof BucketSums> & PurchaseSums & Counted;
        const rows = sort === "dueDate"
          ? await tx.$queryRaw<Row[]>(Prisma.sql`
            WITH open_docs AS MATERIALIZED (${openDocs}),
            page AS MATERIALIZED (
              SELECT *, count(*) OVER ()::bigint AS total
              FROM open_docs
              ORDER BY due_date ${dir}, doc_no ASC, id ASC
              LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}
            ), sums AS (
              SELECT s.memo_receive_id AS id, ${PU_DOC_SUMS}
              FROM page p
              JOIN "partner"."memo_stock" s ON s.memo_receive_id = p.id
              GROUP BY s.memo_receive_id
            )
            SELECT p.id::text AS id, p.doc_no, p.doc_date, p.due_date, (p.due_date - ${today}::date)::int AS due_in_days,
              p.vendor_id::text AS vendor_id, p.vendor_code_snapshot, p.vendor_name_snapshot, p.currency_code,
              sums.memo_pcs, sums.memo_wt, sums.return_pcs, sums.return_wt, sums.purchase_pcs, sums.purchase_wt,
              sums.sale_pcs, sums.sale_wt, sums.balance_pcs, sums.balance_wt, sums.open_value, p.total
            FROM page p JOIN sums ON sums.id = p.id
            ORDER BY p.due_date ${dir}, p.doc_no ASC, p.id ASC`)
          : await tx.$queryRaw<Row[]>(Prisma.sql`
            WITH docs AS (${docs})
            SELECT id::text AS id, doc_no, doc_date, due_date, (due_date - ${today}::date)::int AS due_in_days,
              vendor_id::text AS vendor_id, vendor_code_snapshot, vendor_name_snapshot, currency_code,
              memo_pcs, memo_wt, return_pcs, return_wt, purchase_pcs, purchase_wt, sale_pcs, sale_wt, balance_pcs, balance_wt, open_value,
              count(*) OVER ()::bigint AS total
            FROM docs
            ORDER BY ${orderBy}
            LIMIT ${input.pageSize} OFFSET ${(input.page - 1) * input.pageSize}`);
        return { rows, total: await pagedTotal(tx, rows, docs, input.page) };
      });
      return {
        items: rows.map((row) => ({
          memoReceiveId: row.id,
          docNo: row.doc_no,
          docDate: fromDbDate(row.doc_date),
          dueDate: fromDbDate(row.due_date),
          dueInDays: Number(row.due_in_days),
          vendor: { id: row.vendor_id, code: row.vendor_code_snapshot, name: row.vendor_name_snapshot },
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...purchaseBuckets(row),
        })),
        total,
        page: input.page,
        pageSize: input.pageSize,
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "purchase_outstanding.list");
    }
  }

  /** SA-POS-06: every item of the listed documents (approved, with a balance), so the items sum to the document row. */
  async purchaseItems(input: MemoOutstandingItemsInput, bound?: number) {
    const ids = [...new Set(input.memoReceiveIds)].map((id) => Prisma.sql`${id}::uuid`);
    try {
      const rows = await prisma.$queryRaw<(Omit<ItemRow, keyof BucketSums> & PurchaseSums)[]>(Prisma.sql`
        SELECT s.id::text AS id, s.memo_receive_id::text AS memo_receive_id, l.position, s.stock_id, s.lot, s.location,
          s.stone, s.shape, s.size, s.color, s.clarity, s.cutting, s.quality, s.cer_type, s.cer_no, s.item_note,
          ${PU_ITEM_BUCKETS}, s.price_unit, s.net_unit_price, s.currency_code,
          (SELECT count(*) FROM "partner"."memo_receive_line_photo" p WHERE p.line_id = s.memo_receive_line_id)::bigint AS photo_count
        FROM "partner"."memo_stock" s
        JOIN "partner"."memo_receive" r ON r.id = s.memo_receive_id
        JOIN "partner"."memo_receive_line" l ON l.id = s.memo_receive_line_id
        WHERE r.status = ${APPROVED} AND r.deleted_at IS NULL AND r.id IN (${Prisma.join(ids)})
          AND ${PU_HAS_BALANCE}
        ORDER BY r.doc_no ASC, r.id ASC, l.position ASC${itemBound(bound)}`);
      return {
        items: rows.map((row) => ({
          id: row.id,
          memoReceiveId: row.memo_receive_id,
          position: Number(row.position),
          stockId: row.stock_id,
          lot: row.lot,
          location: row.location as "Memo",
          stone: row.stone,
          shape: row.shape,
          size: row.size,
          color: row.color,
          clarity: row.clarity,
          cutting: row.cutting,
          quality: row.quality,
          cerType: row.cer_type,
          cerNo: row.cer_no,
          itemNote: row.item_note,
          photoCount: Number(row.photo_count),
          priceUnit: (row.price_unit === "PER_CT" ? "CTS" : "PCS") as "CTS" | "PCS",
          netUnitPrice: dec(row.net_unit_price).toFixed(4),
          currency: row.currency_code.trim(),
          openValue: dec(row.open_value).toFixed(2),
          ...purchaseBuckets(row),
        })),
      };
    } catch (error) {
      throw memoReceiveErrors.map(error, "purchase_outstanding.items");
    }
  }

  /** SA-POS-05: the From Vendor vendor choices (vendors with approved Memo Receives). */
  purchaseOptions() {
    return this.vendorOptions();
  }

  /** SA-MOV-09: distinct vendors with approved Memo Receive documents, by name, at most 1,000. */
  async vendorOptions() {
    try {
      const rows = await prisma.$queryRaw<{ id: string; code: string; name: string }[]>(Prisma.sql`
        SELECT v.id::text AS id, v.code, v.name
        FROM "partner"."vendor" v
        WHERE EXISTS (SELECT 1 FROM "partner"."memo_receive" r WHERE r.vendor_id = v.id AND r.status = ${APPROVED} AND r.deleted_at IS NULL)
        ORDER BY v.name_key ASC, v.id ASC
        LIMIT ${MEMO_OUTSTANDING_VENDOR_OPTIONS_MAX}`);
      return { vendors: rows.map((row) => ({ id: row.id, code: row.code, name: row.name })) };
    } catch (error) {
      throw memoReceiveErrors.map(error, "memo_outstanding.vendor_options");
    }
  }
}
