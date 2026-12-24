import { z } from "zod";
import { toTradeDocumentInput } from "@/features/quotation/api";
import { dec, div, mul, toFixed } from "@/features/quotation/lib/decimal";
import { emptyLine, emptyQuotation, newKey } from "@/features/quotation/lib/defaults";
import { isFilledLine, lineSchema, tradeDocumentRules, tradeDocumentShape, type PhotoRef, type QuotationLine } from "@/features/quotation/schema";
import { lotPhotos } from "@/features/trade-document/customer-stock";
import type { FromStockItem } from "@/features/trade-document/from-stock-api";
import { APPROVAL_DOC_STATUSES } from "@/features/trade-document/flow-status";
import { lotPriceIn, type RateBook } from "@/features/trade-document/document-currency";
import type { ConfirmRequest } from "@/features/quotation/components/use-confirm";
import type { SaleMemoOutLineRef } from "./types";

export type { SaleMemoOutLineRef };

/**
 * Sale (SL) form model: UI rev 1 + SA rev 1 / ADR-0054 (owner "อนุมัติทั้งสอง" 2026-11-18). Every row is picked
 * (Q-SL-07): From Reserve (an open line of an approved Reserve of this customer in this currency, Q-SL-05) or From Stock
 * (an own-stock lot loaded by Load to Stock first, then Memo Stock lots with pending: `fromStock.lots`, ADR-0058). Picked rows are `source: "STOCK"` in the shared form, so the row
 * panel locks the copied fields; `saleSource` says which picker they came from. Only Pcs, Weight (≤ the row's cap),
 * Sale Price (> 0), the line discount and the Item Note are edited (Q-SL-06/08). UI rev 2 + SA rev 2 (ADR-0069, approved
 * 2026-12-18) adds From Memo Out: an outstanding line of an approved Memo Out of this customer in this currency, capped at
 * its outstanding quantity and cleared with the From Reserve rows on a customer / currency change.
 */

export const SALE_HREF = "/sale/sale";
export const saleHref = (id: string) => `${SALE_HREF}/${id}`;
/** A document holds at most 200 lines (C `LINES_MAX`, api-contract `lines: 1..200`). */
export const SALE_LINES_MAX = 200;
/** Document Note ≤ 250 (form-guidelines). */
export const SALE_NOTE_MAX = 250;
/** ADR-0050: Draft, Pending Approval, Approved, Revise, Rejected. */
export const SALE_STATUSES = APPROVAL_DOC_STATUSES;

/** api-contract `Source`: `STOCK` = Memo Stock lot, `OWN_STOCK` = own-stock lot (ADR-0058), `MEMO_OUT` = a Memo Out line (ADR-0069). */
export type SaleLineSource = "RESERVE" | "STOCK" | "OWN_STOCK" | "MEMO_OUT";
/** Rows tied to the customer and currency of the sale (Q-SL-05, I-02b): cleared when either changes. */
export const CUSTOMER_SOURCES = ["RESERVE", "MEMO_OUT"] as const;
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number];

/**
 * `GET /api/inventory/v1/sale/reserve-lines` row (api-contract `ReserveLineRef`): an open line of an approved Reserve.
 * Typed here from the approved contract; the REST adapter (FE-SL-004/006) returns this shape.
 */
export type SaleReserveLineRef = {
  reserveLineId: string;
  reserveId: string;
  reserveNo: string;
  reserveDate: string;
  dueDate: string;
  memoStockId: string;
  stockId: string;
  priceUnit: "PER_CT" | "PER_PCS";
  netUnitPrice: string;
  openPcs: number;
  openWeightCt: string;
  openAmount: string;
  stoneCode: string;
  stone: string;
  shape: string;
  size: string;
  color: string;
  clarity: string;
  cutting: string;
  quality: string;
  lot: string;
  location: string;
  cerType: string;
  cerNo: string;
  /** Tester list 2026-12 #2: the stock photos of an own-stock line (referenced, no copy). */
  photoIds?: string[];
};

/**
 * Referenced photos as form photos, read through the Sale photo route (≤ 5). `source` names the Reserve / Memo Out line the row was
 * picked from: before Save no Sale line links the file, so the preview URL carries it (the server checks the file belongs to it).
 */
export const refPhotos = (ids: readonly string[] | undefined, photoUrl?: (id: string) => string, source?: { reserveLineId?: string; memoOutLineId?: string }): PhotoRef[] => {
  if (!photoUrl) return [];
  const query = source?.reserveLineId ? `?reserveLineId=${encodeURIComponent(source.reserveLineId)}` : source?.memoOutLineId ? `?memoOutLineId=${encodeURIComponent(source.memoOutLineId)}` : "";
  return (ids ?? []).slice(0, 5).map((id, index) => ({ id, name: `Photo ${index + 1}`, url: `${photoUrl(id)}${query}` }));
};

/**
 * A picked row keeps its source, the source id (`reserveLineId` or `memoStockId`), the source document number (shown as
 * "from {No.}") and its cap (`stockPendingPcs` / `stockPendingWeightCt`: open reserve or pending stock), which the shared
 * row panel reads for "Pcs fills Weight". `lineId` is the saved line id sent back on update. Empty rows have none.
 */
const saleLineSchema = lineSchema.extend({
  lineId: z.string().default(""),
  saleSource: z.enum(["", "RESERVE", "STOCK", "OWN_STOCK", "MEMO_OUT"]).default(""),
  reserveLineId: z.string().default(""),
  /** sale UI rev 2: the Memo Out line of a From Memo Out row. */
  memoOutLineId: z.string().default(""),
  memoStockId: z.string().default(""),
  /** lot-based-stock: a From Stock row names its Memo Stock lot (a legacy line keeps its item id). */
  lotKey: z.string().default(""),
  sourceDocNo: z.string().default(""),
  stockPendingPcs: z.string().default(""),
  stockPendingWeightCt: z.string().default(""),
});
export type SaleLine = z.infer<typeof saleLineSchema>;

const NO_SOURCE = { lineId: "", saleSource: "", reserveLineId: "", memoOutLineId: "", memoStockId: "", lotKey: "", sourceDocNo: "", stockPendingPcs: "", stockPendingWeightCt: "" } as const;
export const emptySaleLine = (): SaleLine => ({ ...emptyLine(), ...NO_SOURCE });

/** Where a row comes from; "" for an empty (or, never on this page, a typed) row. */
export function saleLineSource(line: Partial<Pick<SaleLine, "saleSource">>): SaleLineSource | "" {
  return line.saleSource ?? "";
}

/** The cap word of each source in row errors and the row panel (ui-spec T-09). */
const CAP_WORD: Record<SaleLineSource, string> = { RESERVE: "reserved", STOCK: "available", OWN_STOCK: "available", MEMO_OUT: "outstanding" };

/**
 * Row rules (form-guidelines, Q-SL-06/08): every filled row is picked; Pcs or Weight > 0 and each ≤ the row's cap; Sale
 * Price required > 0.
 */
export function saleLineRules(lines: readonly SaleLine[], ctx: z.RefinementCtx) {
  lines.forEach((line, index) => {
    if (!isFilledLine(line)) return;
    const issue = (field: "pcs" | "weightCt" | "unitPrice", message: string) => ctx.addIssue({ code: "custom", path: ["lines", index, field], message });
    const source = saleLineSource(line);
    if (source === "") {
      issue("pcs", "Pick this item From Reserve, From Memo Out or From Stock");
      return;
    }
    const pcs = dec(line.pcs);
    const weight = dec(line.weightCt);
    if (pcs <= dec(0) && weight <= dec(0)) issue("pcs", "Enter the quantity");
    const capPcs = line.stockPendingPcs || "0";
    const capWeight = line.stockPendingWeightCt || "0";
    if (pcs > dec(capPcs)) issue("pcs", `More than the ${CAP_WORD[source]} ${capPcs} pcs`);
    if (weight > dec(capWeight)) issue("weightCt", `More than the ${CAP_WORD[source]} ${capWeight} ct`);
    if (dec(line.unitPrice) <= dec(0)) issue("unitPrice", "Enter the sale price");
  });
}

export const saleSchema = z
  .object({
    ...tradeDocumentShape,
    lines: z.array(saleLineSchema).max(SALE_LINES_MAX, `Up to ${SALE_LINES_MAX} rows`),
    documentNote: z.string().max(SALE_NOTE_MAX, `Up to ${SALE_NOTE_MAX} characters`),
    statusReason: z.string().optional(),
    status: z.enum(SALE_STATUSES),
    customerId: z.string().min(1, "Required"),
    shippingAddressId: z.string().min(1, "Required"),
    invoiceAddressId: z.string().min(1, "Required"),
  })
  .superRefine((value, ctx) => {
    tradeDocumentRules(value, ctx);
    saleLineRules(value.lines, ctx);
  });

export type SaleFormValues = z.infer<typeof saleSchema>;

/** A new sale: today, five empty rows, the company currency once options load. */
export function emptySale(): SaleFormValues {
  const q = emptyQuotation();
  return { ...q, status: "DRAFT", lines: q.lines.map(() => emptySaleLine()) };
}

/**
 * An open Reserve line → a From Reserve row (P-01, Q-SL-05/08): Stock ID, lot, location, stone and certificate copied and
 * locked; Pcs and Weight start at the open quantity (the cap); Sale Price starts at the Reserve's net unit price (after
 * its line discount) at 2 dp.
 */
export function reserveLineToSaleLine(row: SaleReserveLineRef, photoUrl?: (id: string) => string): SaleLine {
  return {
    ...emptySaleLine(),
    key: newKey(),
    source: "STOCK",
    stockId: row.stockId,
    photos: refPhotos(row.photoIds, photoUrl, { reserveLineId: row.reserveLineId }),
    lot: row.lot,
    stoneCode: row.stoneCode,
    locationId: row.location,
    stone: row.stone,
    shape: row.shape,
    size: row.size,
    color: row.color,
    clarity: row.clarity,
    cutting: row.cutting,
    quality: row.quality,
    cerType: row.cerType,
    cerNo: row.cerNo,
    pcs: String(row.openPcs),
    weightCt: toFixed(dec(row.openWeightCt), 3),
    priceUnit: row.priceUnit,
    unitPrice: toFixed(dec(row.netUnitPrice), 2),
    saleSource: "RESERVE",
    reserveLineId: row.reserveLineId,
    memoStockId: row.memoStockId,
    sourceDocNo: row.reserveNo,
    stockPendingPcs: String(row.openPcs),
    stockPendingWeightCt: row.openWeightCt,
  };
}

/**
 * An outstanding Memo Out line → a From Memo Out row (P-03, T-09b): stone, lot, location and certificate copied and locked; Pcs
 * and Weight start at the outstanding quantity (the cap); Sale Price starts at the Memo Out line's net unit price at 2 dp
 * (editable). A lot line has no Stock ID.
 */
export function memoOutLineToSaleLine(row: SaleMemoOutLineRef, photoUrl?: (id: string) => string): SaleLine {
  return {
    ...emptySaleLine(),
    key: newKey(),
    source: "STOCK",
    stockId: row.stockId,
    photos: refPhotos(row.photoIds, photoUrl, { memoOutLineId: row.memoOutLineId }),
    lot: row.lot,
    stoneCode: row.stoneCode,
    locationId: row.location,
    stone: row.stone,
    shape: row.shape,
    size: row.size,
    color: row.color,
    clarity: row.clarity,
    cutting: row.cutting,
    quality: row.quality,
    cerType: row.cerType,
    cerNo: row.cerNo,
    pcs: String(row.outstandingPcs),
    weightCt: toFixed(dec(row.outstandingWeightCt), 3),
    priceUnit: row.priceUnit,
    unitPrice: toFixed(dec(row.netUnitPrice), 2),
    saleSource: "MEMO_OUT",
    memoOutLineId: row.memoOutLineId,
    sourceDocNo: row.memoOutNo,
    stockPendingPcs: String(row.outstandingPcs),
    stockPendingWeightCt: row.outstandingWeightCt,
  };
}

/** P-03c Amount: the Memo Out line's net unit price × its outstanding Pcs or Weight (by price unit), 2 dp. */
export function memoOutLineAmount(row: Pick<SaleMemoOutLineRef, "netUnitPrice" | "priceUnit" | "outstandingPcs" | "outstandingWeightCt">): string {
  const qty = row.priceUnit === "PER_PCS" ? dec(row.outstandingPcs) : dec(row.outstandingWeightCt);
  return toFixed(mul(dec(row.netUnitPrice), qty), 2);
}

/** What the Sale Price prefill needs from the header (ADR-0058 D7). */
export type SalePriceContext = { currency: string; exchangeRate: string; companyCurrency?: string; book?: RateBook };

/**
 * An own-stock lot's Sale Price (company currency per price unit) as the document's unit price: as is in the company currency,
 * else divided by the Selling Rate (2 dp, half-up); "" when the lot has none or the rate is not known yet. Always editable.
 */
export function ownSalePrice(item: Pick<FromStockItem, "source"> & { salePrice?: string | null }, context: SalePriceContext): string {
  if (!item.salePrice || dec(item.salePrice) <= dec(0)) return "";
  // A Memo Stock lot carries the memo's price in the memo's currency: as is in that currency, else converted at the rates
  // (INV-20261214-002); empty while the rates are not known.
  if (item.source !== "OWN_STOCK") return lotPriceIn({ salePrice: item.salePrice, saleCurrency: (item as { saleCurrency?: string | null }).saleCurrency }, context, context.book);
  if (context.companyCurrency && context.currency === context.companyCurrency) return toFixed(dec(item.salePrice), 2);
  const rate = dec(context.exchangeRate || "0");
  return rate > dec(0) ? toFixed(div(dec(item.salePrice), rate), 2) : "";
}

/**
 * A lot (own stock or Memo Stock) → a From Stock row (P-02, as Reserve / Memo Out): the full available as the starting quantity
 * (the cap), the lot's real Location, `lotKey` and no Stock ID (a lot line has none, `""`). An own-stock row prefills its Sale
 * Price when known; a Memo Stock row leaves it empty for the user to type (TC-SL-05).
 */
export function lotToSaleLine(item: FromStockItem, price?: SalePriceContext, photoUrl?: (id: string) => string): SaleLine {
  const source: SaleLineSource = item.source === "OWN_STOCK" ? "OWN_STOCK" : "STOCK";
  return {
    ...emptySaleLine(),
    key: newKey(),
    source: "STOCK",
    stockId: "",
    photos: lotPhotos(item, photoUrl),
    lot: item.lot,
    locationId: item.location,
    // INV-20261204-002 E-3: the picked lot's stone code shows on the row and in its panel before Save.
    stoneCode: item.stoneCode ?? "",
    stone: item.stone,
    shape: item.shape,
    size: item.size,
    color: item.color,
    clarity: item.clarity,
    cutting: item.cutting,
    quality: item.quality,
    cerType: item.cerType,
    cerNo: item.cerNo,
    pcs: String(item.pendingPcs),
    weightCt: toFixed(dec(item.pendingWeightCt), 3),
    priceUnit: item.priceUnit === "PER_PCS" ? "PER_PCS" : "PER_CT",
    unitPrice: price ? ownSalePrice(item, price) : "",
    saleSource: source,
    lotKey: item.lotKey,
    sourceDocNo: item.ref.docNo,
    stockPendingPcs: String(item.pendingPcs),
    stockPendingWeightCt: item.pendingWeightCt,
  };
}

/**
 * From Reserve and From Memo Out are blocked with a toast until a customer and a currency are chosen (T-02, T-02b). From Stock is not tied to
 * either (T-03, Q-RS-06 rule).
 */
export function salePickerBlocked(values: Pick<SaleFormValues, "customerId" | "currency">): string | null {
  if (!values.customerId) return "Choose a customer first";
  if (!values.currency) return "Choose a currency first";
  return null;
}

const asSale = (line: QuotationLine) => line as Partial<SaleLine>;

const SOURCE_LINE_ID = { RESERVE: "reserveLineId", MEMO_OUT: "memoOutLineId" } as const satisfies Record<CustomerSource, keyof SaleLine>;

/** Source lines of one customer picker already on the form (its dialog leaves them out). */
export const pickedSourceLineIds = (lines: readonly QuotationLine[], source: CustomerSource) =>
  new Set(
    lines.flatMap((line) => {
      const id = asSale(line)[SOURCE_LINE_ID[source]];
      return asSale(line).saleSource === source && id ? [id] : [];
    }),
  );

/** Reserve lines already on the form (Add From Reserve leaves them out). */
export const pickedReserveLineIds = (lines: readonly QuotationLine[]) => pickedSourceLineIds(lines, "RESERVE");
/** Memo Out lines already on the form (Add From Memo Out leaves them out). */
export const pickedMemoOutLineIds = (lines: readonly QuotationLine[]) => pickedSourceLineIds(lines, "MEMO_OUT");

/** Lots already on the form as From Stock rows (Add From Stock leaves them out by `lotKey`; Reserve rows don't count). */
export const pickedStockIds = (lines: readonly QuotationLine[]) =>
  new Set(lines.flatMap((line) => ((asSale(line).saleSource === "STOCK" || asSale(line).saleSource === "OWN_STOCK") && asSale(line).lotKey ? [asSale(line).lotKey!] : [])));

const sourceRowCount = (lines: readonly QuotationLine[], sources: readonly CustomerSource[]) =>
  lines.filter((line) => (sources as readonly string[]).includes(asSale(line).saleSource ?? "")).length;

/** From Reserve rows on the form. */
export const reserveRowCount = (lines: readonly QuotationLine[]) => sourceRowCount(lines, ["RESERVE"]);
/** From Memo Out rows on the form. */
export const memoOutRowCount = (lines: readonly QuotationLine[]) => sourceRowCount(lines, ["MEMO_OUT"]);

/** The rows of the given customer sources emptied; null when there is nothing to clear. */
export function clearSourceRows(lines: readonly SaleLine[], sources: readonly CustomerSource[] = CUSTOMER_SOURCES): SaleLine[] | null {
  if (sourceRowCount(lines, sources) === 0) return null;
  return lines.map((line) => ((sources as readonly string[]).includes(line.saleSource) ? emptySaleLine() : line));
}

/**
 * Q-SL-05: a new customer or currency empties the From Reserve rows (they belong to that customer's reserve in that
 * currency); From Stock rows stay. null when there is nothing to clear.
 */
export const clearReserveRows = (lines: readonly SaleLine[]) => clearSourceRows(lines, ["RESERVE"]);
/** I-02b: as From Reserve, the From Memo Out rows go on a customer / currency change. */
export const clearMemoOutRows = (lines: readonly SaleLine[]) => clearSourceRows(lines, ["MEMO_OUT"]);

/** Rows a customer / currency change removes, per picker. A number is From Reserve rows only. */
export type CustomerRowCount = number | { reserve: number; memoOut: number };

/** TC-SL-07 / I-02b: asked before a customer / currency change removes From Reserve or From Memo Out rows. */
export function saleHeaderChangeConfirm(count: CustomerRowCount, field: "customer" | "currency", recalculate?: { from: string; to: string }): ConfirmRequest {
  const counts = typeof count === "number" ? { reserve: count, memoOut: 0 } : count;
  const total = counts.reserve + counts.memoOut;
  const rows = `${total} ${total === 1 ? "row" : "rows"}`;
  const kinds = [counts.reserve > 0 && "From Reserve", counts.memoOut > 0 && "From Memo Out"].filter(Boolean).join(" and ");
  const removal = total > 0 ? `This removes the ${rows} taken ${kinds}. Rows taken From Stock stay.` : "";
  // INV-20261214-002 (owner 2026-12-15): Recalculate / Cancel; Cancel puts the previous currency back.
  if (recalculate) {
    const prices = `Prices are in ${recalculate.from}. Recalculate them in ${recalculate.to} at the new exchange rate? Cancel keeps ${recalculate.from}.`;
    return {
      title: field === "customer" ? "Change the customer?" : "Recalculate prices?",
      body: removal ? `${removal} ${prices}` : prices,
      cancelLabel: "Cancel",
      confirmLabel: "Recalculate",
      confirmVariant: "primary",
    };
  }
  return {
    title: `Change the ${field}?`,
    body: removal,
    cancelLabel: field === "currency" ? "Cancel" : `Keep ${field}`,
    confirmLabel: `Change ${field}`,
  };
}

/**
 * Row panel note under Pcs / Weight (T-09, T-09b): "Reserved x pcs / y ct · {Reserve No.}", "Out x pcs / y ct · {Memo Out No.}"
 * or "Available x pcs / y ct".
 */
export function saleStockNote(line: Partial<SaleLine>): string | null {
  const cap = `${line.stockPendingPcs || "0"} pcs / ${line.stockPendingWeightCt || "0"} ct`;
  const doc = line.sourceDocNo ? ` · ${line.sourceDocNo}` : "";
  if (line.saleSource === "RESERVE") return `Reserved ${cap}${doc}`;
  if (line.saleSource === "MEMO_OUT") return `Out ${cap}${doc}`;
  if (line.saleSource === "STOCK" || line.saleSource === "OWN_STOCK") return `Available ${cap}`;
  return null;
}

/** Row panel title tag: "From Memo Out" on a Memo Out row; null keeps the shared "From stock". */
export function saleSourceTag(line: Partial<SaleLine>): string | null {
  return line.saleSource === "MEMO_OUT" ? "From Memo Out" : null;
}

/** The table's first column (T-06, T-06b): the Stock ID (none on a lot line) with "from {Reserve / Memo Out / Memo Receive No.}". Display only. */
export function saleTableLine<T extends QuotationLine>(line: T): T {
  const row = line as T & Partial<SaleLine>;
  if (!isFilledLine(line) || !row.sourceDocNo) return line;
  return { ...line, stockId: line.stockId ? `${line.stockId} · from ${row.sourceDocNo}` : `from ${row.sourceDocNo}` };
}

/**
 * Form values → `SaleInput` (api-contract): the shared header and summary mapping (as Reserve), the customer and
 * addresses, and per filled row only the contract `LineInput` fields.
 */
export function toSaleInput(values: SaleFormValues) {
  const { lines: sharedLines, ...header } = toTradeDocumentInput(values);
  const filled = values.lines.filter(isFilledLine);
  return {
    ...header,
    customerId: values.customerId,
    shippingAddressId: values.shippingAddressId,
    invoiceAddressId: values.invoiceAddressId,
    lines: filled.map((line, index) => {
      const shared = sharedLines[index]!;
      const source = line.saleSource as SaleLineSource;
      return {
        ...(line.lineId ? { id: line.lineId } : {}),
        source,
        // A lot pick sends `lotKey`; a legacy stock line keeps its `memoStockId` (inventory accepts both).
        // ADR-0069: a From Memo Out row names only its Memo Out line; master supplies the stone fields at Save.
        ...(source === "RESERVE"
          ? { reserveLineId: line.reserveLineId }
          : source === "MEMO_OUT"
            ? { memoOutLineId: line.memoOutLineId }
            : line.lotKey
              ? { lotKey: line.lotKey }
              : { memoStockId: line.memoStockId }),
        pcs: shared.pcs,
        weightCt: shared.weightCt,
        unitPrice: shared.unitPrice,
        discount: shared.discount,
        itemNote: shared.itemNote,
        photoIds: shared.photoIds,
      };
    }),
  };
}
export type SaleInput = ReturnType<typeof toSaleInput>;
