import { HttpStatus } from "@nestjs/common";
import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { partnerException } from "./errors";
import type { Tx } from "./persistence";

/**
 * export-print SA rev 1 api-contract §3 / ADR-0066 (BE-EP-003): `<doc>.printDetail({ ids })`, the Daybook Report · Detail read
 * of the nine master documents. 1..100 distinct ids; ONE header statement on the primary key and ONE line statement on each
 * line table's `(<doc>_id, position)` unique index with `LIMIT 2001`, so the statement count is 2 whatever the number of
 * documents or lines (1 when no id is found). More than 2,000 lines -> 422 `PRINT_TOO_LARGE`, no partial result. Ids that are
 * unknown or soft deleted come back in `missingIds`; the documents keep the order of `ids`. No photos, no review notes.
 */
export const PRINT_DETAIL_IDS_MAX = 100;
export const PRINT_DETAIL_LINES_MAX = 2000;

export const printDetailInputSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(PRINT_DETAIL_IDS_MAX).superRefine((ids, ctx) => {
    if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) ctx.addIssue({ code: "custom", params: { code: "duplicate" }, message: "duplicate" });
  }),
}).strict();
export type PrintDetailInput = z.output<typeof printDetailInputSchema>;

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
  id: string; docNo: string; docDate: string;
  status: PrintDetailStatus;
  partyName: string | null;
  currency: string | null;
  createdAt: string;
  submittedByName: string | null;
  totals: PrintDetailTotals;
  lines: PrintDetailLine[];
};

export type PrintDetailResult = { documents: PrintDetailDocument[]; missingIds: string[]; lineCount: number };

export const printTooLarge = () => partnerException("PRINT_TOO_LARGE", HttpStatus.UNPROCESSABLE_ENTITY, null, { limit: PRINT_DETAIL_LINES_MAX });

/** `{type} {no}` trimmed, "" when both are empty. */
export function certificateOf(type: string | null | undefined, no: string | null | undefined): string {
  return `${type ?? ""} ${no ?? ""}`.trim();
}

const EMPTY_SETTLEMENT = { refDocNo: null, refCurrency: null, exchangeRate: null, paidAmountDoc: null, paidAmount: null } as const;

/** A STONE line with every optional field defaulted (normalized shape, api-contract §3). */
export function stoneLine(fields: Partial<PrintDetailLine> & { position: number }): PrintDetailLine {
  return {
    kind: "STONE", side: null,
    stone: "", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", stoneCode: "", lot: "", stockId: null,
    location: null, fromLocation: null, toLocation: null, certificate: "", pcs: null, weightCt: null, priceUnit: null, unitPrice: null, amount: null,
    ...EMPTY_SETTLEMENT, remark: "",
    ...fields,
  };
}

/** A SETTLEMENT line (payable / receivable): stone fields empty, quantities null. */
export function settlementLine(fields: Pick<PrintDetailLine, "position" | "refDocNo" | "refCurrency" | "exchangeRate" | "paidAmountDoc" | "paidAmount" | "remark">): PrintDetailLine {
  return { ...stoneLine({ position: fields.position }), ...fields, kind: "SETTLEMENT" };
}

export type PrintDetailHeader = Omit<PrintDetailDocument, "lines">;

/**
 * Puts headers and lines together: documents in `ids` order (case-insensitive id match), lines in the order the statement
 * returned them, missing ids as given. Pure (no query).
 */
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

/**
 * One master document type: fixed table / column names (never caller text). `party` is the header's name snapshot column;
 * `kind` picks the line columns. `lineLocation` / `lineStockId` are false where the line table has no such column.
 */
export type MasterPrintSpec = {
  table: string; lineTable: string; parentColumn: string; party: string;
  kind: "STONE" | "SETTLEMENT";
  lineLocation?: boolean; lineStockId?: boolean;
};

export const MASTER_PRINT_SPECS = {
  quotation: { table: "quotation", lineTable: "quotation_line", parentColumn: "quotation_id", party: "customer_name_snapshot", kind: "STONE" },
  reserve: { table: "reserve", lineTable: "reserve_line", parentColumn: "reserve_id", party: "customer_name_snapshot", kind: "STONE" },
  memoOut: { table: "memo_out", lineTable: "memo_out_line", parentColumn: "memo_out_id", party: "customer_name_snapshot", kind: "STONE" },
  memoOutReturn: { table: "memo_out_return", lineTable: "memo_out_return_line", parentColumn: "memo_out_return_id", party: "customer_name_snapshot", kind: "STONE", lineStockId: false },
  memoReceive: { table: "memo_receive", lineTable: "memo_receive_line", parentColumn: "memo_receive_id", party: "vendor_name_snapshot", kind: "STONE", lineLocation: false },
  memoReturn: { table: "memo_return", lineTable: "memo_return_line", parentColumn: "memo_return_id", party: "vendor_name_snapshot", kind: "STONE" },
  purchaseOrder: { table: "purchase_order", lineTable: "purchase_order_line", parentColumn: "purchase_order_id", party: "vendor_name_snapshot", kind: "STONE", lineStockId: false },
  purchase: { table: "purchase", lineTable: "purchase_line", parentColumn: "purchase_id", party: "vendor_name_snapshot", kind: "STONE" },
  payable: { table: "payable", lineTable: "payable_line", parentColumn: "payable_id", party: "vendor_name_snapshot", kind: "SETTLEMENT" },
} as const satisfies Record<string, MasterPrintSpec>;

type HeaderRow = {
  id: string; doc_no: string; doc_date: string; status: string; party_name: string; currency_code: string; created_at: Date; submitted_by_name: string | null;
  total_pcs: number | null; total_weight_ct: string | null; amount: string | null; grand_total: string;
};
type StoneRow = {
  document_id: string; position: number; stone: string; shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  stone_code: string; lot: string; stock_id: string | null; location: string | null; cer_type: string; cer_no: string; pcs: number; weight_ct: string;
  price_unit: string; unit_price: string; amount: string; remark: string;
};
type SettlementRow = {
  document_id: string; position: number; ref_doc_no: string; ref_currency: string; exchange_rate: string; paid_amount_doc: string; paid_amount: string; remark: string;
};

const ident = (name: string) => Prisma.raw(`"${name}"`);

/** The two statements of a master `printDetail` (BE-EP-003). `ids` are validated uuids (router schema). */
export async function loadMasterPrintDetail(client: Pick<Tx, "$queryRaw">, spec: MasterPrintSpec, ids: readonly string[]): Promise<PrintDetailResult> {
  const unique = [...new Set(ids.map((id) => id.toLowerCase()))];
  const stone = spec.kind === "STONE";
  const headers = await client.$queryRaw<HeaderRow[]>(Prisma.sql`
    SELECT h."id"::text AS "id", h."doc_no", to_char(h."doc_date", 'YYYY-MM-DD') AS "doc_date", h."status", h.${ident(spec.party)} AS "party_name",
      h."currency_code", h."created_at", h."submitted_by_name",
      ${stone ? Prisma.sql`h."total_pcs", h."total_weight_ct"::text AS "total_weight_ct", h."subtotal"::text AS "amount",`
        : Prisma.sql`NULL::int AS "total_pcs", NULL::text AS "total_weight_ct", h."grand_total"::text AS "amount",`}
      h."grand_total"::text AS "grand_total"
    FROM "partner".${ident(spec.table)} h
    WHERE h."id" = ANY(${unique}::uuid[]) AND h."deleted_at" IS NULL`);
  if (headers.length === 0) return assemblePrintDetail(ids, [], []);
  const found = headers.map((header) => header.id);
  const parent = ident(spec.parentColumn);
  const lines: { documentId: string; line: PrintDetailLine }[] = [];
  if (stone) {
    const rows = await client.$queryRaw<StoneRow[]>(Prisma.sql`
      SELECT l.${parent}::text AS "document_id", l."position", l."stone", l."shape", l."size", l."color", l."clarity", l."cutting", l."quality",
        l."stone_code_snapshot" AS "stone_code", l."lot", ${spec.lineStockId === false ? Prisma.sql`NULL::text` : Prisma.sql`l."stock_id"`} AS "stock_id",
        ${spec.lineLocation === false ? Prisma.sql`NULL::text` : Prisma.sql`l."location"`} AS "location", l."cer_type", l."cer_no", l."pcs",
        l."weight_ct"::text AS "weight_ct", l."price_unit", l."unit_price"::text AS "unit_price", l."amount"::text AS "amount", l."item_note" AS "remark"
      FROM "partner".${ident(spec.lineTable)} l
      WHERE l.${parent} = ANY(${found}::uuid[])
      ORDER BY l.${parent}, l."position"
      LIMIT ${PRINT_DETAIL_LINES_MAX + 1}`);
    for (const row of rows) {
      lines.push({ documentId: row.document_id, line: stoneLine({
        position: Number(row.position), stone: row.stone, shape: row.shape, size: row.size, color: row.color, clarity: row.clarity, cutting: row.cutting,
        quality: row.quality, stoneCode: row.stone_code, lot: row.lot, stockId: row.stock_id || null, location: row.location,
        certificate: certificateOf(row.cer_type, row.cer_no), pcs: Number(row.pcs), weightCt: row.weight_ct, priceUnit: row.price_unit,
        unitPrice: row.unit_price, amount: row.amount, remark: row.remark,
      }) });
    }
  } else {
    const rows = await client.$queryRaw<SettlementRow[]>(Prisma.sql`
      SELECT l.${parent}::text AS "document_id", l."position", l."purchase_doc_no_snapshot" AS "ref_doc_no", l."purchase_currency_code" AS "ref_currency",
        l."exchange_rate"::text AS "exchange_rate", l."paid_amount_doc"::text AS "paid_amount_doc", l."paid_amount"::text AS "paid_amount", l."remark"
      FROM "partner".${ident(spec.lineTable)} l
      WHERE l.${parent} = ANY(${found}::uuid[])
      ORDER BY l.${parent}, l."position"
      LIMIT ${PRINT_DETAIL_LINES_MAX + 1}`);
    for (const row of rows) {
      lines.push({ documentId: row.document_id, line: settlementLine({
        position: Number(row.position), refDocNo: row.ref_doc_no, refCurrency: row.ref_currency.trim(), exchangeRate: row.exchange_rate,
        paidAmountDoc: row.paid_amount_doc, paidAmount: row.paid_amount, remark: row.remark,
      }) });
    }
  }
  return assemblePrintDetail(ids, headers.map((row) => ({
    id: row.id, docNo: row.doc_no, docDate: row.doc_date, status: row.status as PrintDetailStatus, partyName: row.party_name, currency: row.currency_code.trim(),
    createdAt: row.created_at.toISOString(), submittedByName: row.submitted_by_name,
    totals: { pcs: row.total_pcs === null ? null : Number(row.total_pcs), weightCt: row.total_weight_ct, amount: row.amount, grandTotal: row.grand_total },
  })), lines);
}
