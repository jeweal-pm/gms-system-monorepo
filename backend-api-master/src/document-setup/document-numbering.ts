import { Prisma } from "../generated/prisma/client";
import type { Tx } from "../common/persistence";
import { prisma } from "../database/prisma-client";
import { findTransaction, type DocumentTransactionKey } from "./document-setup.transactions";

/** Longest issued document number (`quotation.doc_no` varchar(40)). */
export const DOC_NO_MAX = 40;

type Client = Tx | typeof prisma;
type NumberingRow = { id: string; prefix: string; separator: string; startNo: number };

/** Document number = prefix + separator + running number, no padding (SA-DS-06). */
export function formatDocNo(row: Pick<NumberingRow, "prefix" | "separator">, runningNo: number): string {
  return `${row.prefix}${row.separator}${runningNo}`;
}

/**
 * The numbering row in effect on `docDate`: the latest `effective_date <= docDate` (SA-QT-04).
 * With `lock`, the row is locked FOR UPDATE so concurrent saves for the same row are serialized.
 */
export async function numberingInEffect(client: Client, transactionKey: DocumentTransactionKey, docDate: Date, lock: boolean): Promise<NumberingRow | null> {
  const rows = await client.$queryRaw<{ id: string; prefix: string; separator: string; start_no: number }[]>(Prisma.sql`
    SELECT id, prefix, separator, start_no
    FROM "partner"."document_numbering"
    WHERE transaction_key = ${transactionKey} AND effective_date <= ${docDate}::date
    ORDER BY effective_date DESC
    LIMIT 1
    ${lock ? Prisma.sql`FOR UPDATE` : Prisma.empty}`);
  const row = rows[0];
  return row ? { id: row.id, prefix: row.prefix, separator: row.separator, startNo: row.start_no } : null;
}

/** Document types that take numbers from Document Setup (quotation ADR-0032; memo out, memo out return ADR-0033; memo receive ADR-0034; memo return memo-return SA rev 2; reserve ADR-0036; purchase order ADR-0041; purchase ADR-0042). */
export type NumberedDocument = "quotation" | "memoOut" | "memoOutReturn" | "memoReceive" | "memoReturn" | "reserve" | "purchaseOrder" | "purchase" | "payable";

const PLAIN_LOCK_KEY: Readonly<Record<NumberedDocument, string>> = {
  quotation: "partner.quotation.plain_running_no",
  memoOut: "partner.memo_out.plain_running_no",
  memoOutReturn: "partner.memo_out_return.plain_running_no",
  memoReceive: "partner.memo_receive.plain_running_no",
  memoReturn: "partner.memo_return.plain_running_no",
  reserve: "partner.reserve.plain_running_no",
  purchaseOrder: "partner.purchase_order.plain_running_no",
  purchase: "partner.purchase.plain_running_no",
  // ADR-0061 / SA-PA-16.
  payable: "partner.payable.plain_running_no",
};

type RunningNoDelegate = {
  aggregate(args: { where: { numberingId: string | null | { in: string[] } }; _max: { runningNo: true } }): Promise<{ _max: { runningNo: number | null } }>;
  groupBy(args: { by: ["numberingId"]; where: { numberingId: { in: string[] } } }): Promise<{ numberingId: string | null }[]>;
};

/** The table of a document type (each has `numbering_id` + `running_no`). */
function documentTable(client: Client, document: NumberedDocument): RunningNoDelegate {
  return (client as unknown as Record<NumberedDocument, RunningNoDelegate>)[document];
}

/**
 * Next running number for a numbering row: the highest stored one + 1, or the row's start number
 * (owner 2026-10-26, Q-QT-03: deleting the latest document frees its number).
 * Owner 2026-12-24 (Memo Receive save → "Someone changed this document"): rows of the same transaction with the same
 * prefix + separator issue the same document numbers, so the highest number of ALL of them counts; otherwise a newer
 * row (e.g. MR- from 2026-10-01, start 1001) re-issues MR-1030 that an older MR- row already gave, and every save
 * hits the unique doc no.
 */
export async function nextRunningNo(client: Client, document: NumberedDocument, row: NumberingRow): Promise<number> {
  const siblings = await client.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT s.id FROM "partner"."document_numbering" s
    JOIN "partner"."document_numbering" r ON r.id = ${row.id}::uuid AND s.transaction_key = r.transaction_key
    WHERE s.prefix = ${row.prefix} AND s.separator = ${row.separator}`);
  const ids = [...new Set([row.id, ...siblings.map((sibling) => sibling.id)])];
  const { _max } = await documentTable(client, document).aggregate({ where: { numberingId: ids.length === 1 ? row.id : { in: ids } }, _max: { runningNo: true } });
  return _max.runningNo === null ? row.startNo : Math.max(_max.runningNo + 1, row.startNo);
}

/**
 * Owner 2026-10-26: with no Document Setup row in effect, a document gets a plain running number
 * (1, 2, 3 …): the highest plain one + 1. With `lock`, a transaction-scoped advisory lock per document
 * type serializes concurrent saves (there is no numbering row to lock).
 */
export async function nextPlainRunningNo(client: Client, document: NumberedDocument, lock: boolean): Promise<number> {
  // pg_advisory_xact_lock returns void, which the driver can't read; select a constant instead.
  if (lock) await client.$queryRaw(Prisma.sql`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${PLAIN_LOCK_KEY[document]}))) AS l`);
  const { _max } = await documentTable(client, document).aggregate({ where: { numberingId: null }, _max: { runningNo: true } });
  return (_max.runningNo ?? 0) + 1;
}

/**
 * Owner 2026-12-11: a plain number (no numbering row in effect) carries the Document Setup code, e.g. `QT1`;
 * with no saved setup the transaction's default code is used.
 */
export async function plainDocCode(client: Client, transactionKey: DocumentTransactionKey): Promise<string> {
  const setup = await client.documentSetup.findUnique({ where: { transactionKey }, select: { code: true } });
  return setup?.code ?? findTransaction(transactionKey)?.defaultCode ?? "";
}

export async function plainDocNo(client: Client, transactionKey: DocumentTransactionKey, runningNo: number): Promise<string> {
  return `${await plainDocCode(client, transactionKey)}${runningNo}`;
}

export const nextQuotationRunningNo = (client: Client, row: NumberingRow) => nextRunningNo(client, "quotation", row);
export const nextPlainQuotationRunningNo = (client: Client, lock: boolean) => nextPlainRunningNo(client, "quotation", lock);

/**
 * Numbering row ids that issued a number on any document type (Document Setup `used`, SA-QT-05, SA-MO-04, SA-MR-08,
 * SA-PO-08, SA-PU-11), plus rows an inventory document took a number from (ADR-0052 D10: `external_used_at`, set by
 * `POST /internal/v1/inventory/document-numbering/resolve` with `markUsed`; BE-LS-005).
 */
export async function usedNumberingIds(client: Client, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const where = { numberingId: { in: [...ids] } };
  const kinds: NumberedDocument[] = ["quotation", "memoOut", "memoOutReturn", "memoReceive", "memoReturn", "reserve", "purchaseOrder", "purchase", "payable"];
  const [external, ...used] = await Promise.all([
    client.documentNumbering.findMany({ where: { id: { in: [...ids] }, externalUsedAt: { not: null } }, select: { id: true } }),
    ...kinds.map((kind) => documentTable(client, kind).groupBy({ by: ["numberingId"], where })),
  ]);
  return new Set([
    ...external.map((row) => row.id),
    ...used.flat().flatMap((entry) => (entry.numberingId ? [entry.numberingId] : [])),
  ]);
}

/**
 * ADR-0052 D10 (BE-LS-004): the numbering row in effect for an inventory document; with `markUsed` the row is marked
 * used once (`external_used_at`, idempotent) in the same statement that reads it, so Document Setup then keeps it locked.
 */
export async function resolveExternalNumbering(client: Client, transactionKey: DocumentTransactionKey, docDate: Date, markUsed: boolean): Promise<NumberingRow | null> {
  const row = await numberingInEffect(client, transactionKey, docDate, false);
  if (!row || !markUsed) return row;
  await client.$executeRaw(Prisma.sql`UPDATE "partner"."document_numbering" SET "external_used_at" = now() WHERE "id" = ${row.id}::uuid AND "external_used_at" IS NULL`);
  return row;
}
