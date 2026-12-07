"use client";

import { skipToken } from "@tanstack/react-query";
import type { InferQueryLikeData } from "@trpc/react-query/shared";
import { fromTradeDocument, toTradeDocumentInput, type TradeDocumentDetail } from "@/features/quotation/api";
import { isFilledLine, type QuotationLine } from "@/features/quotation/schema";
import { documentLoadError, mapDocumentSaveError, daybookInput, daybookQueryOptions, mapDocumentRestoreError } from "@/features/trade-document/document-api";
import type { DocumentApi, SaveOutcome } from "@/features/trade-document/document-form";
import { daybookCountsOptions, masterDaybookCounts } from "@/features/trade-document/daybook/queries";
import type { DaybookController } from "@/features/trade-document/daybook/use-daybook";
import { masterTrpc } from "@/lib/master-trpc";
import { readDomainError, retryTransient } from "@/lib/trpc-error";
import { lotPendingShortText, lotReferenceText, lotTooLargeMessage, sentLotLines } from "@/features/trade-document/lot-stock";
import { purchaseLineSource, type PurchaseFormValues } from "./form";
import { DOCUMENT_PHOTOS } from "@/features/trade-document/document-photos";

export * from "./form";

/**
 * Purchase (PU) data access on SA rev 1 (ADR-0042, approved 2026-11-04): `purchase.*` on the master tRPC router.
 * Save checks the sources' availability and moves no stock; Approve cuts Memo Stock and the PO lines (SA D2). Components
 * use only this module.
 */
export type PurchaseDetail = InferQueryLikeData<typeof masterTrpc.purchase.get>;
/** `purchase.options`: vendors + addresses, company currency, stone lists with codes, `numbering`. */
export type PurchaseOptions = InferQueryLikeData<typeof masterTrpc.purchase.options>;
export type PurchaseInput = ReturnType<typeof toPurchaseInput>;

const HEADER_FIELDS = ["docDate", "dueDate", "vendorId", "addressId", "currency", "exchangeRate", "ref", "documentNote"] as const;
/** Server line ids are UUIDs; rows added on the page have `line-…` keys (`newKey`). */
const SERVER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_DISCOUNT = { type: "NONE" as const, value: "0" };

/**
 * Form values → `PurchaseInput` (api-contract): empty rows dropped; each row names its source. A picked row sends
 * `lotKey` (a lot) or `memoStockId` (a legacy line) + `memoGroup` (STOCK) or `purchaseOrderLineId` (PURCHASE_ORDER), no line discount (D8) and no stone code
 * id (the server copies every source field, SA-PU-14). On update a saved row sends its line `id`, so it keeps its Stock
 * ID. No photos (Q-PU-11).
 */
export function toPurchaseInput(values: PurchaseFormValues) {
  const shared = toTradeDocumentInput(values);
  const filled = values.lines.filter(isFilledLine);
  const saved = Boolean(values.id);
  return {
    ...shared,
    lines: shared.lines.map((line, index) => {
      const row = filled[index]!;
      const id = saved && SERVER_ID.test(row.key) ? { id: row.key } : {};
      const base = { ...line, ...id };
      const source = purchaseLineSource(row);
      if (source === "STOCK") {
        // lot-based-stock: a lot pick sends `lotKey` alone; a legacy line keeps its item id.
        const item = row.lotKey ? { memoStockId: null, lotKey: row.lotKey } : { memoStockId: row.memoStockId || null, lotKey: null };
        return { ...base, source, stoneCodeId: null, discount: NO_DISCOUNT, ...item, memoGroup: row.memoGroup || null, purchaseOrderLineId: null };
      }
      if (source === "PURCHASE_ORDER") {
        return { ...base, source, stoneCodeId: null, discount: NO_DISCOUNT, memoStockId: null, lotKey: null, memoGroup: null, purchaseOrderLineId: row.purchaseOrderLineId };
      }
      return { ...base, source, memoStockId: null, lotKey: null, memoGroup: null, purchaseOrderLineId: null };
    }),
    vendorId: values.vendorId,
    addressId: values.addressId,
  };
}

/**
 * Saved purchase → form values. Rows keep their server line id as their key. Only a Memo Stock row has a Stock ID; a
 * manual or PO row comes back with `stockId: null` (ADR-0051) and keeps an empty one. A picked row keeps
 * its source, Memo No. / PO No. and, while pending, its cap from `limitPcs` / `limitWeightCt` (SA-PU-16).
 */
export function fromPurchase(detail: PurchaseDetail): PurchaseFormValues {
  const shared = fromTradeDocument(detail as unknown as TradeDocumentDetail, DOCUMENT_PHOTOS.purchase.url);
  return {
    ...shared,
    lines: shared.lines.map((line, index) => {
      const saved = detail.lines[index]!;
      const picked = saved.source !== "MANUAL";
      return {
        ...line,
        source: picked ? ("STOCK" as const) : ("MANUAL" as const),
        // Q-LOT-10: the Stock ID is never read; the row shows its Lot.
        stockId: "",
        // `lotKey` is returned at run time (api-contract); the backend line type does not declare it yet.
        lotKey: (saved as { lotKey?: string | null }).lotKey ?? "",
        stoneCodeId: picked ? "" : line.stoneCodeId,
        memoStockId: saved.memoStockId ?? "",
        memoGroup: saved.memoGroup ?? "",
        purchaseOrderLineId: saved.purchaseOrderLineId ?? "",
        sourceDocNo: saved.memoReceive?.docNo ?? saved.purchaseOrder?.docNo ?? "",
        stockPendingPcs: saved.limitPcs === null ? "" : String(saved.limitPcs),
        stockPendingWeightCt: saved.limitWeightCt ?? "",
        // rev 3 (SA-PU-26): the Sold part of a SOLD or MERGED row while pending.
        stockMinPcs: saved.minPcs === null ? "" : String(saved.minPcs),
        stockMinWeightCt: saved.minWeightCt ?? "",
      };
    }),
    status: detail.status,
    vendorId: detail.vendorId,
    addressId: detail.addressId ?? "",
  };
}

// ---- errors (error-handling, SA error table) ----

export const PURCHASE_CHANGED_MESSAGE = "This purchase was changed by someone else. Refresh to see the latest.";
export const PURCHASE_APPROVED_MESSAGE = "This purchase is approved and can no longer be changed.";
export const PURCHASE_AVAILABLE_SHORT = "More than the available quantity";

type FieldError = { path: string; code: string };
const rowOf = (path: string) => Number(path.split(".")[1] ?? 0) + 1;
const rowsText = (errors: readonly FieldError[]) => {
  const rows = [...new Set(errors.map((entry) => rowOf(entry.path)))].sort((a, b) => a - b);
  return rows.length === 1 ? `Row ${rows[0]}` : `Rows ${rows.join(", ")}`;
};
const isQuantityShort = (entry: FieldError) => /^lines\.\d+\.(pcs|weightCt)$/.test(entry.path) && (entry.code === "exceeds_available" || entry.code === "exceeds_pending");
/** rev 3 (ADR-0043): a row below the Sold part, a Sold row not bought whole, or an item with nothing left to merge. */
const isSoldRule = (entry: FieldError) => ["below_sold", "must_equal_sold", "not_mergeable"].includes(entry.code);
export const PURCHASE_BELOW_SOLD = "At least the quantity already sold to customers";
/** location-master SA-LM-05 (ADR-0053). */
export const PURCHASE_LOCATION_UNKNOWN = "Choose a location from Location Master";
export const PURCHASE_MUST_EQUAL_SOLD = "A sold item is purchased whole";
/** lot-based-stock: a refused lot (`lines.N.reference`). */
const isLotReference = (entry: FieldError) => entry.path.endsWith(".reference");
const isRowReference = (entry: FieldError) => /^lines\.\d+\.(memoStockId|purchaseOrderLineId|stoneCodeId)$/.test(entry.path);

/**
 * Domain codes → row / field errors and one toast. A source quantity that is no longer available is a row error: at
 * Save `VALIDATION_ERROR exceeds_available` (nothing saved), at Approve `PURCHASE_PENDING_SHORT` (nothing approved, every
 * short row listed). The conflict code is `PURCHASE_CHANGED`. Entered data is always kept.
 */
export function mapPurchaseSaveError(error: unknown, values?: { lines: readonly QuotationLine[] }): SaveOutcome {
  const { domainCode, fieldErrors, details } = readDomainError(error);
  const sent = sentLotLines(values);
  const lotRefs = fieldErrors.filter(isLotReference);
  const lotRefRows = lotRefs.map((entry) => ({ name: `lines.${rowOf(entry.path) - 1}.pcs`, message: lotReferenceText(rowOf(entry.path), entry.code, "purchase").replace(`Row ${rowOf(entry.path)}: `, "") }));
  const short = fieldErrors.filter(isQuantityShort);
  const references = fieldErrors.filter(isRowReference);
  const soldRules = fieldErrors.filter(isSoldRule);
  const soldRuleRows = soldRules.map((entry) => ({
    name: entry.path,
    message: entry.code === "below_sold" ? PURCHASE_BELOW_SOLD : entry.code === "must_equal_sold" ? PURCHASE_MUST_EQUAL_SOLD : "Nothing left in stock to merge",
  }));
  const onRows = (entries: readonly FieldError[], message: string) => entries.map((entry) => ({ name: entry.path, message }));
  switch (domainCode) {
    case "STOCK_LOT_UNAVAILABLE":
      return { fieldErrors: lotRefRows, message: lotRefs[0] ? lotReferenceText(rowOf(lotRefs[0].path), lotRefs[0].code, "purchase") : "A lot on this purchase has nothing left. Remove the row." };
    case "STOCK_LOT_TOO_LARGE":
      return { fieldErrors: [], message: lotTooLargeMessage(details, sent) };
    case "PURCHASE_PENDING_SHORT": {
      const lost = fieldErrors.filter((entry) => entry.path.endsWith(".purchaseOrderLineId"));
      const all = [...short, ...lost, ...soldRules];
      const lotRow = lotPendingShortText(details, fieldErrors, sent);
      if (lotRow) return { fieldErrors: [...onRows(short, PURCHASE_AVAILABLE_SHORT), ...onRows(lost, "No longer available"), ...soldRuleRows], message: `${lotRow}. Lower the quantity or remove the row, then save again. Nothing was saved.` };
      return {
        fieldErrors: [...onRows(short, PURCHASE_AVAILABLE_SHORT), ...onRows(lost, "No longer available"), ...soldRuleRows],
        message: `${all.length > 0 ? rowsText(all) : "Some rows"}: not enough is available any more. Lower the quantity or remove the row, then save again. Nothing was saved.`,
      };
    }
    case "VALIDATION_ERROR": {
      if (lotRefs.length > 0) return { fieldErrors: lotRefRows, message: lotReferenceText(rowOf(lotRefs[0]!.path), lotRefs[0]!.code, "purchase") };
      // location-master SA-LM-05: a typed name that isn't an active Location Master name.
      const locations = fieldErrors.filter((entry) => entry.code === "unknown_location");
      // The server names `lines.i.location`; the row form field is `lines.i.locationId`.
      const locationRows = locations.map((entry) => ({ name: `${entry.path}Id`, message: PURCHASE_LOCATION_UNKNOWN }));
      if (locations.length > 0) return { fieldErrors: locationRows, message: `${rowsText(locations)}: choose a location from Location Master.` };
      if (soldRules.some((entry) => entry.code === "not_mergeable")) {
        return { fieldErrors: soldRuleRows, message: `${rowsText(soldRules)}: this item has nothing left in stock to merge. Remove the row and choose again.` };
      }
      if (soldRules.length > 0) {
        return { fieldErrors: soldRuleRows, message: `${rowsText(soldRules)}: the quantity already sold to customers must be purchased. Nothing was saved.` };
      }
      if (short.length > 0) return { fieldErrors: onRows(short, PURCHASE_AVAILABLE_SHORT), message: `${rowsText(short)}: more than the available quantity. Nothing was saved.` };
      break;
    }
    case "PURCHASE_REFERENCE_INVALID":
      if (references.length > 0) return { fieldErrors: onRows(references, "No longer available"), message: `${rowsText(references)}: this item is no longer available. Remove the row and choose again.` };
      break;
    case "PURCHASE_CHANGED":
      return { fieldErrors: [], message: PURCHASE_CHANGED_MESSAGE };
    case "PURCHASE_STATUS_INVALID":
      return { fieldErrors: [], message: PURCHASE_APPROVED_MESSAGE };
    case "CSRF_INVALID":
      return { fieldErrors: [], message: "Please reload the page and try again." };
  }
  return mapDocumentSaveError(error, "PURCHASE", "purchase", HEADER_FIELDS);
}

/** Page and daybook load errors; a missing purchase reads "Purchase not found." (error-handling). */
export const purchaseLoadError = (error: unknown) =>
  readDomainError(error).domainCode === "PURCHASE_NOT_FOUND" ? "Purchase not found." : documentLoadError(error, "PURCHASE", "purchase", "purchases");

/** transaction-soft-delete FE-SD-003: Restore errors (not deleted any more, changed, gone). */
export const purchaseRestoreError = (error: unknown) => mapDocumentRestoreError(error, "PURCHASE", "purchase");

// ---- hooks ----

export function usePurchaseDetail(id: string | null) {
  return masterTrpc.purchase.get.useQuery(id === null ? skipToken : { id }, { staleTime: 30_000, retry: retryTransient });
}

/** daybook-filters R-1: the Daybook's purchases with its filters (period, party, statuses, sort), 50 a page; deleted ones left out. */
export function usePurchaseDaybook(daybook?: DaybookController) {
  return masterTrpc.purchase.list.useInfiniteQuery(daybookInput(daybook?.fields), { ...daybookQueryOptions, enabled: daybook?.enabled ?? true });
}

/** daybook-filters R-2: status counts for the Daybook's period + party. */
export function usePurchaseDaybookCounts(daybook: DaybookController) {
  return masterDaybookCounts(masterTrpc.purchase).useQuery(daybook.countsInput, daybookCountsOptions);
}

type MasterUtils = ReturnType<typeof masterTrpc.useUtils>;
/**
 * After a write: every `purchase.*` query (daybook, document, number, both pickers), and, because Approve moves stock,
 * `purchaseOrder.get` (purchased quantities) and `memoOutstanding.*` (Sold figures).
 */
export const invalidateAfterPurchaseWrite = (utils: MasterUtils) =>
  Promise.all([utils.purchase.invalidate(), utils.purchaseOrder.get.invalidate(), utils.memoOutstanding.invalidate()]);

/** The shared document form's API for Purchase (FE-PU-003). */
export function usePurchaseApi(vendorId: string | undefined, docDate: string, isNew: boolean): DocumentApi<PurchaseInput, PurchaseOptions> {
  const utils = masterTrpc.useUtils();
  const options = masterTrpc.purchase.options.useQuery(vendorId ? { vendorId } : {}, { staleTime: 60_000, retry: retryTransient });
  const next = masterTrpc.purchase.nextNumber.useQuery(isNew && /^\d{4}-\d{2}-\d{2}$/.test(docDate) ? { docDate } : skipToken, { staleTime: 10_000, retry: retryTransient });
  const writes = { retry: false, gcTime: 0 } as const;
  const create = masterTrpc.purchase.create.useMutation(writes);
  const update = masterTrpc.purchase.update.useMutation(writes);
  const remove = masterTrpc.purchase.delete.useMutation(writes);
  const submit = masterTrpc.purchase.submit.useMutation(writes);
  const restore = masterTrpc.purchase.restore.useMutation(writes);
  return {
    options: options.data,
    companyCurrency: options.data?.companyCurrency,
    nextDocNo: next.data?.docNo,
    create: (input) => create.mutateAsync(input),
    update: (args) => update.mutateAsync(args),
    remove: (args) => remove.mutateAsync(args),
    submit: (args) => submit.mutateAsync(args),
    restore: (args) => restore.mutateAsync(args),
    invalidate: () => invalidateAfterPurchaseWrite(utils),
    busy: create.isPending || update.isPending || remove.isPending || submit.isPending || restore.isPending,
  };
}
