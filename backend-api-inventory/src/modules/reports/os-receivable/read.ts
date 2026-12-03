import { Decimal, Prisma, type Client } from "../../../platform/db";
import { likePattern } from "../../stock/card";
import type { OsReceivableParams, OsReceivableSort } from "./schemas";

/**
 * O/S Receivable read functions (os-receivable SA rev 1 api-contract.md "Rules", architecture.md "Read path"; ADR-0063). Read-only
 * SQL over `inventory.sale` (+ `sale_line`, `receivable_line`, `receivable`); ONE statement per call (SA-OR-13), whatever the page size
 * or filters, so the endpoint's query count never grows with the number of rows (N+1 review in testing.md).
 *
 * - Row set (SA-OR-02): `status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount < grand_total` — the
 *   predicate of `sale_os_receivable_idx`, applied in the base scan (never after grouping, INV-20261029-004).
 * - Balance = grand_total - received_amount (APPROVED receivables only, SQ-OR-01); pending = receivable_reserved_amount, not subtracted.
 * - Rate (SA-OR-05): 1 when the Sale currency is the company currency (or no company currency and no stored rate), else the stored
 *   rate; NULL -> company values NULL, excluded from totals, counted in `excludedNoRate`.
 * - `asOf` / `overdueDays` / status computed by PostgreSQL in Asia/Bangkok (SA-OR-06).
 * - No user text enters SQL: sort / dir come from enumerations; `q`, ids, dates and the company currency are bound parameters.
 */
export type Money = string;
export type OsReceivableStatus = "OPEN" | "OVERDUE";

export type OsReceivableRow = {
  saleId: string; docNo: string; docDate: string; dueDate: string; ref: string;
  overdueDays: number; status: OsReceivableStatus;
  customerId: string; customerCode: string; customerName: string;
  lineCount: number; firstStoneCode: string; extraStoneCodes: number;
  currency: string; rate: string | null;
  amountDoc: Money; receivedDoc: Money; pendingDoc: Money; balanceDoc: Money;
  amount: Money | null; balance: Money | null; received: Money | null; pending: Money | null;
  receivableCount: number; syncPending: boolean;
};
export type OsReceivableSummary = {
  asOf: string; companyCurrency: string | null;
  counts: { notSettled: number; overdue: number; open: number; dueIn7Days: number };
  totals: { amount: Money; received: Money; pending: Money; balance: Money };
  excludedNoRate: number;
};
export type OsReceivablePage = { items: OsReceivableRow[]; total: number; page: number; pageSize: number; summary: OsReceivableSummary };
export type OsReceivableOptions = { companyCurrency: string | null; customers: { id: string; code: string; name: string }[] };
export type OsReceivableHistoryItem = {
  receivableId: string; docNo: string; docDate: string; status: "APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED";
  receivedAmount: Money; receivedAmountDoc: Money; remark: string;
};
export type OsReceivableHistory = { items: { saleId: string; receivables: OsReceivableHistoryItem[]; truncated: boolean }[] };

export const OS_RECEIVABLE_OPTIONS_MAX = 1_000;
export const OS_RECEIVABLE_HISTORY_MAX = 100;
const LIVE_RECEIVABLE = `('APPROVED', 'PENDING_APPROVAL', 'REVISION_REQUESTED')`;

/** The open-Sale predicate over alias `s` (= the partial index predicate, SA-OR-14). */
export const OPEN_SALE = `s."status" = 'APPROVED' AND s."deleted_at" IS NULL AND NOT s."provisional" AND s."received_amount" < s."grand_total"`;

/** Static ORDER BY column per sort key over the status-filtered set (never user text). */
const SORT_COLUMN: Record<OsReceivableSort, string> = {
  dueDate: '"due_date"', docNo: '"doc_no"', docDate: '"doc_date"', customer: '"customer_name_snapshot"', amount: '"amount"', received: '"received"', balance: '"balance"',
};
const NULLABLE_SORTS: ReadonlySet<OsReceivableSort> = new Set(["amount", "received", "balance"]);

/** Enumerated page order (SA-OR-08): key, then doc_no, then id, all in the same direction; company-value keys NULLS LAST both ways. */
export function osReceivableOrderBy(sort: OsReceivableSort, dir: "asc" | "desc", alias = ""): string {
  const d = dir === "desc" ? "DESC" : "ASC";
  const col = (name: string) => `${alias}${name}`;
  const tail = `${col('"doc_no"')} ${d}, ${col('"id"')} ${d}`;
  if (sort === "docNo") return tail;
  return `${col(SORT_COLUMN[sort])} ${d}${NULLABLE_SORTS.has(sort) ? " NULLS LAST" : ""}, ${tail}`;
}

/** Status filter (SA-OR-06) over `overdue_days` of the materialized set. */
function statusFilter(status: OsReceivableParams["status"]): string {
  if (status === "overdue") return `"overdue_days" > 0`;
  if (status === "open") return `"overdue_days" <= 0`;
  if (status === "dueIn7Days") return `"overdue_days" BETWEEN -7 AND 0`;
  return "true";
}

/** q / customerIds / from / to over Sale alias `s` (SA-OR-07); every value bound. */
export function osReceivableFilter(params: Pick<OsReceivableParams, "q" | "customerIds" | "from" | "to">): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (params.q) {
    const pattern = likePattern(params.q);
    parts.push(Prisma.sql`(s."doc_no" ILIKE ${pattern} ESCAPE '\\' OR s."ref" ILIKE ${pattern} ESCAPE '\\'
      OR s."customer_code_snapshot" ILIKE ${pattern} ESCAPE '\\' OR s."customer_name_snapshot" ILIKE ${pattern} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM "inventory"."sale_line" l WHERE l."sale_id" = s."id" AND l."stone_code" ILIKE ${pattern} ESCAPE '\\'))`);
  }
  if (params.customerIds && params.customerIds.length > 0) parts.push(Prisma.sql`s."customer_id" = ANY(${params.customerIds}::uuid[])`);
  if (params.from) parts.push(Prisma.sql`s."doc_date" >= ${params.from}::date`);
  if (params.to) parts.push(Prisma.sql`s."doc_date" <= ${params.to}::date`);
  return parts.length > 0 ? Prisma.sql`AND ${Prisma.join(parts, " AND ")}` : Prisma.empty;
}

const AS_OF = `(now() AT TIME ZONE 'Asia/Bangkok')::date`;

/**
 * The one statement of `GET /os-receivable/rows` (architecture.md "Read path"): materialized open set (base scan once) -> status
 * counts (status filter NOT applied) -> status-filtered totals / total -> page (enumerated order, LIMIT / OFFSET) -> page-row
 * laterals (first / extra stone codes, receivable count; <= pageSize probes). With no page row, one row still carries counts /
 * totals with NULL page columns.
 */
export function osReceivableRowsSql(params: OsReceivableParams, companyCurrency: string | null): Prisma.Sql {
  const offset = (params.page - 1) * params.pageSize;
  const order = osReceivableOrderBy(params.sort, params.dir);
  const pageOrder = osReceivableOrderBy(params.sort, params.dir, "x.");
  return Prisma.sql`
    WITH d AS (SELECT ${Prisma.raw(AS_OF)} AS "as_of"),
    f AS MATERIALIZED (
      SELECT s."id", s."doc_no", s."doc_date", s."due_date", s."ref", s."customer_id", s."customer_code_snapshot", s."customer_name_snapshot",
        s."currency_code", s."sync_state", s."line_count", s."grand_total", s."received_amount", s."receivable_reserved_amount",
        CASE WHEN s."currency_code" = ${companyCurrency}::char(3) OR (${companyCurrency}::text IS NULL AND s."exchange_rate" IS NULL) THEN 1::numeric
          ELSE s."exchange_rate" END AS "rate",
        (d."as_of" - s."due_date") AS "overdue_days"
      FROM "inventory"."sale" s CROSS JOIN d
      WHERE ${Prisma.raw(OPEN_SALE)} ${osReceivableFilter(params)}
    ),
    v AS (
      SELECT f.*, round(f."grand_total" * f."rate", 2) AS "amount", round((f."grand_total" - f."received_amount") * f."rate", 2) AS "balance",
        round(f."grand_total" * f."rate", 2) - round((f."grand_total" - f."received_amount") * f."rate", 2) AS "received",
        round(f."receivable_reserved_amount" * f."rate", 2) AS "pending"
      FROM f
    ),
    c AS (
      SELECT count(*)::int AS "c_not_settled", (count(*) FILTER (WHERE "overdue_days" > 0))::int AS "c_overdue",
        (count(*) FILTER (WHERE "overdue_days" <= 0))::int AS "c_open", (count(*) FILTER (WHERE "overdue_days" BETWEEN -7 AND 0))::int AS "c_due7"
      FROM v
    ),
    sf AS (SELECT * FROM v WHERE ${Prisma.raw(statusFilter(params.status))}),
    t AS (
      SELECT count(*)::int AS "total", (count(*) FILTER (WHERE "rate" IS NULL))::int AS "excluded_no_rate",
        COALESCE(sum("amount"), 0)::text AS "t_amount", COALESCE(sum("received"), 0)::text AS "t_received",
        COALESCE(sum("pending"), 0)::text AS "t_pending", COALESCE(sum("balance"), 0)::text AS "t_balance"
      FROM sf
    ),
    p AS (
      SELECT x.*, row_number() OVER (ORDER BY ${Prisma.raw(pageOrder)}) AS "rn"
      FROM (SELECT * FROM sf ORDER BY ${Prisma.raw(order)} LIMIT ${params.pageSize} OFFSET ${offset}) x
    )
    SELECT c.*, t.*, to_char(d."as_of", 'YYYY-MM-DD') AS "as_of",
      p."id"::text AS "sale_id", p."doc_no", to_char(p."doc_date", 'YYYY-MM-DD') AS "doc_date", to_char(p."due_date", 'YYYY-MM-DD') AS "due_date", p."ref",
      p."overdue_days"::int AS "overdue_days", p."customer_id"::text AS "customer_id", p."customer_code_snapshot", p."customer_name_snapshot",
      p."line_count"::int AS "line_count", p."currency_code", p."sync_state", p."rate"::text AS "rate",
      p."grand_total"::text AS "amount_doc", p."received_amount"::text AS "received_doc", p."receivable_reserved_amount"::text AS "pending_doc",
      (p."grand_total" - p."received_amount")::text AS "balance_doc",
      p."amount"::text AS "amount", p."balance"::text AS "balance", p."received"::text AS "received", p."pending"::text AS "pending",
      sc."first_stone_code", sc."extra_stone_codes", rc."receivable_count"
    FROM c CROSS JOIN t CROSS JOIN d
    LEFT JOIN p ON true
    LEFT JOIN LATERAL (
      SELECT (array_agg(z."stone_code" ORDER BY z."pos"))[1] AS "first_stone_code", greatest(count(*) - 1, 0)::int AS "extra_stone_codes"
      FROM (SELECT l."stone_code", min(l."position") AS "pos" FROM "inventory"."sale_line" l
            WHERE l."sale_id" = p."id" AND l."stone_code" <> '' GROUP BY l."stone_code") z
    ) sc ON p."id" IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS "receivable_count" FROM "inventory"."receivable_line" rl JOIN "inventory"."receivable" h ON h."id" = rl."receivable_id"
      WHERE rl."sale_id" = p."id" AND h."deleted_at" IS NULL AND h."status" IN ${Prisma.raw(LIVE_RECEIVABLE)}
    ) rc ON p."id" IS NOT NULL
    ORDER BY p."rn"`;
}

export type OsReceivableDbRow = {
  c_not_settled: number; c_overdue: number; c_open: number; c_due7: number;
  total: number; excluded_no_rate: number; t_amount: string; t_received: string; t_pending: string; t_balance: string; as_of: string;
  sale_id: string | null; doc_no: string; doc_date: string; due_date: string; ref: string; overdue_days: number;
  customer_id: string; customer_code_snapshot: string; customer_name_snapshot: string; line_count: number; currency_code: string; sync_state: string;
  rate: string | null; amount_doc: string; received_doc: string; pending_doc: string; balance_doc: string;
  amount: string | null; balance: string | null; received: string | null; pending: string | null;
  first_stone_code: string | null; extra_stone_codes: number | null; receivable_count: number | null;
};

const m2 = (value: string) => new Decimal(value).toFixed(2, Decimal.ROUND_HALF_UP);
const m2n = (value: string | null) => (value === null ? null : m2(value));

export function mapOsReceivableRow(row: OsReceivableDbRow & { sale_id: string }): OsReceivableRow {
  const overdueDays = Number(row.overdue_days);
  return {
    saleId: row.sale_id, docNo: row.doc_no, docDate: row.doc_date, dueDate: row.due_date, ref: row.ref ?? "",
    overdueDays, status: overdueDays > 0 ? "OVERDUE" : "OPEN",
    customerId: row.customer_id, customerCode: row.customer_code_snapshot ?? "", customerName: row.customer_name_snapshot ?? "",
    lineCount: Number(row.line_count), firstStoneCode: row.first_stone_code ?? "", extraStoneCodes: Number(row.extra_stone_codes ?? 0),
    currency: row.currency_code.trim(), rate: row.rate === null ? null : new Decimal(row.rate).toFixed(6),
    amountDoc: m2(row.amount_doc), receivedDoc: m2(row.received_doc), pendingDoc: m2(row.pending_doc), balanceDoc: m2(row.balance_doc),
    amount: m2n(row.amount), balance: m2n(row.balance), received: m2n(row.received), pending: m2n(row.pending),
    receivableCount: Number(row.receivable_count ?? 0), syncPending: row.sync_state === "SYNCING",
  };
}

/** Rows of the one statement -> the contract page (a page past the end returns `items: []` with the real total and summary). */
export function mapOsReceivablePage(rows: OsReceivableDbRow[], params: Pick<OsReceivableParams, "page" | "pageSize">, companyCurrency: string | null): OsReceivablePage {
  const head = rows[0];
  return {
    items: rows.filter((row): row is OsReceivableDbRow & { sale_id: string } => row.sale_id !== null).map(mapOsReceivableRow),
    total: Number(head?.total ?? 0), page: params.page, pageSize: params.pageSize,
    summary: {
      asOf: head?.as_of ?? "", companyCurrency,
      counts: { notSettled: Number(head?.c_not_settled ?? 0), overdue: Number(head?.c_overdue ?? 0), open: Number(head?.c_open ?? 0), dueIn7Days: Number(head?.c_due7 ?? 0) },
      totals: { amount: m2(head?.t_amount ?? "0"), received: m2(head?.t_received ?? "0"), pending: m2(head?.t_pending ?? "0"), balance: m2(head?.t_balance ?? "0") },
      excludedNoRate: Number(head?.excluded_no_rate ?? 0),
    },
  };
}

export async function readRows(client: Client, params: OsReceivableParams, companyCurrency: string | null): Promise<OsReceivablePage> {
  const rows = await client.$queryRaw<OsReceivableDbRow[]>(osReceivableRowsSql(params, companyCurrency));
  return mapOsReceivablePage(rows, params, companyCurrency);
}

/**
 * `GET /os-receivable/receivables` (SA-OR-11): one statement. Requested ids that are not listed Sales (unknown, not APPROVED, deleted,
 * provisional) are omitted; a Sale settled to 0 is still answered. Per Sale <= 101 lines are read so `truncated` is exact.
 */
export function osReceivableHistorySql(saleIds: string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT q."id"::text AS "sale_id", q."ord"::int AS "ord", r."receivable_id", r."doc_no", r."doc_date", r."status", r."received_amount", r."received_amount_doc", r."remark", r."rn"
    FROM unnest(${saleIds}::uuid[]) WITH ORDINALITY AS q("id", "ord")
    JOIN "inventory"."sale" s ON s."id" = q."id" AND s."status" = 'APPROVED' AND s."deleted_at" IS NULL AND NOT s."provisional"
    LEFT JOIN LATERAL (
      SELECT h."id"::text AS "receivable_id", h."doc_no", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."status",
        rl."received_amount"::text AS "received_amount", rl."received_amount_doc"::text AS "received_amount_doc", rl."remark",
        row_number() OVER (ORDER BY h."doc_date", h."doc_no", h."id") AS "rn"
      FROM "inventory"."receivable_line" rl JOIN "inventory"."receivable" h ON h."id" = rl."receivable_id"
      WHERE rl."sale_id" = s."id" AND h."deleted_at" IS NULL AND h."status" IN ${Prisma.raw(LIVE_RECEIVABLE)}
      ORDER BY h."doc_date", h."doc_no", h."id"
      LIMIT ${OS_RECEIVABLE_HISTORY_MAX + 1}
    ) r ON true
    ORDER BY q."ord", r."rn"`;
}

type HistoryDbRow = {
  sale_id: string; ord: number; receivable_id: string | null; doc_no: string; doc_date: string; status: OsReceivableHistoryItem["status"];
  received_amount: string; received_amount_doc: string; remark: string;
};

export function mapOsReceivableHistory(rows: HistoryDbRow[]): OsReceivableHistory {
  const items: OsReceivableHistory["items"] = [];
  for (const row of rows) {
    let entry = items[items.length - 1];
    if (!entry || entry.saleId !== row.sale_id) { entry = { saleId: row.sale_id, receivables: [], truncated: false }; items.push(entry); }
    if (row.receivable_id === null) continue;
    if (entry.receivables.length >= OS_RECEIVABLE_HISTORY_MAX) { entry.truncated = true; continue; }
    entry.receivables.push({
      receivableId: row.receivable_id, docNo: row.doc_no, docDate: row.doc_date, status: row.status,
      receivedAmount: m2(row.received_amount), receivedAmountDoc: m2(row.received_amount_doc), remark: row.remark ?? "",
    });
  }
  return { items };
}

export async function readReceivables(client: Client, saleIds: string[]): Promise<OsReceivableHistory> {
  return mapOsReceivableHistory(await client.$queryRaw<HistoryDbRow[]>(osReceivableHistorySql(saleIds)));
}

/** `GET /os-receivable/options` (SA-OR-12): one statement; customers with >= 1 listed Sale, latest Sale snapshot, name order, <= 1,000. */
export function osReceivableOptionsSql(): Prisma.Sql {
  return Prisma.sql`
    SELECT x."customer_id"::text AS "id", x."customer_code_snapshot" AS "code", x."customer_name_snapshot" AS "name"
    FROM (
      SELECT DISTINCT ON (s."customer_id") s."customer_id", s."customer_code_snapshot", s."customer_name_snapshot"
      FROM "inventory"."sale" s WHERE ${Prisma.raw(OPEN_SALE)}
      ORDER BY s."customer_id", s."doc_date" DESC, s."id" DESC
    ) x
    ORDER BY x."customer_name_snapshot", x."customer_code_snapshot", x."customer_id"
    LIMIT ${OS_RECEIVABLE_OPTIONS_MAX}`;
}

export async function readOptions(client: Client, companyCurrency: string | null): Promise<OsReceivableOptions> {
  const customers = await client.$queryRaw<{ id: string; code: string; name: string }[]>(osReceivableOptionsSql());
  return { companyCurrency, customers };
}
