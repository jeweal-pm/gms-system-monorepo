/**
 * Quotation data access (ADR-0025 D2 → ADR-0032 / SA quotation rev 1): the typed master tRPC router
 * `quotation.*` plus the binary photo route. Components use only the hooks and mappers in this file.
 */
import { renewAccess } from "@/lib/domain-trpc-fetch";
import { skipToken } from "@tanstack/react-query";
import type { InferQueryLikeData } from "@trpc/react-query/shared";
import { authTrpc } from "@/lib/auth-trpc";
import { daybookCountsOptions, masterDaybookCounts } from "@/features/trade-document/daybook/queries";
import type { DaybookController } from "@/features/trade-document/daybook/use-daybook";
import { masterTrpc } from "@/lib/master-trpc";
import { isCallerLicenseCode, readDomainError, retryTransient } from "@/lib/trpc-error";
import { daybookInput, daybookQueryOptions, deletedMessage, mapDocumentRestoreError } from "@/features/trade-document/document-api";
import { lotTooLargeMessage, sentLotLines } from "@/features/trade-document/lot-stock";
import { INVENTORY_UNAVAILABLE_TEXT, stockRowMessage as sharedStockRowMessage } from "@/features/trade-document/stock-row-errors";
import { isFilledLine, type QuotationFormValues, type QuotationLine } from "./schema";
import { readLocationForbidden } from "@/lib/location-forbidden";

export type QuotationDetail = InferQueryLikeData<typeof masterTrpc.quotation.get>;
export type QuotationOptions = InferQueryLikeData<typeof masterTrpc.quotation.options>;
export type QuotationListItem = InferQueryLikeData<typeof masterTrpc.quotation.list>["items"][number];
export type QuotationStatus = QuotationDetail["status"];

// ---- permissions (UX only; the server checks every call) ----

export type QuotationAction = "VIEW" | "ADD" | "EDIT" | "DELETE" | "CANCEL" | "APPROVE" | "PRINT";
export type QuotationAccess = Record<Lowercase<QuotationAction>, boolean>;

export function quotationAccess(mine: { isSuperAdmin: boolean; permissions: "ALL" | readonly string[] } | undefined): QuotationAccess {
  const can = (action: QuotationAction) => Boolean(mine && (mine.isSuperAdmin || mine.permissions === "ALL" || mine.permissions.includes(`quotation:${action}`)));
  return { view: can("VIEW"), add: can("ADD"), edit: can("EDIT"), delete: can("DELETE"), cancel: can("CANCEL"), approve: can("APPROVE"), print: can("PRINT") };
}

export function useQuotationAccess(): QuotationAccess | undefined {
  const mine = authTrpc.permission.mine.useQuery(undefined, { staleTime: 30_000, retry: false });
  return mine.data ? quotationAccess(mine.data) : undefined;
}

/*
 * approval-setup ADR-0050: Quotation follows its approval setting (OFF by default). Edit / Delete come from the
 * document's `Flow` (`quotation.get`): Draft / Revise, or approved by Save while OFF and not used.
 */

// ---- form ↔ contract ----

export const photoUrl = (id: string) => `/api/v1/quotation/photos/${id}`;
const orZero = (value: string) => (value.trim() === "" ? "0" : value.trim());

/** The trade-document part of a form (quotation; memo out, memo out return ADR-0033): all but party and status. */
export type TradeDocumentFormValues = Omit<QuotationFormValues, "status" | "statusReason" | "customerId" | "shippingAddressId" | "invoiceAddressId">;

/** Form values → contract input; empty rows are dropped, totals are left to the server. */
export function toQuotationInput(values: QuotationFormValues) {
  const shared = toTradeDocumentInput(values);
  const filled = values.lines.filter(isFilledLine);
  return {
    ...shared,
    // quotation rev 2 (SA-QT-16): a From Stock row names its Memo Stock item; the server copies the item fields.
    // Revision 3 (ADR-0052 D17): an our-stock row is `OWN_STOCK` + `ownStockId`; the server copies the stock fields.
    lines: shared.lines.map((line, index) => {
      // lot-based-stock: a lot pick sends `lotKey` alone; its source follows the key's prefix (M Memo Stock, O our stock).
      const lotKey = filled[index]?.lotKey || null;
      if (lotKey) return { ...line, source: lotKey.startsWith("O") ? ("OWN_STOCK" as const) : ("STOCK" as const), memoStockId: null, ownStockId: null, lotKey, stoneCodeId: null, stoneCode: "" };
      const memoStockId = filled[index]?.memoStockId || null;
      const ownStockId = memoStockId ? null : filled[index]?.ownStockId || null;
      const source = memoStockId ? ("STOCK" as const) : ownStockId ? ("OWN_STOCK" as const) : ("MANUAL" as const);
      return { ...line, source, memoStockId, ownStockId, lotKey: null, ...(memoStockId || ownStockId ? { stoneCodeId: null, stoneCode: "" } : {}) };
    }),
    customerId: values.customerId,
    shippingAddressId: values.shippingAddressId,
    invoiceAddressId: values.invoiceAddressId,
  };
}

/** Shared part of a document input: dates, currency, lines (empty rows dropped) and the summary. */
export function toTradeDocumentInput(values: TradeDocumentFormValues) {
  return {
    docDate: values.docDate,
    dueDate: values.dueDate,
    currency: values.currency,
    exchangeRate: values.exchangeRate.trim() === "" ? null : values.exchangeRate.trim(),
    ref: values.ref.trim(),
    documentNote: values.documentNote.trim(),
    lines: values.lines.filter(isFilledLine).map((line) => ({
      source: "MANUAL" as const,
      stoneCodeId: line.stoneCodeId || null,
      stoneCode: line.stoneCode,
      stone: line.stone,
      shape: line.shape,
      size: line.size,
      color: line.color,
      clarity: line.clarity,
      cutting: line.cutting,
      quality: line.quality,
      lot: line.lot,
      location: line.locationId,
      cerType: line.cerType,
      cerNo: line.cerNo,
      pcs: Number.parseInt(orZero(line.pcs), 10),
      weightCt: orZero(line.weightCt),
      priceUnit: line.priceUnit,
      unitPrice: orZero(line.unitPrice),
      discount: line.discountValue.trim() === "" ? { type: "NONE" as const, value: "0" } : { type: line.discountType, value: line.discountValue.trim() },
      itemNote: line.itemNote.trim(),
      photoIds: line.photos.map((photo) => photo.id),
    })),
    discount: values.discount.enabled ? { type: values.discount.type, value: orZero(values.discount.value) } : { type: "NONE" as const, value: "0" },
    tax: { enabled: values.tax.enabled, rate: orZero(values.tax.rate), includeInPrice: values.tax.includeInPrice },
    serviceCharges: values.serviceCharges.map((charge) => ({ type: charge.chargeId as "SHIPPING", amount: orZero(charge.amount) })),
    labor: values.labor.enabled
      ? { work: values.labor.work.trim(), basis: values.labor.basis, qty: orZero(values.labor.qty), rate: orZero(values.labor.rate) }
      : null,
  };
}

/** Saved quotation → form values (rows keep a client key for useFieldArray). */
export function fromQuotation(detail: QuotationDetail): QuotationFormValues {
  const shared = fromTradeDocument(detail, photoUrl);
  return {
    ...shared,
    // quotation rev 2: From Stock rows keep their item, Stock ID and the pending they were picked with.
    lines: shared.lines.map((line, index) => {
      const saved = detail.lines[index];
      if (!saved?.memoStockId && !saved?.ownStockId && !saved?.lotKey) return line;
      return {
        ...line,
        source: "STOCK" as const,
        // Q-LOT-10: the Stock ID is not read; the row shows its Lot.
        stockId: "",
        lotKey: saved.lotKey ?? "",
        memoStockId: saved.memoStockId ?? "",
        ownStockId: saved.ownStockId ?? "",
        stockPendingPcs: saved.stockPendingPcs === null ? "" : String(saved.stockPendingPcs),
        stockPendingWeightCt: saved.stockPendingWeightCt ?? "",
      };
    }),
    status: detail.status as QuotationFormValues["status"],
    statusReason: detail.statusReason ?? undefined,
    customerId: detail.customerId,
    shippingAddressId: detail.shippingAddressId ?? "",
    invoiceAddressId: detail.invoiceAddressId ?? "",
  };
}

/** The contract fields every saved trade document returns (quotation and the memo documents share them). */
/** The stock fields of a quotation line (rev 2); the memo documents' lines don't all carry them. */
type StockLineFields = "source" | "memoStockId" | "ownStockId" | "stockId" | "lotKey" | "allocated" | "stockPendingPcs" | "stockPendingWeightCt";
export type TradeDocumentDetail = Pick<QuotationDetail, "id" | "docNo" | "version" | "docDate" | "dueDate" | "currency" | "exchangeRate" | "ref" | "discount" | "tax" | "serviceCharges" | "labor" | "documentNote"> & {
  lines: (Omit<QuotationDetail["lines"][number], StockLineFields> & Partial<Pick<QuotationDetail["lines"][number], Exclude<StockLineFields, "stockId">>> & { stockId?: string | null })[];
};

/** Shared part of a saved document → form values; `url` builds photo links for the document's photo route. */
export function fromTradeDocument(detail: TradeDocumentDetail, url: (id: string) => string): TradeDocumentFormValues {
  return {
    id: detail.id,
    docNo: detail.docNo,
    version: detail.version,
    docDate: detail.docDate,
    dueDate: detail.dueDate,
    currency: detail.currency,
    exchangeRate: detail.exchangeRate ?? "",
    ref: detail.ref,
    lines: detail.lines.map((line): QuotationLine => ({
      key: line.id,
      source: "MANUAL",
      stockId: "",
      lot: line.lot,
      stoneCodeId: line.stoneCodeId ?? "",
      stoneCode: line.stoneCode,
      locationId: line.location,
      stone: line.stone,
      shape: line.shape,
      size: line.size,
      color: line.color,
      clarity: line.clarity,
      cutting: line.cutting,
      quality: line.quality,
      cerType: line.cerType,
      cerNo: line.cerNo,
      pcs: String(line.pcs),
      weightCt: line.weightCt,
      priceUnit: line.priceUnit,
      unitPrice: line.unitPrice,
      discountType: line.discount.type === "AMOUNT" ? "AMOUNT" : "PERCENT",
      discountValue: line.discount.type === "NONE" ? "" : line.discount.value,
      stonePartOrder: [],
      photos: line.photoIds.map((id, index) => ({ id, name: `Photo ${index + 1}`, url: url(id) })),
      itemNote: line.itemNote,
    })),
    discount: detail.discount.type === "NONE"
      ? { enabled: false, type: "PERCENT", value: "" }
      : { enabled: true, type: detail.discount.type, value: detail.discount.value },
    tax: detail.tax,
    serviceCharges: detail.serviceCharges.map((charge) => ({ chargeId: charge.type, amount: charge.amount })),
    labor: detail.labor ? { enabled: true, ...detail.labor } : { enabled: false, work: "", basis: "PCS", qty: "", rate: "" },
    documentNote: detail.documentNote,
  };
}

// ---- hooks ----

export function useQuotationDetail(id: string | null) {
  return masterTrpc.quotation.get.useQuery(id === null ? skipToken : { id }, { staleTime: 30_000, retry: retryTransient });
}

export function useQuotationOptions(customerId?: string) {
  return masterTrpc.quotation.options.useQuery(customerId ? { customerId } : {}, { staleTime: 60_000, retry: retryTransient });
}

/** Preview of the next document number for a new quotation (SA-QT-04). */
export function useNextNumber(docDate: string, enabled: boolean) {
  return masterTrpc.quotation.nextNumber.useQuery(enabled && /^\d{4}-\d{2}-\d{2}$/.test(docDate) ? { docDate } : skipToken, { staleTime: 10_000, retry: retryTransient });
}

/** Daybook: no cancelled documents (owner 2026-10-26, Q-QT-06); filtered by the Daybook (daybook-filters R-1), 50 a page. */
export function useDaybook(daybook?: DaybookController) {
  return masterTrpc.quotation.list.useInfiniteQuery(daybookInput(daybook?.fields), { ...daybookQueryOptions, enabled: daybook?.enabled ?? true });
}

/** daybook-filters R-2: status counts for the Daybook's period + customer. */
export function useDaybookCounts(daybook: DaybookController) {
  return masterDaybookCounts(masterTrpc.quotation).useQuery(daybook.countsInput, daybookCountsOptions);
}

export function useQuotationMutations() {
  const utils = masterTrpc.useUtils();
  const options = { retry: false, gcTime: 0 } as const;
  return {
    create: masterTrpc.quotation.create.useMutation(options),
    update: masterTrpc.quotation.update.useMutation(options),
    remove: masterTrpc.quotation.delete.useMutation(options),
    restore: masterTrpc.quotation.restore.useMutation(options),
    /** FE-AS-010: Send to approve (Draft / Revise -> Pending Approval) while Quotation approval is ON. */
    submit: masterTrpc.quotation.submit.useMutation(options),
    invalidate: () => Promise.all([utils.quotation.list.invalidate(), utils.quotation.get.invalidate(), utils.quotation.nextNumber.invalidate()]),
  };
}

// ---- photos (REST, SA-QT-10) ----

export const PHOTO_TYPES = ["image/jpeg", "image/png"] as const;
export const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export class PhotoUploadError extends Error {}

/** Retry-After of a busy photo route, in ms: at least 300 ms, at most 2 s (default 1 s). */
export function retryAfterMs(response: Pick<Response, "headers">): number {
  const seconds = Number(response.headers.get("retry-after"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(2000, Math.max(300, seconds * 1000)) : 1000;
}

/** Uploads one JPEG/PNG ≤ 5 MB to the quotation photo route; returns its photo id. */
export const uploadQuotationPhoto = (file: File): Promise<string> => uploadLinePhoto("/api/v1/quotation/photos", file);

/**
 * Uploads one JPEG/PNG ≤ 5 MB as the raw request body to a document's line-photo route (quotation SA-QT-10; the
 * memo receive route, SA-MR-15, shares the same contract); returns its photo id. File bytes never pass through Next.
 */
export async function uploadLinePhoto(route: string, file: File): Promise<string> {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) throw new PhotoUploadError("Use a JPEG or PNG photo.");
  if (file.size > PHOTO_MAX_BYTES) throw new PhotoUploadError("Photos can be up to 5 MB.");
  const send = async () => {
    try {
      return await fetch(route, {
        method: "POST",
        headers: { "content-type": file.type, "x-gms-csrf": "1" },
        body: file,
        credentials: "same-origin",
      });
    } catch {
      throw new PhotoUploadError("Couldn't upload the photo. Check the connection and try again.");
    }
  };
  let response = await send();
  // Owner 2026-11-11 ("sometimes it says Couldn't upload"): the access cookie had expired (401). The route refuses
  // before storing anything, so renew the session once and send the photo again.
  if (response.status === 401 && (await renewAccess())) response = await send();
  // Every photo route shares a small upload limiter (503 + Retry-After when busy): wait briefly and try once more.
  if (response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, retryAfterMs(response)));
    response = await send();
  }
  if (response.status === 401) throw new PhotoUploadError("Your session has ended. Sign in again, then add the photo.");
  if (response.status === 503) throw new PhotoUploadError("The server is busy. Wait a moment and add the photo again.");
  if (response.status === 403) throw new PhotoUploadError("You don't have permission to add photos.");
  if (response.status === 413 || response.status === 415 || response.status === 422) throw new PhotoUploadError("This file isn't a supported photo (JPEG or PNG, up to 5 MB).");
  if (!response.ok) throw new PhotoUploadError("Couldn't upload the photo. Try again.");
  const body = (await response.json()) as { photoId?: unknown };
  if (typeof body.photoId !== "string") throw new PhotoUploadError("Couldn't upload the photo. Try again.");
  return body.photoId;
}

// ---- errors (api-contract.md "Errors") ----

export type QuotationField = "docDate" | "dueDate" | "customerId" | "shippingAddressId" | "invoiceAddressId" | "currency" | "exchangeRate" | "ref" | "documentNote" | "lines";
/** `deleted`: deleted elsewhere (`QUOTATION_DELETED`); reload it read-only. */
export type SaveOutcome = { fieldErrors: { name: QuotationField; message: string }[]; message: string; stale?: boolean; recheckAccess?: boolean; deleted?: boolean };

const HEADER_FIELDS = new Set<string>(["docDate", "dueDate", "customerId", "shippingAddressId", "invoiceAddressId", "currency", "exchangeRate", "ref", "documentNote"]);

export function mapSaveError(error: unknown, values?: { lines: readonly QuotationLine[] }): SaveOutcome {
  // ADR-0068 Phase 2 (FE-UL-002): a row from a location the user has no access to.
  const forbidden = readLocationForbidden(error);
  if (forbidden) return { fieldErrors: [], message: forbidden.message };
  const { domainCode, fieldErrors, details } = readDomainError(error);
  const onFields = (message: string) => fieldErrors.flatMap((entry) => {
    if (HEADER_FIELDS.has(entry.path)) return [{ name: entry.path as QuotationField, message: entry.code === "required" ? "Required" : message }];
    if (entry.path.startsWith("lines")) return [{ name: "lines" as const, message: `Check item row ${Number(entry.path.split(".")[1] ?? 0) + 1}` }];
    return [];
  });
  const sent = sentLotLines(values);
  const stockMessage = stockRowMessage(fieldErrors, sent);
  switch (domainCode) {
    case "QUOTATION_REFERENCE_INVALID":
      return { fieldErrors: onFields("Choose an active option"), message: stockMessage ?? "A selected customer, address or stone code is no longer available." };
    case "QUOTATION_PHOTO_INVALID":
      return { fieldErrors: onFields("Check the photos"), message: "A photo couldn't be used. Remove it and add it again." };
    // lot-based-stock (FE-LOT-007): a lot with nothing left, or one too large to pick.
    case "STOCK_LOT_UNAVAILABLE":
      return { fieldErrors: onFields("Check this field"), message: stockMessage ?? "A lot on this quotation has nothing left. Remove the row." };
    case "STOCK_LOT_TOO_LARGE":
      return { fieldErrors: [], message: lotTooLargeMessage(details, sent) };
    case "QUOTATION_DELETED":
      return { fieldErrors: [], message: deletedMessage("quotation"), stale: true, deleted: true };
    case "QUOTATION_CHANGED":
      return { fieldErrors: [], message: "Someone else changed this quotation. Refresh to see the latest.", stale: true };
    case "QUOTATION_STATUS_INVALID":
      return { fieldErrors: [], message: "This quotation can't be changed in its current status.", stale: true };
    case "QUOTATION_NOT_FOUND":
      return { fieldErrors: [], message: "This quotation no longer exists." };
    // Revision 3: inventory couldn't check our-stock rows; nothing saved, the edits stay.
    case "INVENTORY_UNAVAILABLE":
      return { fieldErrors: [], message: INVENTORY_UNAVAILABLE_TEXT };
    case "VALIDATION_ERROR": {
      const mapped = onFields("Check this field");
      return { fieldErrors: mapped, message: stockMessage ?? "Some details couldn't be saved. Check the form and try again." };
    }
    case "PERMISSION_DENIED":
      return { fieldErrors: [], message: "You don't have permission to do this. Nothing was saved.", recheckAccess: true };
    default:
      if (isCallerLicenseCode(domainCode)) return { fieldErrors: [], message: "Your license doesn't allow this right now. Nothing was saved." };
      if (domainCode === "UNAUTHORIZED") return { fieldErrors: [], message: "Your session has ended. Sign in again." };
      return { fieldErrors: [], message: "Couldn't save. Try again." };
  }
}

/** A From Stock row the server refused (quotation rev 2 ui-spec "Errors on Save"), as "Row N: …". */
const stockRowMessage = (fieldErrors: Parameters<typeof sharedStockRowMessage>[0], lines?: Parameters<typeof sharedStockRowMessage>[3]) => sharedStockRowMessage(fieldErrors, "quotation", () => "More than available", lines);

export function loadErrorMessage(error: unknown): string {
  const { domainCode } = readDomainError(error);
  if (domainCode === "QUOTATION_NOT_FOUND") return "This quotation no longer exists.";
  if (domainCode === "PERMISSION_DENIED") return "You don't have permission to view quotations.";
  if (isCallerLicenseCode(domainCode)) return "Your license doesn't allow opening quotations right now.";
  if (domainCode === "UNAUTHORIZED") return "Your session has ended. Sign in again.";
  return "Couldn't load this quotation. Try again.";
}


/** transaction-soft-delete FE-SD-003: Restore errors (not deleted any more, changed, gone). */
export const quotationRestoreError = (error: unknown) => mapDocumentRestoreError(error, "QUOTATION", "quotation");
