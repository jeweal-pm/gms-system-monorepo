import type { QuotationFormValues, QuotationLine } from "../schema";
import { todayIso } from "./format";

export const DEFAULT_EMPTY_ROWS = 5;

/** Owner 2026-12-24: the item table always keeps at least one row. */
export const MIN_ROWS = 1;

/**
 * Removing a row deletes it and the rows below move up (owner 2026-12-15). Owner 2026-12-24: the row is gone for good — no
 * blank row is added back — except that the last row is never removed: it becomes a blank row, so one row always stays.
 */
export const refillsRowOnRemove = (rowCount: number) => rowCount <= MIN_ROWS;

/** Blank rows to add after removing `removed` of `rowCount` rows: only enough to keep MIN_ROWS. */
export const refillCountAfterRemove = (rowCount: number, removed: number) =>
  Math.max(0, Math.min(removed, MIN_ROWS - (rowCount - removed)));

let keySeq = 0;
export const newKey = (): string => `line-${Date.now().toString(36)}-${(keySeq++).toString(36)}`;

export function emptyLine(): QuotationLine {
  return {
    key: newKey(),
    source: "MANUAL",
    stockId: "",
    lot: "",
    stoneCodeId: "",
    stoneCode: "",
    locationId: "",
    stone: "",
    shape: "",
    size: "",
    color: "",
    clarity: "",
    cutting: "",
    quality: "",
    cerType: "",
    cerNo: "",
    pcs: "",
    weightCt: "",
    priceUnit: "PER_CT",
    unitPrice: "",
    discountType: "PERCENT",
    discountValue: "",
    stonePartOrder: [],
    photos: [],
    itemNote: "",
  };
}

export function emptyQuotation(): QuotationFormValues {
  const today = todayIso();
  return {
    status: "DRAFT",
    docDate: today,
    // Owner 2026-10-26 (Q-QT-08): the user picks the due date.
    dueDate: today,
    customerId: "",
    shippingAddressId: "",
    invoiceAddressId: "",
    // Filled with the company currency once the options load (new documents only).
    currency: "",
    exchangeRate: "",
    ref: "",
    lines: Array.from({ length: DEFAULT_EMPTY_ROWS }, emptyLine),
    discount: { enabled: false, type: "PERCENT", value: "" },
    tax: { enabled: false, rate: "7", includeInPrice: false },
    serviceCharges: [],
    labor: { enabled: false, work: "", basis: "PCS", qty: "", rate: "" },
    documentNote: "",
  };
}
