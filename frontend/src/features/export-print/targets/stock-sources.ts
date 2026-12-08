import { toFixed } from "@/features/quotation/lib/decimal";
import type { DocumentSource, DocumentTargetId, SourceLine } from "./documents";

/**
 * FE-EP-006 adapters for the non-Quotation-shaped documents: Payable / Receivable (T4 settlement rows), Load to Stock
 * (T2), Merge/Split, Stock Adjustment, Stock Transfer Location (T3). Inputs are the pages' own loaded values.
 */

type Attrs = { stoneCode?: string | null; stone?: string | null; shape?: string | null; size?: string | null; color?: string | null; clarity?: string | null; cutting?: string | null; quality?: string | null; lot?: string | null; cerType?: string | null; cerNo?: string | null };

const clean = (value: string | null | undefined) => (value ?? "").trim();
export const attrsDetails = (attrs: Attrs) => [attrs.shape, attrs.size, attrs.color, attrs.quality, attrs.clarity, attrs.cutting].map(clean).filter(Boolean).join(" · ");

function stoneParts(attrs: Attrs, lot?: string | null): Pick<SourceLine, "lot" | "stone" | "details" | "certificate" | "stoneCode"> {
  return {
    lot: clean(lot ?? attrs.lot),
    stone: clean(attrs.stone) || clean(attrs.stoneCode),
    details: attrsDetails(attrs),
    certificate: [clean(attrs.cerType), clean(attrs.cerNo)].filter(Boolean).join(" "),
    stoneCode: clean(attrs.stoneCode),
  };
}

const priceUnit = (unit: string | null | undefined): SourceLine["priceUnit"] => (unit === "PER_CT" || unit === "CT" ? "CT" : unit === "PER_PCS" || unit === "PCS" ? "PCS" : null);

type Header = { docNo?: string | null; status?: string | null; docDate: string; ref?: string | null; note?: string | null };

// ---- T4 settlement ----

export type SettlementRowValues = { docNo: string; docDate: string; dueDate?: string | null; currency: string; rate: string; outstanding: string; outstandingDoc?: string; amount: string; remark?: string };

export function settlementSource(
  target: Extract<DocumentTargetId, "payable" | "receivable">,
  header: Header & { currency: string; partyName: string | null; sales?: string | null },
  rows: readonly SettlementRowValues[],
  grandTotal: string,
): DocumentSource {
  return {
    target,
    docNo: header.docNo ?? "",
    status: header.status ?? null,
    docDate: header.docDate,
    sales: header.sales ?? null,
    party: header.partyName ? { name: header.partyName, lines: [] } : null,
    currency: header.currency,
    ref: header.ref || null,
    lines: rows.map((row) => ({
      docNo: row.docNo,
      docDate: row.docDate,
      dueDate: row.dueDate || null,
      currency: row.currency,
      docAmount: row.outstandingDoc ?? null,
      outstanding: row.outstanding,
      paid: row.amount,
      rate: row.rate,
      amount: row.amount,
      ref: "",
      remark: row.remark ?? "",
    })),
    summary: [],
    grandTotal,
    note: header.note ?? null,
  };
}

// ---- T2 Load to Stock ----

export type LoadRow = { attrs: Attrs; pcs: string; weightCt: string; location: string; photoIds: readonly string[]; unit: string; unitCost: string; cost: string; itemNote?: string };

export function loadToStockSource(header: Header & { currency: string | null; partyName: string | null; sales?: string | null }, rows: readonly LoadRow[], total: string, photoUrl: (id: string) => string): DocumentSource {
  return {
    target: "load-to-stock",
    docNo: header.docNo ?? "",
    status: header.status ?? null,
    docDate: header.docDate,
    sales: header.sales ?? null,
    party: header.partyName ? { name: header.partyName, lines: [] } : null,
    currency: header.currency,
    ref: header.ref || null,
    lines: rows.map((row) => ({
      ...stoneParts(row.attrs),
      photo: row.photoIds[0] ? photoUrl(row.photoIds[0]) : null,
      location: row.location,
      pcs: row.pcs || null,
      weightCt: row.weightCt || null,
      unitPrice: row.unitCost,
      priceUnit: priceUnit(row.unit),
      amount: row.cost,
      remark: row.itemNote ?? "",
    })),
    summary: [],
    grandTotal: total,
    note: header.note ?? null,
  };
}

// ---- T3 stock movement ----

export type MovementLine = { attrs: Attrs; lot?: string | null; pcs: string | number | null; weightCt: string | null; location?: string; from?: string; to?: string; side?: "Source" | "Result"; photo?: string | null; remark?: string };

export function movementSource(target: Extract<DocumentTargetId, "merge-split" | "stock-adjustment" | "stock-transfer-location">, header: Header, lines: readonly MovementLine[]): DocumentSource {
  return {
    target,
    docNo: header.docNo ?? "",
    status: header.status ?? null,
    docDate: header.docDate,
    ref: header.ref || null,
    lines: lines.map((line) => ({
      ...stoneParts(line.attrs, line.lot),
      photo: line.photo ?? null,
      location: line.location ?? "",
      from: line.from ?? "",
      to: line.to ?? "",
      side: line.side ?? "",
      pcs: line.pcs,
      weightCt: line.weightCt,
      remark: line.remark ?? "",
    })),
    note: header.note ?? null,
  };
}

export const decText = (value: Parameters<typeof toFixed>[0], places = 2) => toFixed(value, places);
