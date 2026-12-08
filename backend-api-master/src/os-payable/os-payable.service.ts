import { Prisma } from "../generated/prisma/client";
import { escapeLike, type Tx } from "../common/persistence";
import { masterReportGuard, OS_PAYABLE_CODES, runReport, type ReportDb, type ReportGuard, type ReportOptions } from "../common/report-guard";
import type { OsPayableDueRange, OsPayableParams, OsPayableRowsExportInput, OsPayableSort } from "./os-payable.schemas";
import { exportOf, exportPage, type ExportResult } from "../common/report-export";

/**
 * O/S Payable report (os-payable SA rev 2 api-contract.md "Rules", architecture.md "Read path" + "Revision 2 read path"; ADR-0064
 * + Revision 2). Read-only SQL over
 * `partner.purchase` (+ `purchase_line`, `payable_line`, `payable`, `company_profile`); every procedure is the `set_config`
 * round trip plus ONE statement on the master report guard (SA-OP-13), whatever the page size or filters, so the query count
 * never grows with the number of rows (N+1 review in testing.md).
 *
 * - Row set (SA-OP-02 / SA-OP-19): without a due range `status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total`
 *   (the predicate of `purchase_os_payable_idx`); with `dueFrom` / `dueTo` `status = 'APPROVED' AND deleted_at IS NULL AND
 *   grand_total > 0 AND due_date BETWEEN dueFrom AND dueTo` (`purchase_os_payable_due_idx`; open AND settled Purchases). Always
 *   applied in the base scan (never after grouping, INV-20261029-004).
 * - SETTLED (SA-OP-20) = `paid_amount >= grand_total` (only reachable with a range); precedence over OVERDUE / OPEN.
 * - Balance = grand_total − paid_amount (APPROVED payables only, SA-OP-03); pending = payable_reserved_amount, not subtracted.
 * - Rate (SA-OP-05): 1 when the Purchase currency is the company currency (or no company currency and no stored rate), else
 *   the stored rate; NULL → company values NULL, excluded from totals, counted in `excludedNoRate`. The company currency is
 *   read in the same statement from `partner.company_profile` (id 1).
 * - `asOf` / `overdueDays` / status computed by PostgreSQL in Asia/Bangkok (SA-OP-06).
 * - No user text enters SQL: sort / dir / status come from enumerations; `q`, ids and dates are bound parameters.
 */
export type Money = string;
export type OsPayableStatus = "OPEN" | "OVERDUE" | "SETTLED";

export type OsPayableRow = {
  purchaseId: string; docNo: string; docDate: string; dueDate: string; ref: string;
  overdueDays: number; status: OsPayableStatus;
  vendorId: string; vendorCode: string; vendorName: string;
  lineCount: number; firstStoneCode: string; extraStoneCodes: number;
  currency: string; rate: string | null;
  amountDoc: Money; paidDoc: Money; pendingDoc: Money; balanceDoc: Money;
  amount: Money | null; balance: Money | null; paid: Money | null; pending: Money | null;
  payableCount: number;
};
export type OsPayableSummary = {
  asOf: string; companyCurrency: string | null;
  counts: { all: number; notSettled: number; overdue: number; open: number; dueIn7Days: number; settled: number };
  totals: { amount: Money; paid: Money; pending: Money; balance: Money };
  excludedNoRate: number;
};
export type OsPayablePage = { items: OsPayableRow[]; total: number; page: number; pageSize: number; summary: OsPayableSummary };
export type OsPayableOptions = { companyCurrency: string | null; vendors: { id: string; code: string; name: string }[] };
export type OsPayableHistoryItem = {
  payableId: string; docNo: string; docDate: string; status: "APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED";
  paidAmount: Money; paidAmountDoc: Money; remark: string;
};
export type OsPayableHistory = { items: { purchaseId: string; payables: OsPayableHistoryItem[]; truncated: boolean }[] };

export const OS_PAYABLE_OPTIONS_MAX = 1_000;
export const OS_PAYABLE_HISTORY_MAX = 100;
/**
 * Transaction-local `work_mem` (SA-OP-15 conditional, applied after PF-OP-07: a 366-day due range of ~73,000 approved Purchases
 * spilled ~7 MB at the 4 MB default). Bounded: the guard admits 2 reports at a time.
 */
export const OS_PAYABLE_WORK_MEM_MB = 16;
const COMPANY_PROFILE_ID = 1;
const LIVE_PAYABLE = `('APPROVED', 'PENDING_APPROVAL', 'REVISION_REQUESTED')`;

/** The open-Purchase predicate over alias `p` (= the partial index predicate, SA-OP-14). */
export const OPEN_PURCHASE = `p."status" = 'APPROVED' AND p."deleted_at" IS NULL AND p."paid_amount" < p."grand_total"`;
/** Approved live Purchases (= the `purchase_os_payable_due_idx` predicate, SA-OP-24). */
export const APPROVED_PURCHASE = `p."status" = 'APPROVED' AND p."deleted_at" IS NULL`;
/** Settled over alias `p` (SA-OP-20; the CHECK keeps paid + reserved ≤ grand_total, so a settled Purchase has pending 0). */
const SETTLED_PURCHASE = `p."paid_amount" >= p."grand_total"`;

/** Has the (validated, both-or-neither) due range. */
const hasRange = (range: OsPayableDueRange): range is { dueFrom: string; dueTo: string } => Boolean(range.dueFrom && range.dueTo);

/**
 * Base row-set predicate over alias `p` (SA-OP-19): no range → the open set (revision 1, unchanged); range → approved live
 * Purchases with a positive total due inside `[dueFrom, dueTo]` (open and settled; overdue Purchases due earlier are not added).
 */
export function osPayableBase(range: OsPayableDueRange): Prisma.Sql {
  if (!hasRange(range)) return Prisma.raw(OPEN_PURCHASE);
  return Prisma.sql`${Prisma.raw(APPROVED_PURCHASE)} AND p."grand_total" > 0 AND p."due_date" BETWEEN ${range.dueFrom}::date AND ${range.dueTo}::date`;
}
const AS_OF = `(now() AT TIME ZONE 'Asia/Bangkok')::date`;
const COMPANY = `(SELECT cp."currency_code" FROM "partner"."company_profile" cp WHERE cp."id" = ${COMPANY_PROFILE_ID})`;

/** Static ORDER BY column per sort key over the status-filtered set (never user text). */
const SORT_COLUMN: Record<OsPayableSort, string> = {
  dueDate: '"due_date"', docNo: '"doc_no"', docDate: '"doc_date"', vendor: '"vendor_name_snapshot"', amount: '"amount"', paid: '"paid"', balance: '"balance"',
};
const NULLABLE_SORTS: ReadonlySet<OsPayableSort> = new Set(["amount", "paid", "balance"]);

/** Enumerated page order (SA-OP-08): key, then doc_no, then id, all in the same direction; company-value keys NULLS LAST both ways. */
export function osPayableOrderBy(sort: OsPayableSort, dir: "asc" | "desc", alias = ""): string {
  const d = dir === "desc" ? "DESC" : "ASC";
  const col = (name: string) => `${alias}${name}`;
  const tail = `${col('"doc_no"')} ${d}, ${col('"id"')} ${d}`;
  if (sort === "docNo") return tail;
  return `${col(SORT_COLUMN[sort])} ${d}${NULLABLE_SORTS.has(sort) ? " NULLS LAST" : ""}, ${tail}`;
}

/** Status filter (SA-OP-06 / SA-OP-21) over `settled` / `overdue_days` of the materialized set; enumerated, never user text. */
export function osPayableStatusFilter(status: OsPayableParams["status"]): string {
  if (status === "notSettled") return `NOT "settled"`;
  if (status === "overdue") return `NOT "settled" AND "overdue_days" > 0`;
  if (status === "open") return `NOT "settled" AND "overdue_days" <= 0`;
  if (status === "dueIn7Days") return `NOT "settled" AND "overdue_days" BETWEEN -7 AND 0`;
  if (status === "settled") return `"settled"`;
  return "true";
}

/** q / vendorIds over Purchase alias `p` (SA-OP-07; the due range is part of `osPayableBase`); every value bound. */
export function osPayableFilter(params: Pick<OsPayableParams, "q" | "vendorIds">): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (params.q) {
    const pattern = `%${escapeLike(params.q)}%`;
    parts.push(Prisma.sql`(p."doc_no" ILIKE ${pattern} ESCAPE '\\' OR p."ref" ILIKE ${pattern} ESCAPE '\\'
      OR p."vendor_code_snapshot" ILIKE ${pattern} ESCAPE '\\' OR p."vendor_name_snapshot" ILIKE ${pattern} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM "partner"."purchase_line" l WHERE l."purchase_id" = p."id" AND l."stone_code_snapshot" ILIKE ${pattern} ESCAPE '\\'))`);
  }
  if (params.vendorIds && params.vendorIds.length > 0) parts.push(Prisma.sql`p."vendor_id" = ANY(${params.vendorIds}::uuid[])`);
  return parts.length > 0 ? Prisma.sql`AND ${Prisma.join(parts, " AND ")}` : Prisma.empty;
}

/**
 * The one statement of `osPayable.rows` (architecture.md "Read path"): company currency + ONE materialized row set (base scan
 * once; only sort keys, amounts and status inputs, so a 366-day due range stays small) → status counts (status filter NOT
 * applied) → status-filtered totals / total → page (enumerated order, LIMIT / OFFSET) → primary-key join of the page rows for
 * the display columns + page-row laterals (first / extra stone codes, payable count); each ≤ pageSize probes. With no page row,
 * one row still carries counts / totals with NULL page columns.
 */
export function osPayableRowsSql(params: OsPayableParams): Prisma.Sql {
  const offset = (params.page - 1) * params.pageSize;
  const order = osPayableOrderBy(params.sort, params.dir);
  const pageOrder = osPayableOrderBy(params.sort, params.dir, "x.");
  const status = Prisma.raw(osPayableStatusFilter(params.status));
  return Prisma.sql`
    WITH d AS (SELECT ${Prisma.raw(AS_OF)} AS "as_of", ${Prisma.raw(COMPANY)} AS "company"),
    f AS MATERIALIZED (
      SELECT b.*, round(b."grand_total" * b."rate", 2) AS "amount", round((b."grand_total" - b."paid_amount") * b."rate", 2) AS "balance",
        round(b."grand_total" * b."rate", 2) - round((b."grand_total" - b."paid_amount") * b."rate", 2) AS "paid",
        round(b."payable_reserved_amount" * b."rate", 2) AS "pending"
      FROM (
        SELECT p."id", p."doc_no", p."doc_date", p."due_date", p."vendor_name_snapshot", p."grand_total", p."paid_amount", p."payable_reserved_amount",
          CASE WHEN p."currency_code" = d."company" OR (d."company" IS NULL AND p."exchange_rate" IS NULL) THEN 1::numeric
            ELSE p."exchange_rate" END AS "rate",
          (d."as_of" - p."due_date") AS "overdue_days", (${Prisma.raw(SETTLED_PURCHASE)}) AS "settled"
        FROM "partner"."purchase" p CROSS JOIN d
        WHERE ${osPayableBase(params)} ${osPayableFilter(params)}
      ) b
    ),
    c AS (
      SELECT count(*)::int AS "c_all", (count(*) FILTER (WHERE NOT "settled"))::int AS "c_not_settled",
        (count(*) FILTER (WHERE NOT "settled" AND "overdue_days" > 0))::int AS "c_overdue",
        (count(*) FILTER (WHERE NOT "settled" AND "overdue_days" <= 0))::int AS "c_open",
        (count(*) FILTER (WHERE NOT "settled" AND "overdue_days" BETWEEN -7 AND 0))::int AS "c_due7",
        (count(*) FILTER (WHERE "settled"))::int AS "c_settled"
      FROM f
    ),
    t AS (
      SELECT count(*)::int AS "total", (count(*) FILTER (WHERE "rate" IS NULL))::int AS "excluded_no_rate",
        COALESCE(sum("amount"), 0)::text AS "t_amount", COALESCE(sum("paid"), 0)::text AS "t_paid",
        COALESCE(sum("pending"), 0)::text AS "t_pending", COALESCE(sum("balance"), 0)::text AS "t_balance"
      FROM f WHERE ${status}
    ),
    pg AS (
      SELECT x.*, row_number() OVER (ORDER BY ${Prisma.raw(pageOrder)}) AS "rn"
      FROM (SELECT * FROM f WHERE ${status} ORDER BY ${Prisma.raw(order)} LIMIT ${params.pageSize} OFFSET ${offset}) x
    )
    SELECT c.*, t.*, to_char(d."as_of", 'YYYY-MM-DD') AS "as_of", btrim(d."company") AS "company",
      pg."id"::text AS "purchase_id", pg."doc_no", to_char(pg."doc_date", 'YYYY-MM-DD') AS "doc_date", to_char(pg."due_date", 'YYYY-MM-DD') AS "due_date", pu."ref",
      pg."overdue_days"::int AS "overdue_days", pg."settled", pu."vendor_id"::text AS "vendor_id", pu."vendor_code_snapshot", pg."vendor_name_snapshot",
      pu."line_count"::int AS "line_count", pu."currency_code", pg."rate"::text AS "rate",
      pg."grand_total"::text AS "amount_doc", pg."paid_amount"::text AS "paid_doc", pg."payable_reserved_amount"::text AS "pending_doc",
      (pg."grand_total" - pg."paid_amount")::text AS "balance_doc",
      pg."amount"::text AS "amount", pg."balance"::text AS "balance", pg."paid"::text AS "paid", pg."pending"::text AS "pending",
      sc."first_stone_code", sc."extra_stone_codes", pc."payable_count"
    FROM c CROSS JOIN t CROSS JOIN d
    LEFT JOIN pg ON true
    LEFT JOIN "partner"."purchase" pu ON pu."id" = pg."id"
    LEFT JOIN LATERAL (
      SELECT (array_agg(z."code" ORDER BY z."pos"))[1] AS "first_stone_code", greatest(count(*) - 1, 0)::int AS "extra_stone_codes"
      FROM (SELECT l."stone_code_snapshot" AS "code", min(l."position") AS "pos" FROM "partner"."purchase_line" l
            WHERE l."purchase_id" = pg."id" AND l."stone_code_snapshot" <> '' GROUP BY l."stone_code_snapshot") z
    ) sc ON pg."id" IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS "payable_count" FROM "partner"."payable_line" pl JOIN "partner"."payable" h ON h."id" = pl."payable_id"
      WHERE pl."purchase_id" = pg."id" AND h."deleted_at" IS NULL AND h."status" IN ${Prisma.raw(LIVE_PAYABLE)}
    ) pc ON pg."id" IS NOT NULL
    ORDER BY pg."rn"`;
}

export type OsPayableDbRow = {
  c_all: number; c_not_settled: number; c_overdue: number; c_open: number; c_due7: number; c_settled: number;
  total: number; excluded_no_rate: number; t_amount: string; t_paid: string; t_pending: string; t_balance: string;
  as_of: string; company: string | null;
  purchase_id: string | null; doc_no: string; doc_date: string; due_date: string; ref: string | null; overdue_days: number; settled: boolean | null;
  vendor_id: string; vendor_code_snapshot: string | null; vendor_name_snapshot: string | null; line_count: number; currency_code: string;
  rate: string | null; amount_doc: string; paid_doc: string; pending_doc: string; balance_doc: string;
  amount: string | null; balance: string | null; paid: string | null; pending: string | null;
  first_stone_code: string | null; extra_stone_codes: number | null; payable_count: number | null;
};

/** Half-up to `places` on a decimal string (PostgreSQL already rounded; this fixes the scale only). */
function fixed(value: string, places: number): string {
  return new Prisma.Decimal(value).toDecimalPlaces(places, Prisma.Decimal.ROUND_HALF_UP).toFixed(places);
}
const m2 = (value: string) => fixed(value, 2);
const m2n = (value: string | null) => (value === null ? null : m2(value));

export function mapOsPayableRow(row: OsPayableDbRow & { purchase_id: string }): OsPayableRow {
  const overdueDays = Number(row.overdue_days);
  return {
    purchaseId: row.purchase_id, docNo: row.doc_no, docDate: row.doc_date, dueDate: row.due_date, ref: row.ref ?? "",
    overdueDays, status: row.settled ? "SETTLED" : overdueDays > 0 ? "OVERDUE" : "OPEN",
    vendorId: row.vendor_id, vendorCode: row.vendor_code_snapshot ?? "", vendorName: row.vendor_name_snapshot ?? "",
    lineCount: Number(row.line_count), firstStoneCode: row.first_stone_code ?? "", extraStoneCodes: Number(row.extra_stone_codes ?? 0),
    currency: row.currency_code.trim(), rate: row.rate === null ? null : fixed(row.rate, 6),
    amountDoc: m2(row.amount_doc), paidDoc: m2(row.paid_doc), pendingDoc: m2(row.pending_doc), balanceDoc: m2(row.balance_doc),
    amount: m2n(row.amount), balance: m2n(row.balance), paid: m2n(row.paid), pending: m2n(row.pending),
    payableCount: Number(row.payable_count ?? 0),
  };
}

/** Rows of the one statement → the contract page (a page past the end returns `items: []` with the real total and summary). */
export function mapOsPayablePage(rows: OsPayableDbRow[], params: Pick<OsPayableParams, "page" | "pageSize">): OsPayablePage {
  const head = rows[0];
  return {
    items: rows.filter((row): row is OsPayableDbRow & { purchase_id: string } => row.purchase_id !== null).map(mapOsPayableRow),
    total: Number(head?.total ?? 0), page: params.page, pageSize: params.pageSize,
    summary: {
      asOf: head?.as_of ?? "", companyCurrency: head?.company ?? null,
      counts: {
        all: Number(head?.c_all ?? 0), notSettled: Number(head?.c_not_settled ?? 0), overdue: Number(head?.c_overdue ?? 0),
        open: Number(head?.c_open ?? 0), dueIn7Days: Number(head?.c_due7 ?? 0), settled: Number(head?.c_settled ?? 0),
      },
      totals: { amount: m2(head?.t_amount ?? "0"), paid: m2(head?.t_paid ?? "0"), pending: m2(head?.t_pending ?? "0"), balance: m2(head?.t_balance ?? "0") },
      excludedNoRate: Number(head?.excluded_no_rate ?? 0),
    },
  };
}

/**
 * `osPayable.payables` (SA-OP-11): one statement. Requested ids that are not APPROVED live Purchases are omitted (no existence
 * oracle); a Purchase settled to 0 is still answered. Per Purchase ≤ 101 lines are read so `truncated` is exact.
 */
export function osPayableHistorySql(purchaseIds: string[]): Prisma.Sql {
  return Prisma.sql`
    SELECT q."id"::text AS "purchase_id", q."ord"::int AS "ord", r."payable_id", r."doc_no", r."doc_date", r."status", r."paid_amount", r."paid_amount_doc", r."remark", r."rn"
    FROM unnest(${purchaseIds}::uuid[]) WITH ORDINALITY AS q("id", "ord")
    JOIN "partner"."purchase" p ON p."id" = q."id" AND p."status" = 'APPROVED' AND p."deleted_at" IS NULL
    LEFT JOIN LATERAL (
      SELECT h."id"::text AS "payable_id", h."doc_no", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."status",
        pl."paid_amount"::text AS "paid_amount", pl."paid_amount_doc"::text AS "paid_amount_doc", pl."remark",
        row_number() OVER (ORDER BY h."doc_date", h."doc_no", h."id") AS "rn"
      FROM "partner"."payable_line" pl JOIN "partner"."payable" h ON h."id" = pl."payable_id"
      WHERE pl."purchase_id" = p."id" AND h."deleted_at" IS NULL AND h."status" IN ${Prisma.raw(LIVE_PAYABLE)}
      ORDER BY h."doc_date", h."doc_no", h."id"
      LIMIT ${OS_PAYABLE_HISTORY_MAX + 1}
    ) r ON true
    ORDER BY q."ord", r."rn"`;
}

export type OsPayableHistoryDbRow = {
  purchase_id: string; ord: number; payable_id: string | null; doc_no: string; doc_date: string; status: OsPayableHistoryItem["status"];
  paid_amount: string; paid_amount_doc: string; remark: string | null;
};

export function mapOsPayableHistory(rows: OsPayableHistoryDbRow[]): OsPayableHistory {
  const items: OsPayableHistory["items"] = [];
  for (const row of rows) {
    let entry = items[items.length - 1];
    if (!entry || entry.purchaseId !== row.purchase_id) { entry = { purchaseId: row.purchase_id, payables: [], truncated: false }; items.push(entry); }
    if (row.payable_id === null) continue;
    if (entry.payables.length >= OS_PAYABLE_HISTORY_MAX) { entry.truncated = true; continue; }
    entry.payables.push({
      payableId: row.payable_id, docNo: row.doc_no, docDate: row.doc_date, status: row.status,
      paidAmount: m2(row.paid_amount), paidAmountDoc: m2(row.paid_amount_doc), remark: row.remark ?? "",
    });
  }
  return { items };
}

/**
 * `osPayable.options` (SA-OP-12 / SA-OP-23): one statement; company currency + vendors with ≥ 1 open Purchase — with a due range
 * also those with a settled Purchase due inside it (open set ∪ settled-in-range; two index-backed arms) — latest Purchase snapshot
 * code / name, name order, ≤ 1,000. With no vendor one row still carries the company currency (vendor columns NULL).
 */
export function osPayableOptionsSql(range: OsPayableDueRange = {}): Prisma.Sql {
  const columns = Prisma.sql`p."vendor_id", p."vendor_code_snapshot", p."vendor_name_snapshot", p."doc_date", p."id"`;
  const settledInRange = hasRange(range)
    ? Prisma.sql`UNION ALL SELECT ${columns} FROM "partner"."purchase" p WHERE ${osPayableBase(range)} AND ${Prisma.raw(SETTLED_PURCHASE)}`
    : Prisma.empty;
  return Prisma.sql`
    SELECT btrim(${Prisma.raw(COMPANY)}) AS "company", v."id", v."code", v."name"
    FROM (SELECT 1) one
    LEFT JOIN (
      SELECT x."vendor_id"::text AS "id", x."vendor_code_snapshot" AS "code", x."vendor_name_snapshot" AS "name"
      FROM (
        SELECT DISTINCT ON (u."vendor_id") u."vendor_id", u."vendor_code_snapshot", u."vendor_name_snapshot"
        FROM (SELECT ${columns} FROM "partner"."purchase" p WHERE ${Prisma.raw(OPEN_PURCHASE)} ${settledInRange}) u
        ORDER BY u."vendor_id", u."doc_date" DESC, u."id" DESC
      ) x
      ORDER BY x."vendor_name_snapshot", x."vendor_code_snapshot", x."vendor_id"
      LIMIT ${OS_PAYABLE_OPTIONS_MAX}
    ) v ON true
    ORDER BY v."name", v."code", v."id"`;
}

export type OsPayableOptionsDbRow = { company: string | null; id: string | null; code: string | null; name: string | null };

export function mapOsPayableOptions(rows: OsPayableOptionsDbRow[]): OsPayableOptions {
  return {
    companyCurrency: rows[0]?.company ?? null,
    vendors: rows.filter((row): row is OsPayableOptionsDbRow & { id: string } => row.id !== null)
      .map((row) => ({ id: row.id, code: row.code ?? "", name: row.name ?? "" })),
  };
}

export type OsPayableDeps = { guard?: ReportGuard; db?: ReportDb; statementTimeoutMs?: number };

/** `osPayable.*` (SA-OP-01): read-only; each call = `runReport` (guard + `set_config`) + one `$queryRaw` + a pure mapper. */
export class OsPayableService {
  private readonly guard: ReportGuard;
  private readonly db: ReportDb | undefined;
  private readonly options_: ReportOptions;

  constructor(deps: OsPayableDeps = {}) {
    this.guard = deps.guard ?? masterReportGuard;
    this.db = deps.db;
    this.options_ = {
      codes: OS_PAYABLE_CODES, noJit: true, workMemMb: OS_PAYABLE_WORK_MEM_MB,
      ...(deps.statementTimeoutMs ? { statementTimeoutMs: deps.statementTimeoutMs } : {}),
    };
  }

  private report<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return runReport(this.guard, this.options_, work, this.db);
  }

  rows(params: OsPayableParams): Promise<OsPayablePage> {
    return this.report(async (tx) => mapOsPayablePage(await tx.$queryRaw<OsPayableDbRow[]>(osPayableRowsSql(params)), params));
  }

  /**
   * export-print SA rev 1 api-contract §4 (BE-EP-004): `osPayable.rowsExport` — the SAME rows statement with page 1 and page
   * size `limit + 1` (one statement on the report guard), so the rows equal the paged rows for the same filters and sort.
   */
  async rowsExport(input: OsPayableRowsExportInput): Promise<ExportResult<OsPayableRow>> {
    const { limit, ...filters } = input;
    const page = await this.rows({ ...filters, ...exportPage(limit) });
    return exportOf(page.items, page.total, limit);
  }

  payables(input: { purchaseIds: string[] }): Promise<OsPayableHistory> {
    return this.report(async (tx) => mapOsPayableHistory(await tx.$queryRaw<OsPayableHistoryDbRow[]>(osPayableHistorySql(input.purchaseIds))));
  }

  options(range: OsPayableDueRange = {}): Promise<OsPayableOptions> {
    return this.report(async (tx) => mapOsPayableOptions(await tx.$queryRaw<OsPayableOptionsDbRow[]>(osPayableOptionsSql(range))));
  }
}
