import { lineAmount } from "@/features/quotation/lib/calculate";
import type { QuotationTotals } from "@/features/quotation/lib/calculate";
import { toFixed } from "@/features/quotation/lib/decimal";
import { isFilledLine, type QuotationLine } from "@/features/quotation/schema";
import { DOCUMENT_TYPES, type DocumentSource, type DocumentTargetId, type SourceLine } from "./documents";

/**
 * FE-EP-006 per-page adapters (SA-EP-07): the page's loaded document (form values in view mode + its options) as a
 * `DocumentSource`. No new read: party / address names come from the page's options payload, sums from the page's
 * own totals.
 */

type AddressOption = { id?: unknown; label?: unknown; type?: unknown };
type PartyOption = { id?: unknown; name?: unknown; code?: unknown; addresses?: unknown };

export type PartyRef = { kind: "customer" | "vendor"; id: string | undefined; invoiceAddressId?: string; shippingAddressId?: string; name?: string | null };

function partyList(options: unknown, kind: "customer" | "vendor"): PartyOption[] {
  if (typeof options !== "object" || options === null) return [];
  const list = (options as Record<string, unknown>)[kind === "customer" ? "customers" : "vendors"];
  return Array.isArray(list) ? (list as PartyOption[]) : [];
}

const addressLabel = (party: PartyOption | undefined, id: string | undefined) => {
  if (!party || !id || !Array.isArray(party.addresses)) return null;
  const found = (party.addresses as AddressOption[]).find((address) => address.id === id);
  return typeof found?.label === "string" ? found.label : null;
};

/** Party + ship-to blocks from the options payload (name, chosen invoice / shipping address text). */
export function partyBlocks(options: unknown, ref: PartyRef | null): Pick<DocumentSource, "party" | "shipTo"> {
  if (!ref) return { party: null, shipTo: null };
  const party = partyList(options, ref.kind).find((entry) => entry.id === ref.id);
  const name = (typeof party?.name === "string" ? party.name : null) ?? ref.name ?? null;
  if (!name) return { party: null, shipTo: null };
  const invoice = addressLabel(party, ref.invoiceAddressId);
  const shipping = addressLabel(party, ref.shippingAddressId);
  return {
    party: { name, lines: invoice ? invoice.split("\n") : [] },
    shipTo: shipping ? { name, lines: shipping.split("\n") } : null,
  };
}

const details = (line: Pick<QuotationLine, "shape" | "size" | "color" | "quality" | "clarity" | "cutting">) =>
  [line.shape, line.size, line.color, line.quality, line.clarity, line.cutting].map((part) => (part ?? "").trim()).filter(Boolean).join(" · ");

/** A form stone line (Quotation shape) → a print line. */
export function stoneLine(line: QuotationLine, photoUrl?: (url: string) => string): SourceLine {
  const photo = line.photos?.[0]?.url ?? null;
  const discount = line.discountValue && Number(line.discountValue) > 0 ? (line.discountType === "PERCENT" ? { percent: line.discountValue } : { amount: line.discountValue }) : null;
  return {
    lot: line.lot,
    photo: photo ? (photoUrl ? photoUrl(photo) : photo) : null,
    stone: line.stone || line.stoneCode,
    details: details(line),
    certificate: [line.cerType, line.cerNo].filter(Boolean).join(" "),
    stoneCode: line.stoneCode,
    pcs: line.pcs || null,
    weightCt: line.weightCt || null,
    unitPrice: line.unitPrice || null,
    priceUnit: line.priceUnit === "PER_CT" ? "CT" : "PCS",
    discount,
    amount: line.unitPrice ? toFixed(lineAmount(line)) : null,
    remark: line.itemNote,
  };
}

type TradeValues = {
  docNo?: string;
  status?: string;
  docDate: string;
  dueDate?: string;
  currency?: string;
  ref?: string;
  documentNote?: string;
  lines: QuotationLine[];
  discount?: { enabled: boolean; type: "PERCENT" | "AMOUNT"; value: string };
  tax?: { enabled: boolean; rate: string; includeInPrice: boolean };
};

/** Summary pairs of a priced document (ui-spec Document 5) from the page's totals. */
export function tradeSummary(values: Pick<TradeValues, "discount" | "tax">, totals: QuotationTotals): DocumentSource["summary"] {
  const rows: { label: string; value: string; negative?: boolean }[] = [{ label: "Subtotal", value: toFixed(totals.subtotal) }];
  if (values.discount?.enabled && totals.discountAmount !== BigInt(0))
    rows.push({ label: values.discount.type === "PERCENT" ? `Bill discount ${values.discount.value}%` : "Bill discount", value: toFixed(totals.discountAmount), negative: true });
  if (totals.serviceChargeTotal !== BigInt(0)) rows.push({ label: "Service charges", value: toFixed(totals.serviceChargeTotal) });
  if (totals.laborAmount !== BigInt(0)) rows.push({ label: "Labor", value: toFixed(totals.laborAmount) });
  if (values.tax?.enabled) rows.push({ label: `VAT ${values.tax.rate}%${values.tax.includeInPrice ? " (included)" : ""}`, value: toFixed(totals.taxAmount) });
  return rows;
}

/** T1 documents that use the Quotation form shape (Quotation, Reserve, Memo Out / Out Return / Receive / Return, PO, Purchase, Sale). */
export function tradeSource(
  target: DocumentTargetId,
  values: TradeValues,
  totals: QuotationTotals,
  extra: { status?: string | null; party?: PartyRef | null; options?: unknown; sales?: string | null; photoUrl?: (url: string) => string },
): DocumentSource {
  return {
    target,
    docNo: values.docNo ?? "",
    status: extra.status ?? values.status ?? null,
    docDate: values.docDate,
    dueDate: values.dueDate || null,
    dueLabel: target === "quotation" ? "Valid until" : "Due date",
    sales: extra.sales ?? null,
    ...partyBlocks(extra.options, extra.party ?? null),
    currency: values.currency || null,
    ref: values.ref || null,
    lines: values.lines.filter(isFilledLine).map((line) => stoneLine(line, extra.photoUrl)),
    summary: tradeSummary(values, totals),
    grandTotal: toFixed(totals.grandTotal),
    note: values.documentNote ?? null,
  };
}

/** The party of a T1/T2/T4 document from its form values (customer / vendor id, chosen addresses). */
export function partyRefOf(target: DocumentTargetId, id: string | undefined, values: unknown): PartyRef | null {
  const kind = DOCUMENT_TYPES[target].party;
  if (!kind) return null;
  const read = (key: string) => {
    const value = typeof values === "object" && values !== null ? (values as Record<string, unknown>)[key] : undefined;
    return typeof value === "string" && value ? value : undefined;
  };
  return { kind, id, invoiceAddressId: read("invoiceAddressId") ?? read("addressId"), shippingAddressId: read("shippingAddressId") };
}
