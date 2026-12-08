import { z } from "zod";
import { Decimal } from "./db";
import { AppError } from "./errors";

/**
 * export-print SA rev 1 api-contract §3 / ADR-0066 (BE-EP-005): `GET /<path>/print-detail?ids=<uuid>,…`, the Daybook Report ·
 * Detail read of the six inventory documents. Same rules and shape as master `<doc>.printDetail`: 1..100 distinct uuids (comma
 * list), ONE header statement on the primary key and ONE line statement on the `(<doc>_id, position)` unique index with
 * `LIMIT 2001` (merge-split: sources and results, 3 statements); > 2,000 lines -> 422 PRINT_TOO_LARGE `{limit: 2000}`, no partial
 * result. Unknown, soft-deleted or provisional ids come back in `missingIds`; documents keep the `ids` order. No photos.
 */
export const PRINT_DETAIL_IDS_MAX = 100;
export const PRINT_DETAIL_LINES_MAX = 2000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const code = (value: string) => ({ params: { code: value } });

/** `ids`: comma list, trimmed, 1..100 uuids, duplicates (case-insensitive) refused -> 422 VALIDATION_ERROR on `ids`. */
export const printDetailQuerySchema = z.object({
  ids: z.string().max(PRINT_DETAIL_IDS_MAX * 40).transform((value, ctx): string[] => {
    const items = value.split(",").map((item) => item.trim()).filter((item) => item.length > 0);
    if (items.length === 0) { ctx.addIssue({ code: "custom", message: "required", ...code("required") }); return z.NEVER; }
    if (!items.every((item) => UUID.test(item))) { ctx.addIssue({ code: "custom", message: "invalid", ...code("invalid") }); return z.NEVER; }
    if (items.length > PRINT_DETAIL_IDS_MAX) { ctx.addIssue({ code: "custom", message: "too_many", ...code("too_many") }); return z.NEVER; }
    if (new Set(items.map((item) => item.toLowerCase())).size !== items.length) { ctx.addIssue({ code: "custom", message: "duplicate", ...code("duplicate") }); return z.NEVER; }
    return items;
  }),
}).strict();

export type PrintDetailStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";

export type PrintDetailLine = {
  position: number;
  kind: "STONE" | "SETTLEMENT";
  side: "SOURCE" | "RESULT" | null;
  stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  stoneCode: string; lot: string; stockId: string | null;
  location: string | null; fromLocation: string | null; toLocation: string | null;
  certificate: string;
  pcs: number | null; weightCt: string | null;
  priceUnit: string | null;
  unitPrice: string | null; amount: string | null;
  refDocNo: string | null; refCurrency: string | null; exchangeRate: string | null;
  paidAmountDoc: string | null; paidAmount: string | null;
  remark: string;
};
export type PrintDetailTotals = { pcs: number | null; weightCt: string | null; amount: string | null; grandTotal: string | null };
export type PrintDetailDocument = {
  id: string; docNo: string; docDate: string; status: PrintDetailStatus; partyName: string | null; currency: string | null;
  createdAt: string; submittedByName: string | null; totals: PrintDetailTotals; lines: PrintDetailLine[];
};
export type PrintDetailHeader = Omit<PrintDetailDocument, "lines">;
export type PrintDetailResult = { documents: PrintDetailDocument[]; missingIds: string[]; lineCount: number };

export const printTooLarge = () => new AppError(422, "PRINT_TOO_LARGE", { limit: PRINT_DETAIL_LINES_MAX });

export function certificateOf(type: string | null | undefined, no: string | null | undefined): string {
  return `${type ?? ""} ${no ?? ""}`.trim();
}

/** A STONE line with every optional field defaulted. */
export function stoneLine(fields: Partial<PrintDetailLine> & { position: number }): PrintDetailLine {
  return {
    kind: "STONE", side: null,
    stone: "", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", stoneCode: "", lot: "", stockId: null,
    location: null, fromLocation: null, toLocation: null, certificate: "", pcs: null, weightCt: null, priceUnit: null, unitPrice: null, amount: null,
    refDocNo: null, refCurrency: null, exchangeRate: null, paidAmountDoc: null, paidAmount: null, remark: "",
    ...fields,
  };
}

/** A SETTLEMENT line (receivable): stone fields empty, quantities null. */
export function settlementLine(fields: Pick<PrintDetailLine, "position" | "refDocNo" | "refCurrency" | "exchangeRate" | "paidAmountDoc" | "paidAmount" | "remark">): PrintDetailLine {
  return { ...stoneLine({ position: fields.position }), ...fields, kind: "SETTLEMENT" };
}

/** Documents in `ids` order (case-insensitive), lines in statement order, missing ids as given. Pure. */
export function assemblePrintDetail(ids: readonly string[], headers: readonly PrintDetailHeader[], lines: readonly { documentId: string; line: PrintDetailLine }[]): PrintDetailResult {
  if (lines.length > PRINT_DETAIL_LINES_MAX) throw printTooLarge();
  const byId = new Map(headers.map((header) => [header.id.toLowerCase(), header]));
  const linesOf = new Map<string, PrintDetailLine[]>();
  for (const { documentId, line } of lines) {
    const key = documentId.toLowerCase();
    const list = linesOf.get(key);
    if (list) list.push(line); else linesOf.set(key, [line]);
  }
  const documents: PrintDetailDocument[] = [];
  const missingIds: string[] = [];
  for (const id of ids) {
    const header = byId.get(id.toLowerCase());
    if (!header) { missingIds.push(id); continue; }
    documents.push({ ...header, lines: linesOf.get(id.toLowerCase()) ?? [] });
  }
  return { documents, missingIds, lineCount: lines.length };
}

/** Lower-cased distinct ids for the SQL `= ANY($1::uuid[])`. */
export const sqlIds = (ids: readonly string[]) => [...new Set(ids.map((id) => id.toLowerCase()))];

/** Totals from the returned lines (documents without stored totals, e.g. Stock Adjustment). */
export function lineTotals(lines: readonly PrintDetailLine[]): Pick<PrintDetailTotals, "pcs" | "weightCt"> {
  return {
    pcs: lines.reduce((total, line) => total + (line.pcs ?? 0), 0),
    weightCt: lines.reduce((total, line) => total.plus(line.weightCt ?? 0), new Decimal(0)).toFixed(3),
  };
}

/** The columns every header statement selects (`id`, `doc_no`, `doc_date` as text, `status`, `created_at`, `submitted_by_name`). */
export type PrintHeaderRow = { id: string; doc_no: string; doc_date: string; status: string; created_at: Date; submitted_by_name: string | null };

export function headerOf(row: PrintHeaderRow, rest: Pick<PrintDetailHeader, "partyName" | "currency" | "totals">): PrintDetailHeader {
  return {
    id: row.id, docNo: row.doc_no, docDate: row.doc_date, status: row.status as PrintDetailStatus, ...rest,
    createdAt: row.created_at.toISOString(), submittedByName: row.submitted_by_name,
  };
}
