import { amountInWords } from "../model/amount-words";
import type { Cell, DocColumn, DocumentPrint, Pair } from "../model/doc";
import * as f from "../model/format";
import type { ColumnOption, ExportSettings, IncludeOption, TargetDef } from "../model/settings";
import { companyLines, logoUrl, type PrintContext } from "../data/reads";

/**
 * FE-EP-002 / FE-EP-006 V1 document targets (ui-spec "V1 Document columns" / "INCLUDE", Q-EP-05/07/08/10, SA-EP-07):
 * the 15 transaction documents in four families, and the builder from a page's loaded document (normalized as a
 * `DocumentSource`) to the `DocumentPrint` view-model.
 */

export type DocumentTargetId =
  | "quotation" | "reserve" | "memo-receive" | "memo-return" | "memo-out" | "memo-out-return" | "purchase-order" | "purchase" | "sale"
  | "load-to-stock" | "merge-split" | "stock-transfer-location" | "stock-adjustment" | "payable" | "receivable";

export type Family = "T1" | "T2" | "T3" | "T4";
type PartyKind = "customer" | "vendor" | null;

type DocumentType = { title: string; family: Family; party: PartyKind };

export const DOCUMENT_TYPES: Record<DocumentTargetId, DocumentType> = {
  quotation: { title: "Quotation", family: "T1", party: "customer" },
  reserve: { title: "Reserve", family: "T1", party: "customer" },
  "memo-out": { title: "Memo Out", family: "T1", party: "customer" },
  "memo-out-return": { title: "Memo Out Return", family: "T1", party: "customer" },
  "memo-receive": { title: "Memo Receive", family: "T1", party: "vendor" },
  "memo-return": { title: "Memo Return", family: "T1", party: "vendor" },
  "purchase-order": { title: "Purchase Order", family: "T1", party: "vendor" },
  purchase: { title: "Purchase", family: "T1", party: "vendor" },
  sale: { title: "Sale", family: "T1", party: "customer" },
  "load-to-stock": { title: "Load to Stock", family: "T2", party: "vendor" },
  "merge-split": { title: "Merge/Split", family: "T3", party: null },
  "stock-adjustment": { title: "Stock Adjustment", family: "T3", party: null },
  "stock-transfer-location": { title: "Stock Transfer Location", family: "T3", party: null },
  payable: { title: "Payable", family: "T4", party: "vendor" },
  receivable: { title: "Receivable", family: "T4", party: "customer" },
};

const col = (key: string, label: string, on = true, locked = false): ColumnOption => ({ key, label, on, ...(locked ? { locked } : {}) });

const STONE_HEAD = [col("no", "#"), col("lot", "Lot no."), col("photo", "Photo"), col("stone", "Stone", true, true), col("details", "Stone details"), col("certificate", "Certificate"), col("stoneCode", "Stone code", false)];

function familyColumns(id: DocumentTargetId): ColumnOption[] {
  switch (DOCUMENT_TYPES[id].family) {
    case "T1":
      return [...STONE_HEAD, col("pcs", "Pcs."), col("cts", "Cts."), col("price", "Price / Unit"), col("unit", "Unit", false), col("disc", "Disc."), col("amount", "Amount")];
    case "T2":
      return [...STONE_HEAD, col("location", "Location"), col("pcs", "Pcs."), col("cts", "Cts."), col("price", "Cost / Unit"), col("unit", "Unit", false), col("amount", "Amount")];
    case "T3": {
      const place = id === "stock-transfer-location" ? [col("from", "From"), col("to", "To")] : id === "merge-split" ? [col("side", "Side"), col("location", "Location")] : [col("location", "Location")];
      return [col("no", "#"), col("lot", "Lot no."), col("photo", "Photo", false), col("stone", "Stone", true, true), col("details", "Stone details"), col("stoneCode", "Stone code", false), ...place, col("pcs", "Pcs."), col("cts", "Cts."), col("remark", "Remark", false)];
    }
    case "T4":
      return [col("no", "#"), col("docNo", "Doc No.", true, true), col("docDate", "Doc date"), col("dueDate", "Due date", false), col("ref", "Ref.", false), col("currency", "Currency"), col("docAmount", "Doc amount", false), col("outstanding", "Outstanding"), col("paid", "Paid"), col("rate", "Rate", false), col("amount", "Amount")];
  }
}

const opt = (key: string, label: string, description: string): IncludeOption => ({ key, label, description, on: true });

function familyInclude(id: DocumentTargetId): IncludeOption[] {
  const { family, party, title } = DOCUMENT_TYPES[id];
  const list: IncludeOption[] = [];
  if (family !== "T3") {
    list.push(opt("summary", "Summary and Grand total", "Gross amount, discount, subtotal, VAT and Grand total"));
    list.push(opt("words", "Amount in words", "Under the Grand total"));
  }
  list.push(opt("note", "Note and terms", `Note of this ${title.toLowerCase()}`));
  // company-bank-accounts revision 2 (owner 2026-12-10): Terms & conditions replace Payment details. The key stays
  // "payment" so the INCLUDE choice users already saved keeps applying.
  if ((family === "T1" && party === "customer") || id === "receivable") list.push(opt("payment", "Terms & conditions", "Terms and conditions from Company Profile"));
  list.push(opt("signatures", "Signature lines", signatureLabels(id).join(", ")));
  return list;
}

export function signatureLabels(id: DocumentTargetId): string[] {
  const { family, party } = DOCUMENT_TYPES[id];
  if (family === "T3") return ["Prepared by", "Approved by"];
  if (family === "T4") return ["Prepared by", "Approved by", "Received by"];
  return ["Prepared by", "Approved by", party === "customer" ? "Accepted by customer" : "Acknowledged by vendor"];
}

export function documentTarget(id: DocumentTargetId): TargetDef {
  return { id, variant: "document", columns: familyColumns(id), include: familyInclude(id) };
}

// ---- source → view-model ----

export type SourceLine = {
  lot?: string;
  /** First photo URL; null = none (placeholder). */
  photo?: string | null;
  stone?: string;
  details?: string;
  certificate?: string;
  stoneCode?: string;
  location?: string;
  from?: string;
  to?: string;
  side?: string;
  pcs?: string | number | null;
  weightCt?: string | null;
  unitPrice?: string | null;
  priceUnit?: "CT" | "PCS" | null;
  /** "5%" / an amount; empty = none. */
  discount?: { percent: string } | { amount: string } | null;
  amount?: string | null;
  remark?: string;
  // T4 settlement lines
  docNo?: string;
  docDate?: string;
  dueDate?: string | null;
  ref?: string;
  currency?: string;
  docAmount?: string | null;
  outstanding?: string | null;
  paid?: string | null;
  rate?: string | null;
};

export type DocumentSource = {
  target: DocumentTargetId;
  docNo: string;
  status: string | null;
  docDate: string;
  dueDate?: string | null;
  /** "Valid until" (quotation) / "Due date". */
  dueLabel?: string;
  /** `submittedByName` (Q-EPS-02); hidden when null. */
  sales?: string | null;
  party?: { name: string; lines: readonly string[] } | null;
  shipTo?: { name: string; lines: readonly string[] } | null;
  currency?: string | null;
  ref?: string | null;
  lines: readonly SourceLine[];
  /** Summary pairs with decimal values; `negative` prints with the minus. */
  summary?: readonly { label: string; value: string; negative?: boolean }[];
  grandTotal?: string | null;
  note?: string | null;
};

export type BuildContext = {
  settings: ExportSettings;
  include: ReadonlySet<string>;
  places: f.Places;
  context: PrintContext | null;
};

const STATUS_TEXT: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending approval",
  REVISION_REQUESTED: "Revise",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
};

export const statusText = (status: string | null | undefined) => (status ? (STATUS_TEXT[status] ?? null) : null);

const COLUMN_LAYOUT: Record<string, Omit<DocColumn, "key" | "label">> = {
  no: { width: 16, align: "right" },
  lot: { width: 44 },
  photo: { width: 44, noExcel: true },
  stone: { width: "*" },
  stoneCode: { width: 54 },
  location: { width: 52 },
  from: { width: 52 },
  to: { width: 52 },
  side: { width: 40 },
  pcs: { width: 26, align: "right" },
  cts: { width: 38, align: "right" },
  price: { width: 62, align: "right" },
  unit: { width: 24 },
  disc: { width: 36, align: "right" },
  amount: { width: 60, align: "right" },
  remark: { width: 70 },
  docNo: { width: "*" },
  docDate: { width: 48 },
  dueDate: { width: 48 },
  ref: { width: 50 },
  currency: { width: 36 },
  docAmount: { width: 60, align: "right" },
  outstanding: { width: 60, align: "right" },
  paid: { width: 60, align: "right" },
  rate: { width: 40, align: "right" },
};

const unitText = (unit: SourceLine["priceUnit"]) => (unit === "CT" ? "ct" : unit === "PCS" ? "pcs" : "");

/**
 * Terms & conditions (formerly Payment details) print only when Company Profile has the text (`bankDetails`, now the
 * Terms and Conditions field) and "Show on documents" (`showBankDetailsOnInvoice`) is ticked.
 */
export const NO_TERMS_REASON = "No terms and conditions to show in Company Profile";

export function termsDisabledReason(context: PrintContext | null): string | null {
  const company = context?.company;
  return company && company.showBankDetailsOnInvoice && company.bankDetails.trim() ? null : NO_TERMS_REASON;
}

export function buildDocument(source: DocumentSource, { settings, include, places, context }: BuildContext): DocumentPrint {
  const type = DOCUMENT_TYPES[source.target];
  const on = new Set(settings.columns);
  const options = familyColumns(source.target);
  // Stone details / Certificate are lines of the Stone cell (ui-spec Document 3), not columns.
  const printed = options.filter((option) => on.has(option.key) && option.key !== "details" && option.key !== "certificate");
  const columns: DocColumn[] = printed.map((option) => ({ key: option.key, label: option.label, ...COLUMN_LAYOUT[option.key]! }));
  const unitColumn = on.has("unit");
  const money = (value: string | null | undefined) => f.money(value, places);
  const num = (value: string | number | null | undefined, decimals: number): Cell["value"] => f.toNumber(value, decimals);

  const rows = source.lines.map((line, index) => {
    const lines = [
      ...(on.has("details") && line.details ? [{ text: line.details, tone: "muted" as const }] : []),
      ...(on.has("certificate") && line.certificate ? [{ text: `Cer. ${line.certificate}`, tone: "muted" as const }] : []),
    ];
    const discount = line.discount ? ("percent" in line.discount ? `${line.discount.percent}%` : money(line.discount.amount)) : f.EMPTY;
    const price = line.unitPrice ? `${money(line.unitPrice)}${!unitColumn && unitText(line.priceUnit) ? ` /${unitText(line.priceUnit)}` : ""}` : f.EMPTY;
    const cells: Record<string, Cell> = {
      no: { text: String(index + 1), value: index + 1 },
      lot: { text: line.lot || f.EMPTY, value: line.lot ?? "" },
      photo: { text: "", photo: line.photo ?? null },
      stone: { text: line.stone || line.docNo || f.EMPTY, strong: true, lines, value: [line.stone, line.details, line.certificate && `Cer. ${line.certificate}`].filter(Boolean).join(" · ") },
      stoneCode: { text: line.stoneCode || f.EMPTY, value: line.stoneCode ?? "" },
      location: { text: line.location || f.EMPTY, value: line.location ?? "" },
      from: { text: line.from || f.EMPTY, value: line.from ?? "" },
      to: { text: line.to || f.EMPTY, value: line.to ?? "" },
      side: { text: line.side || f.EMPTY, value: line.side ?? "" },
      pcs: { text: f.pcs(line.pcs), value: num(line.pcs, 0), places: 0 },
      cts: { text: f.weight(line.weightCt, places), value: num(line.weightCt, 3), places: places.weightPlaces },
      price: { text: price, value: num(line.unitPrice, 4), places: places.pricePlaces },
      unit: { text: unitText(line.priceUnit) || f.EMPTY, value: unitText(line.priceUnit) },
      disc: { text: discount, value: line.discount ? ("percent" in line.discount ? `${line.discount.percent}%` : num(line.discount.amount, 2)) : "", places: places.pricePlaces },
      amount: { text: money(line.amount), value: num(line.amount, 2), places: places.pricePlaces },
      remark: { text: line.remark || f.EMPTY, value: line.remark ?? "" },
      docNo: { text: line.docNo || f.EMPTY, strong: true, value: line.docNo ?? "" },
      docDate: { text: f.date(line.docDate), value: f.date(line.docDate) },
      dueDate: { text: f.date(line.dueDate), value: line.dueDate ? f.date(line.dueDate) : "" },
      ref: { text: line.ref || f.EMPTY, value: line.ref ?? "" },
      currency: { text: line.currency || f.EMPTY, value: line.currency ?? "" },
      docAmount: { text: money(line.docAmount), value: num(line.docAmount, 2), places: places.pricePlaces },
      outstanding: { text: money(line.outstanding), value: num(line.outstanding, 2), places: places.pricePlaces },
      paid: { text: money(line.paid), value: num(line.paid, 2), places: places.pricePlaces },
      rate: { text: f.rate(line.rate), value: num(line.rate, 6), places: 4 },
    };
    return cells;
  });

  const carry = [
    { key: "pcs", format: (sum: number) => f.pcs(sum) },
    { key: "cts", format: (sum: number) => f.weight(sum.toFixed(3), places) },
    { key: "amount", format: (sum: number) => money(sum.toFixed(2)) },
  ].filter((column) => on.has(column.key) && columns.some((c) => c.key === column.key));

  const company = context?.company ?? null;
  const currency = source.currency ?? "";
  const showSummary = type.family !== "T3" && include.has("summary");
  const lower: DocumentPrint["lower"] = {
    note: include.has("note") && source.note?.trim() ? source.note.trim() : null,
    terms: include.has("payment") && !termsDisabledReason(context) ? company!.bankDetails.trim() : null,
    summary: showSummary ? (source.summary ?? []).map((pair): Pair => [pair.label, pair.negative && Number(pair.value) !== 0 ? `${f.MINUS}${money(pair.value)}` : money(pair.value)]) : [],
    grandTotal: showSummary && source.grandTotal ? `${money(source.grandTotal)}${currency ? ` ${currency}` : ""}` : null,
    words: type.family !== "T3" && include.has("words") && source.grandTotal ? amountInWords(source.grandTotal, currency) : null,
    wordsSource: type.family !== "T3" && include.has("words") && source.grandTotal ? { amount: String(source.grandTotal), currency } : null,
  };
  const hasLower = Boolean(lower.note || lower.terms || lower.summary.length || lower.grandTotal || lower.words);
  const partyLabel = type.party === "vendor" ? "VENDOR" : source.target === "quotation" ? "QUOTATION TO" : "CUSTOMER";

  return {
    kind: "document",
    paper: settings.paper,
    orientation: settings.orientation,
    title: context?.document?.name || type.title,
    docNo: source.docNo,
    statusText: statusText(source.status),
    company: company ? { name: company.name, lines: companyLines(company), logo: logoUrl(company, source.target) } : null,
    meta: [
      ["Date", f.date(source.docDate)],
      ...(source.dueDate ? [[source.dueLabel ?? "Due date", f.date(source.dueDate)] as Pair] : []),
      ...(source.sales ? [["Sales", source.sales] as Pair] : []),
    ],
    party: type.party && source.party ? { label: partyLabel, ...source.party } : null,
    shipTo: source.shipTo ? { label: "SHIP TO", ...source.shipTo } : null,
    partyPairs: [...(currency ? [["Currency", currency] as Pair] : []), ...(source.ref ? [[type.party === "vendor" ? "Vendor ref." : "Customer ref.", source.ref] as Pair] : [])],
    columns,
    rows,
    carry,
    totalLabel: `Total ${f.plural(rows.length, "item")}`,
    lower: hasLower ? lower : null,
    signatures: include.has("signatures") ? signatureLabels(source.target) : null,
    declaration: context?.document?.declaration ?? "",
    noun: "items",
  };
}
