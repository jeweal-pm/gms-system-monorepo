import { createHash } from "node:crypto";
import { AppError, validationError } from "../../platform/errors";
import { Prisma, type Db } from "../../platform/db";
import type { MasterApi } from "../../platform/master-api";
import { canApprove, hasGrant, type Principal } from "../../platform/auth/principal";
import { formatDocNo } from "../sale/repository";
import { Dec, holdingOf, toCompany } from "./amounts";
import { isEditableStatus, nextRunningNo, SLIP_ROUTE } from "./repository";
import { countByStatus, DAYBOOK_TABLES, daybookCursorWhere, daybookFilters, daybookOrder, decodeDaybookCursor, encodeDaybookCursor, type DaybookCountsQuery } from "../../platform/daybook";
import type { ListQuery, OutstandingQuery, OutstandingSort, PaymentMethod, PendingQuery, ReceivableStatus } from "./schemas";
import { assemblePrintDetail, headerOf, PRINT_DETAIL_LINES_MAX, settlementLine, sqlIds, type PrintDetailResult, type PrintHeaderRow } from "../../platform/print-detail";

/**
 * Receivable reads (receivable SA rev 1 SA-RC-13/15/20, N+1 budgets IT-RC-B13):
 * - list: 2 statements (keyset page limit + 1, one count), no per-row lookup;
 * - detail: 3 statements (header with the approval switch; lines joined to their Sales; payments joined to slip files);
 * - outstanding picker: 2 statements (page + count) + 1 master `receivable/reference` call for the company currency;
 * - Approve Center: summary 1 statement, pending 1 keyset statement.
 */
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (character) => `\\${character}`);
const iso = (value: Date | null) => (value ? value.toISOString() : null);
const money = (value: string | Dec) => new Dec(value).toFixed(2);
const dec = (value: string | number | Dec) => new Dec(value);
const TYPE = "receivable" as const;

// ---------- flow (api-contract `Flow`, UT-RC-B06) ----------

export type FlowRow = {
  status: string; auto_approved: boolean; revision_count: number; deleted_at: Date | null;
  review_action: string | null; review_note: string | null; reviewed_at: Date | null; reviewed_by_name: string | null;
};

/** Edit / Delete while editable (DRAFT, REVISION_REQUESTED, auto-approved APPROVED); Submit (ADD or EDIT) for DRAFT / REVISION while ON. A receivable is never "used"; no Restore. */
export function flowOf(row: FlowRow, requireApproval: boolean, principal: Pick<Principal, "isSuperAdmin" | "grants">) {
  const live = !row.deleted_at;
  const editable = live && isEditableStatus(row);
  return {
    status: row.status as ReceivableStatus,
    autoApproved: row.auto_approved,
    revisionCount: (row.revision_count >= 1 ? 1 : 0) as 0 | 1,
    canEdit: editable && hasGrant(principal, TYPE, "EDIT"),
    canDelete: editable && hasGrant(principal, TYPE, "DELETE"),
    canSubmit: live && (row.status === "DRAFT" || row.status === "REVISION_REQUESTED") && requireApproval && (hasGrant(principal, TYPE, "ADD") || hasGrant(principal, TYPE, "EDIT")),
    canRestore: false as const,
    usedBy: null,
    review: row.review_action ? { action: row.review_action as "REVISE" | "REJECT", note: row.review_note ?? "", at: iso(row.reviewed_at) ?? "", byName: row.reviewed_by_name } : null,
  };
}

// ---------- options / next number ----------

/** `GET /receivable/options`: master `receivable/reference` + a local peek of the approval switch. */
export async function options(db: Db, master: MasterApi, customerId: string | undefined, requestId: string) {
  const [reference, setting] = await Promise.all([
    master.receivableReference(customerId, { requestId }),
    db.$queryRaw<{ require_approval: boolean }[]>`SELECT "require_approval" FROM "inventory"."approval_setting" WHERE "type" = ${TYPE}`,
  ]);
  // company-bank-accounts SA-CBA-06 (rev 2): the active company bank accounts from master (no local query), exactly
  // `{ id, bankName, accountDetails }` (≤ 20 rows).
  const bankAccounts = (reference.bankAccounts ?? []).map(({ id, bankName, accountDetails }) => ({ id, bankName, accountDetails }));
  return { customers: reference.customers, companyCurrency: reference.companyCurrency, requireApproval: setting[0]?.require_approval ?? true, numbering: reference.numbering, bankAccounts };
}

/** `GET /receivable/next-number`: preview, nothing reserved (master resolve with markUsed false + local max + 1). */
export async function nextNumber(db: Db, master: MasterApi, docDate: string, requestId: string) {
  const { numbering, code } = await master.numbering(docDate, false, { requestId }, TYPE);
  return { docNo: formatDocNo(numbering, await nextRunningNo(db, numbering, false), code) };
}

// ---------- list ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalidCursor = () => validationError([{ path: "cursor", code: "invalid" }]);
const encode = (value: unknown) => Buffer.from(JSON.stringify(value), "utf8").toString("base64url");

function parseCursorJson(value: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(value)) throw invalidCursor();
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw invalidCursor();
    return parsed as Record<string, unknown>;
  } catch {
    throw invalidCursor();
  }
}

/**
 * List cursor (UT-RC-B05): base64url JSON `{d, c, i}` (+ `o:"a"` for oldest), strictly decoded by platform/daybook.ts;
 * the pre-Daybook `{d, c, i, v:1}` form still decodes as newest.
 */
export function encodeListCursor(docDate: string, createdAt: string, id: string): string {
  return encodeDaybookCursor({ d: docDate, c: createdAt, i: id });
}
export function decodeListCursor(value: string): { docDate: string; createdAt: string; id: string } {
  const cursor = decodeDaybookCursor(value, "newest", { createdAt: true });
  return { docDate: cursor.d, createdAt: cursor.c!, id: cursor.i };
}

/**
 * `GET /receivable`: keyset `(doc_date, created_at, id)` in the `sort` direction (daybook-filters SA-DBK-04) on
 * receivable_list_idx / receivable_customer_idx / receivable_deleted_list_idx + one count over the same filters.
 */
export async function listDocuments(db: Db, query: ListQuery) {
  const where: Prisma.Sql[] = [query.deleted === "true" ? Prisma.sql`h."deleted_at" IS NOT NULL` : Prisma.sql`h."deleted_at" IS NULL`];
  where.push(...daybookFilters(DAYBOOK_TABLES.receivable, query));
  if (query.status) where.push(Prisma.sql`h."status" = ${query.status}`);
  const sort = query.sort ?? "newest";
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    where.push(Prisma.sql`(h."doc_no" ILIKE ${pattern} ESCAPE '\\' OR h."customer_name_snapshot" ILIKE ${pattern} ESCAPE '\\' OR h."ref" ILIKE ${pattern} ESCAPE '\\')`);
  }
  const page = [...where];
  const after = daybookCursorWhere(DAYBOOK_TABLES.receivable, sort, query.cursor);
  if (after) page.push(after);
  const [rows, count] = await Promise.all([
    db.$queryRaw<{ id: string; doc_no: string; doc_date: string; customer_name_snapshot: string; currency_code: string; grand_total: string; line_count: number; status: string; review_action: string | null; review_note: string | null; created_at: Date; updated_at: Date; deleted_at: Date | null }[]>`
      SELECT h."id", h."doc_no", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."customer_name_snapshot", h."currency_code", h."grand_total"::text AS "grand_total",
        h."line_count", h."status", h."review_action", h."review_note", h."created_at", h."updated_at", h."deleted_at"
      FROM "inventory"."receivable" h
      WHERE ${Prisma.join(page, " AND ")}
      ORDER BY ${daybookOrder(DAYBOOK_TABLES.receivable, sort)}
      LIMIT ${query.limit + 1}`,
    db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS "total" FROM "inventory"."receivable" h WHERE ${Prisma.join(where, " AND ")}`,
  ]);
  const items = rows.slice(0, query.limit);
  const last = items[items.length - 1];
  return {
    items: items.map((row) => ({
      id: row.id, docNo: row.doc_no, docDate: row.doc_date, customerName: row.customer_name_snapshot, currency: row.currency_code, grandTotal: money(row.grand_total),
      lineCount: row.line_count, status: row.status as ReceivableStatus, reviewAction: (row.review_action as "REVISE" | "REJECT" | null) ?? null, reviewNote: row.review_note ?? null,
      updatedAt: row.updated_at.toISOString(), deletedAt: iso(row.deleted_at),
    })),
    nextCursor: rows.length > query.limit && last ? encodeDaybookCursor({ d: last.doc_date, c: last.created_at.toISOString(), i: last.id }, sort) : null,
    total: Number(count[0]?.total ?? 0),
  };
}

/** `GET /receivable/daybook-counts` (daybook-filters SA-DBK-09): one GROUP BY over the non-deleted documents. */
export function daybookCounts(db: Db, query: DaybookCountsQuery) {
  return countByStatus(db, DAYBOOK_TABLES.receivable, query);
}

// ---------- detail ----------

type DetailHeader = FlowRow & {
  id: string; doc_no: string; version: number; doc_date: string; customer_id: string; customer_code_snapshot: string; customer_name_snapshot: string;
  currency_code: string; ref: string; document_note: string; grand_total: string; line_count: number;
  submitted_at: Date | null; submitted_by_name: string | null; approved_at: Date | null;
  created_at: Date; created_by: string; updated_at: Date; updated_by: string; deleted_by: string | null; require_approval: boolean | null;
};

/**
 * `GET /receivable/{id}` (SA-RC-15): three bounded statements whatever the line count. `outstandingNow` = the company
 * amount a line may be raised to on edit (outstanding + this receivable's own holding while it reserves / has received).
 */
export async function getDetail(db: Db, id: string, principal: Principal) {
  const [header] = await db.$queryRaw<DetailHeader[]>`
    SELECT h."id", h."doc_no", h."status", h."version", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."customer_id", h."customer_code_snapshot", h."customer_name_snapshot",
      h."currency_code", h."ref", h."document_note", h."grand_total"::text AS "grand_total", h."line_count", h."auto_approved", h."revision_count"::int AS "revision_count",
      h."submitted_at", h."submitted_by_name", h."review_action", h."review_note", h."reviewed_at", h."reviewed_by_name", h."approved_at",
      h."created_at", h."created_by", h."updated_at", h."updated_by", h."deleted_at", h."deleted_by",
      (SELECT a."require_approval" FROM "inventory"."approval_setting" a WHERE a."type" = 'receivable') AS "require_approval"
    FROM "inventory"."receivable" h WHERE h."id" = ${id}::uuid`;
  if (!header) throw new AppError(404, "RECEIVABLE_NOT_FOUND");
  const holding = holdingOf(header.status, header.deleted_at !== null);
  const [lines, payments] = await Promise.all([
    db.$queryRaw<{ id: string; position: number; sale_id: string; doc_no: string; currency: string; rate: string; received_amount: string; received_amount_doc: string; remark: string; doc_date: string; due_date: string; grand_total: string; received: string; reserved: string }[]>`
      SELECT l."id", l."position"::int AS "position", l."sale_id", l."sale_doc_no_snapshot" AS "doc_no", l."sale_currency_code" AS "currency", l."exchange_rate"::text AS "rate",
        l."received_amount"::text AS "received_amount", l."received_amount_doc"::text AS "received_amount_doc", l."remark",
        to_char(s."doc_date", 'YYYY-MM-DD') AS "doc_date", to_char(s."due_date", 'YYYY-MM-DD') AS "due_date",
        s."grand_total"::text AS "grand_total", s."received_amount"::text AS "received", s."receivable_reserved_amount"::text AS "reserved"
      FROM "inventory"."receivable_line" l JOIN "inventory"."sale" s ON s."id" = l."sale_id"
      WHERE l."receivable_id" = ${id}::uuid ORDER BY l."position"`,
    db.$queryRaw<{ id: string; position: number; method: string; amount: string; bank_name: string | null; bank_account_id: string | null; bank_account_details: string | null; paid_at: Date | null; note: string; slip_file_id: string | null; content_type: string | null; size_bytes: bigint | null }[]>`
      SELECT p."id", p."position"::int AS "position", p."method", p."amount"::text AS "amount", p."bank_name", p."bank_account_id"::text AS "bank_account_id", p."bank_account_details",
        p."paid_at", p."note", p."slip_file_id",
        f."content_type", f."size_bytes"
      FROM "inventory"."receivable_payment" p LEFT JOIN "inventory"."stored_file" f ON f."id" = p."slip_file_id"
      WHERE p."receivable_id" = ${id}::uuid ORDER BY p."position"`,
  ]);
  return {
    id: header.id, docNo: header.doc_no, version: header.version, docDate: header.doc_date,
    customerId: header.customer_id, customer: { id: header.customer_id, code: header.customer_code_snapshot, name: header.customer_name_snapshot },
    currency: header.currency_code, ref: header.ref, documentNote: header.document_note,
    grandTotal: money(header.grand_total), lineCount: header.line_count,
    flow: flowOf(header, header.require_approval ?? true, principal),
    lines: lines.map((line) => {
      const rate = dec(line.rate);
      const own = holding === null ? dec(0) : dec(line.received_amount_doc);
      const availDoc = dec(line.grand_total).minus(line.received).minus(line.reserved).plus(own);
      return {
        id: line.id, position: Number(line.position), saleId: line.sale_id, receivedAmount: money(line.received_amount), receivedAmountDoc: money(line.received_amount_doc), remark: line.remark,
        sale: {
          id: line.sale_id, docNo: line.doc_no, docDate: line.doc_date, dueDate: line.due_date, currency: line.currency, rate: rate.toFixed(6),
          grandTotalDoc: money(line.grand_total), outstandingNow: money(toCompany(availDoc.lt(0) ? dec(0) : availDoc, rate)),
        },
      };
    }),
    payments: payments.map((payment) => ({
      id: payment.id, position: Number(payment.position), method: payment.method as PaymentMethod, amount: money(payment.amount),
      // company-bank-accounts SA-CBA-07: id + details snapshot, null on legacy free-text rows.
      bankName: payment.bank_name, bankAccountId: payment.bank_account_id, bankAccountDetails: payment.bank_account_details, paidAt: iso(payment.paid_at), note: payment.note,
      slip: payment.slip_file_id
        ? { fileId: payment.slip_file_id, contentType: payment.content_type as "image/jpeg" | "image/png", sizeBytes: Number(payment.size_bytes ?? 0), url: `${SLIP_ROUTE}/${payment.slip_file_id}` }
        : null,
    })),
    submittedAt: iso(header.submitted_at), submittedByName: header.submitted_by_name, approvedAt: iso(header.approved_at),
    createdAt: header.created_at.toISOString(), createdBy: header.created_by, updatedAt: header.updated_at.toISOString(), updatedBy: header.updated_by,
    deletedAt: iso(header.deleted_at), deletedBy: header.deleted_by,
  };
}

// ---------- outstanding picker (SA-RC-13) ----------

type OutstandingDbRow = {
  id: string; docNo: string; docDate: string; dueDate: string; ref: string; currency: string; rate: string;
  grandTotalDoc: string; outstandingDoc: string; grandTotal: string; outstanding: string;
};

const OUTSTANDING_KEYS: Record<OutstandingSort, { column: string; value: (row: OutstandingDbRow) => string }> = {
  docDate: { column: `"docDate"`, value: (row) => row.docDate },
  dueDate: { column: `"dueDate"`, value: (row) => row.dueDate },
  docNo: { column: `"docNo"`, value: (row) => row.docNo },
  grandTotal: { column: `"grandTotalNum"`, value: (row) => dec(row.grandTotal).toFixed(2) },
  outstanding: { column: `"outstandingNum"`, value: (row) => dec(row.outstanding).toFixed(2) },
};
const VALUE_SHAPE: Record<OutstandingSort, RegExp> = {
  docDate: /^\d{4}-\d{2}-\d{2}$/,
  dueDate: /^\d{4}-\d{2}-\d{2}$/,
  docNo: /^[\s\S]{1,40}$/,
  grandTotal: /^\d{1,20}\.\d{2}$/,
  outstanding: /^\d{1,20}\.\d{2}$/,
};

/** Picker cursor: base64url JSON `{s: sort, v: sort value, i: id, k: 2}`, strictly decoded (a cursor of another sort is refused). */
export function encodeOutstandingCursor(sort: OutstandingSort, value: string, id: string): string {
  return encode({ s: sort, v: value, i: id, k: 2 });
}
export function decodeOutstandingCursor(value: string, sort: OutstandingSort): { value: string; id: string } {
  const body = parseCursorJson(value);
  if (Object.keys(body).sort().join(",") !== "i,k,s,v" || body.k !== 2 || body.s !== sort || typeof body.v !== "string" || !VALUE_SHAPE[sort].test(body.v)
    || typeof body.i !== "string" || !UUID.test(body.i)) throw invalidCursor();
  return { value: body.v, id: body.i };
}

function keyValue(sort: OutstandingSort, value: string): Prisma.Sql {
  return sort === "grandTotal" || sort === "outstanding" ? Prisma.sql`${value}::numeric` : Prisma.sql`${value}::text`;
}

/**
 * The picker's base set (bound parameters only): the customer's APPROVED, live, non-provisional, IDLE Sales with an
 * outstanding > 0 (sale_receivable_open_idx predicate), company values with the Sale's rate; foreign Sales without a rate
 * excluded. With `receivableId`, that receivable's Sales are included too and its own holding (REVISION_REQUESTED or
 * auto-approved APPROVED) is added back.
 */
function outstandingBase(query: OutstandingQuery, companyCurrency: string | null): Prisma.Sql {
  const filters: Prisma.Sql[] = [];
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    filters.push(Prisma.sql`(s."doc_no" ILIKE ${pattern} ESCAPE '\\' OR s."ref" ILIKE ${pattern} ESCAPE '\\')`);
  }
  if (query.from) filters.push(Prisma.sql`s."doc_date" >= ${query.from}::date`);
  if (query.to) filters.push(Prisma.sql`s."doc_date" <= ${query.to}::date`);
  const extra = filters.length > 0 ? Prisma.sql`AND ${Prisma.join(filters, " AND ")}` : Prisma.empty;
  const receivableId = query.receivableId ?? null;
  const own = receivableId
    ? Prisma.sql`(SELECT l."sale_id", sum(CASE WHEN h."status" = 'REVISION_REQUESTED' OR (h."status" = 'APPROVED' AND h."auto_approved") THEN l."received_amount_doc" ELSE 0 END) AS doc
        FROM "inventory"."receivable_line" l JOIN "inventory"."receivable" h ON h."id" = l."receivable_id"
        WHERE l."receivable_id" = ${receivableId}::uuid AND h."deleted_at" IS NULL AND h."customer_id" = ${query.customerId}::uuid
        GROUP BY l."sale_id")`
    : Prisma.sql`(SELECT NULL::uuid AS "sale_id", 0::numeric AS doc WHERE false)`;
  const open = receivableId
    ? Prisma.sql`(s."received_amount" + s."receivable_reserved_amount" < s."grand_total" OR o."sale_id" IS NOT NULL)`
    : Prisma.sql`s."received_amount" + s."receivable_reserved_amount" < s."grand_total"`;
  const same = Prisma.sql`s."currency_code" = ${companyCurrency}::char(3)`;
  return Prisma.sql`
    SELECT x.*, round(x."grandTotalDocNum" * x."rateNum", 2) AS "grandTotalNum", round(x."outstandingDocNum" * x."rateNum", 2) AS "outstandingNum",
      round(x."grandTotalDocNum" * x."rateNum", 2)::text AS "grandTotal", round(x."outstandingDocNum" * x."rateNum", 2)::text AS "outstanding"
    FROM (
      SELECT s."id", s."doc_no" AS "docNo", to_char(s."doc_date", 'YYYY-MM-DD') AS "docDate", to_char(s."due_date", 'YYYY-MM-DD') AS "dueDate",
        s."ref", s."currency_code" AS "currency",
        CASE WHEN ${same} THEN 1::numeric ELSE s."exchange_rate" END AS "rateNum",
        (CASE WHEN ${same} THEN 1::numeric ELSE s."exchange_rate" END)::text AS "rate",
        s."grand_total" AS "grandTotalDocNum", s."grand_total"::text AS "grandTotalDoc",
        (s."grand_total" - s."received_amount" - s."receivable_reserved_amount" + COALESCE(o.doc, 0)) AS "outstandingDocNum",
        (s."grand_total" - s."received_amount" - s."receivable_reserved_amount" + COALESCE(o.doc, 0))::text AS "outstandingDoc"
      FROM "inventory"."sale" s
      LEFT JOIN ${own} o ON o."sale_id" = s."id"
      WHERE s."customer_id" = ${query.customerId}::uuid AND s."status" = 'APPROVED' AND s."deleted_at" IS NULL AND NOT s."provisional" AND s."sync_state" = 'IDLE'
        AND ${open} AND ((${same}) IS TRUE OR s."exchange_rate" IS NOT NULL) ${extra}
    ) x`;
}

/** `GET /receivable/outstanding`: one master call (company currency), then one page query (limit + 1) and one count. */
export async function outstanding(db: Db, master: MasterApi, query: OutstandingQuery, requestId: string) {
  const after = query.cursor ? decodeOutstandingCursor(query.cursor, query.sort) : null;
  const companyCurrency = (await master.receivableReference(undefined, { requestId })).companyCurrency;
  const base = outstandingBase(query, companyCurrency);
  const key = OUTSTANDING_KEYS[query.sort];
  const direction = Prisma.raw(query.dir === "asc" ? "ASC" : "DESC");
  const keyset = after
    ? Prisma.sql`WHERE (b.${Prisma.raw(key.column)}, b."id") ${Prisma.raw(query.dir === "asc" ? ">" : "<")} (${keyValue(query.sort, after.value)}, ${after.id}::uuid)`
    : Prisma.empty;
  const [rows, count] = await Promise.all([
    db.$queryRaw<OutstandingDbRow[]>(Prisma.sql`
      SELECT * FROM (${base}) b ${keyset}
      ORDER BY b.${Prisma.raw(key.column)} ${direction}, b."id" ${direction}
      LIMIT ${query.limit + 1}`),
    db.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int AS "total" FROM (${base}) b`),
  ]);
  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => ({
      saleId: row.id, docNo: row.docNo, docDate: row.docDate, dueDate: row.dueDate, ref: row.ref, currency: row.currency, rate: dec(row.rate).toFixed(6),
      grandTotalDoc: money(row.grandTotalDoc), outstandingDoc: money(row.outstandingDoc), grandTotal: money(row.grandTotal), outstanding: money(row.outstanding),
    })),
    nextCursor: rows.length > query.limit && last ? encodeOutstandingCursor(query.sort, key.value(last), last.id) : null,
    total: Number(count[0]?.total ?? 0),
  };
}

// ---------- Approve Center (SA-RC-20, inventory shapes) ----------

export const SUMMARY_COUNT_CAP = 100;

/** `{type: "receivable", count}` for `receivable` APPROVE + VIEW holders while approval is ON; one statement. */
export async function approvalSummary(db: Db, principal: Principal) {
  if (!canApprove(principal, TYPE)) return [];
  const [row] = await db.$queryRaw<{ require_approval: boolean | null; count: number }[]>`
    SELECT (SELECT "require_approval" FROM "inventory"."approval_setting" WHERE "type" = 'receivable') AS "require_approval",
      (SELECT count(*) FROM (SELECT 1 FROM "inventory"."receivable" WHERE "status" = 'PENDING_APPROVAL' AND "deleted_at" IS NULL LIMIT ${SUMMARY_COUNT_CAP}) c)::int AS "count"`;
  if (row.require_approval === false) return [];
  return [{ type: TYPE, count: Number(row.count) }];
}

const PENDING_COLUMN: Record<PendingQuery["sort"], string> = { submittedAt: "submitted_at", docNo: "doc_no", party: "customer_name_snapshot", qty: "line_count", value: "grand_total" };
const queryHash = (q: string | undefined) => createHash("sha256").update(q ?? "").digest("hex").slice(0, 16);

/**
 * `GET /approval/pending?type=receivable`: one keyset statement on receivable_pending_idx (party = customer, value =
 * grand total, `qty` → line count); `q` matches doc no, customer name, ref and the Sale doc nos of the lines.
 */
export async function approvalPending(db: Db, input: PendingQuery) {
  const column = Prisma.raw(`h."${PENDING_COLUMN[input.sort]}"`);
  const direction = Prisma.raw(input.dir === "asc" ? "ASC" : "DESC");
  const where: Prisma.Sql[] = [Prisma.sql`h."status" = 'PENDING_APPROVAL'`, Prisma.sql`h."deleted_at" IS NULL`];
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    where.push(Prisma.sql`(h."doc_no" ILIKE ${pattern} ESCAPE '\\' OR h."customer_name_snapshot" ILIKE ${pattern} ESCAPE '\\' OR h."ref" ILIKE ${pattern} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM "inventory"."receivable_line" l WHERE l."receivable_id" = h."id" AND l."sale_doc_no_snapshot" ILIKE ${pattern} ESCAPE '\\'))`);
  }
  if (input.cursor) {
    const body = parseCursorJson(input.cursor);
    if (body.s !== input.sort || body.d !== input.dir || body.q !== queryHash(input.q) || typeof body.i !== "string" || !UUID.test(body.i)) throw invalidCursor();
    const op = Prisma.raw(input.dir === "asc" ? ">" : "<");
    where.push(Prisma.sql`(${column}, h."id") ${op} ((SELECT ${Prisma.raw(`k."${PENDING_COLUMN[input.sort]}"`)} FROM "inventory"."receivable" k WHERE k."id" = ${body.i}::uuid AND k."status" = 'PENDING_APPROVAL'), ${body.i}::uuid)`);
  }
  const rows = await db.$queryRaw<{ id: string; doc_no: string; version: number; doc_date: string; customer_name_snapshot: string; submitted_at: Date; submitted_by_name: string | null; grand_total: string; currency_code: string; revision_count: number; line_count: number }[]>`
    SELECT h."id", h."doc_no", h."version", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."customer_name_snapshot", h."submitted_at", h."submitted_by_name",
      h."grand_total"::text AS "grand_total", h."currency_code", h."revision_count"::int AS "revision_count", h."line_count"::int AS "line_count"
    FROM "inventory"."receivable" h
    WHERE ${Prisma.join(where, " AND ")}
    ORDER BY ${column} ${direction}, h."id" ${direction}
    LIMIT ${input.limit + 1}`;
  const page = rows.slice(0, input.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((row) => ({
      id: row.id, docNo: row.doc_no, version: row.version, docDate: row.doc_date, partyName: row.customer_name_snapshot, submittedAt: row.submitted_at.toISOString(), submittedByName: row.submitted_by_name,
      totalPcs: 0, totalWeightCt: "0.000", value: money(row.grand_total), currency: row.currency_code, revisionCount: Math.min(row.revision_count, 1),
      lineCount: row.line_count, dueDate: null,
    })),
    nextCursor: rows.length > input.limit && last ? encode({ s: input.sort, d: input.dir, q: queryHash(input.q), i: last.id }) : null,
  };
}

// ---------- print detail (export-print BE-EP-005) ----------

type PrintReceivableHeader = PrintHeaderRow & { party: string; currency_code: string; grand_total: string };
type PrintReceivableLine = { document_id: string; position: number; ref_doc_no: string; ref_currency: string; exchange_rate: string; paid_doc: string; paid: string; remark: string };

/** `GET /receivable/print-detail` (export-print api-contract §3): settlement lines; 2 statements. */
export async function printDetail(db: Db, ids: readonly string[]): Promise<PrintDetailResult> {
  const headers = await db.$queryRaw<PrintReceivableHeader[]>`
    SELECT h."id"::text AS "id", h."doc_no", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."status", h."created_at", h."submitted_by_name", h."customer_name_snapshot" AS "party", h."currency_code", h."grand_total"::text AS "grand_total"
    FROM "inventory"."receivable" h WHERE h."id" = ANY(${sqlIds(ids)}::uuid[]) AND h."deleted_at" IS NULL`;
  if (headers.length === 0) return assemblePrintDetail(ids, [], []);
  const rows = await db.$queryRaw<PrintReceivableLine[]>`
    SELECT l."receivable_id"::text AS "document_id", l."position", l."sale_doc_no_snapshot" AS "ref_doc_no", l."sale_currency_code" AS "ref_currency",
      l."exchange_rate"::text AS "exchange_rate", l."received_amount_doc"::text AS "paid_doc", l."received_amount"::text AS "paid", l."remark"
    FROM "inventory"."receivable_line" l WHERE l."receivable_id" = ANY(${headers.map((h) => h.id)}::uuid[])
    ORDER BY l."receivable_id", l."position" LIMIT ${PRINT_DETAIL_LINES_MAX + 1}`;
  return assemblePrintDetail(ids, headers.map((h) => headerOf(h, {
    partyName: h.party, currency: h.currency_code.trim(), totals: { pcs: null, weightCt: null, amount: h.grand_total, grandTotal: h.grand_total },
  })), rows.map((row) => ({ documentId: row.document_id, line: settlementLine({
    position: row.position, refDocNo: row.ref_doc_no, refCurrency: row.ref_currency.trim(), exchangeRate: row.exchange_rate,
    paidAmountDoc: row.paid_doc, paidAmount: row.paid, remark: row.remark,
  }) })));
}
