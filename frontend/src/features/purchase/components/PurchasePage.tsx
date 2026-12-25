"use client";

import { useApprovalSetting } from "@/features/trade-document/approval-flow";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { useDaybook } from "@/features/trade-document/daybook/use-daybook";
import { flowOf } from "@/features/trade-document/flow-status";

import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useFormContext } from "react-hook-form";
import { ItemTable } from "@/features/quotation/components/items/ItemTable";
import { Toast } from "@/features/quotation/components/ui";
import { QUOTATION_KIND, type DocumentKind } from "@/features/quotation/document-kind";
import { daybookLoadError, daybookState, deletedInfo, DocumentDaybook, documentAccess, useDocumentAccess } from "@/features/trade-document/document-api";
import { DocumentForm, type DocumentFormConfig } from "@/features/trade-document/document-form";
import { VendorDocumentInfoForm } from "@/features/trade-document/vendor-info-form";
import { useRateBook } from "@/features/trade-document/use-rate-book";
import { useConfirm } from "@/features/quotation/components/use-confirm";
import {
  applyMerge,
  clearPickedRows,
  emptyPurchase,
  findMergePairs,
  fromPurchase,
  mapPurchaseSaveError,
  purchaseRestoreError,
  memoStockToPurchaseLine,
  pickedRowCount,
  pickedSourceKeys,
  PURCHASE_HREF,
  PURCHASE_NOTE_MAX,
  purchaseHref,
  purchaseLoadError,
  purchaseOrderLineToPurchaseLine,
  purchaseSchema,
  purchaseStockNote,
  purchaseTableLine,
  vendorChangeConfirm,
  toPurchaseInput,
  usePurchaseApi,
  usePurchaseDaybook, usePurchaseDaybookCounts,
  usePurchaseDetail,
  type MergePair,
  type PurchaseFormValues,
  type PurchaseLine,
  type PurchaseInput,
  type PurchaseOptions,
} from "../api";
import { MergeDialog } from "./merge-dialog";
import { DOCUMENT_PHOTOS } from "@/features/trade-document/document-photos";
import { locationOptions } from "@/features/location-master/location-options";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";

export { PURCHASE_HREF };

/** UX only (the server checks every call): the existing catalog leaf `purchase`. */
export function canViewPurchase(mine: Parameters<typeof documentAccess>[0]): boolean {
  return documentAccess(mine, "purchase").view;
}

/** R2-02: the design's empty-row text, naming both item buttons. */
export const PURCHASE_EMPTY_ROW_TEXT = "Empty row · click to enter details, or use Memo Stock and Purchase Order to populate.";
export const PURCHASE_NOTE_HINT = "Printed on the purchase for the vendor";

/**
 * T-06/T-09/S-01 + R2-03: the Quotation table with Stone Code and a typed Location (manual rows; blank shows "—"), the
 * Stock ID of Memo Stock rows only (manual / PO rows show "—", ADR-0051 / Q-PU-37), "Price" (a buying cost, DV-03 / Q-PU-14), picked rows that take part or all of
 * their cap with no line discount (D8), and a 250-character note.
 */
export const PURCHASE_KIND: DocumentKind = {
  ...QUOTATION_KIND,
  // lot-based-stock (owner Q3): the Lot leads the row, the Stock ID is not shown.
  stockId: "lot",
  stoneCode: true,
  location: true,
  locations: "text",
  stockQuantity: true,
  lockStockDiscount: true,
  stockNote: (line) => purchaseStockNote(line),
  priceTitle: "Price",
  emptyRowText: PURCHASE_EMPTY_ROW_TEXT,
  documentNote: { max: PURCHASE_NOTE_MAX, hint: PURCHASE_NOTE_HINT },
};

/** R2-01a / R2-PO: the blocked toast of either item button, until a vendor and a currency are chosen. */
export function purchasePickerBlocked(values: Pick<PurchaseFormValues, "vendorId" | "currency">): string | null {
  if (!values.vendorId) return "Choose a vendor first";
  if (!values.currency) return "Choose a currency first";
  return null;
}
const added = (source: string) => (count: number) => `Added ${count} item${count === 1 ? "" : "s"} from ${source}`;

// One route chunk for both dialogs, loaded when one opens (R2 capacity note).
const MemoStockPicker = lazy(() => import("./purchase-pickers").then((module) => ({ default: module.MemoStockPicker })));
const PurchaseOrderPicker = lazy(() => import("./purchase-pickers").then((module) => ({ default: module.PurchaseOrderPicker })));

/**
 * The shared form opens the second picker without a blocked check, so the Purchase Order picker gives the same toast
 * as Memo Stock itself (R2-01a) and closes.
 */
function BlockedNotice({ message, onClose }: { message: string; onClose: () => void }) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const timer = setTimeout(() => close.current(), 3000);
    return () => clearTimeout(timer);
  }, []);
  return <Toast message={message} onClose={onClose} />;
}

/**
 * Header (I-01…07, R2-04): a new vendor empties the rows picked from Memo Stock and Purchase Orders; manual rows stay.
 * INV-20261107-002: choosing the same vendor again keeps every row, and a real change asks first when picked rows would go.
 */
function PurchaseInfoForm({ options }: { options: PurchaseOptions | undefined }) {
  const { getValues, setValue } = useFormContext<PurchaseFormValues>();
  const { confirm, dialog } = useConfirm();
  const onVendorChange = () => {
    const cleared = clearPickedRows(getValues("lines"));
    if (cleared) setValue("lines", cleared, { shouldDirty: true });
  };
  const confirmVendorChange = (vendorId: string) => {
    const picked = pickedRowCount(getValues("lines"));
    if (picked === 0) return Promise.resolve(true);
    const next = options?.vendors.find((vendor) => vendor.id === vendorId);
    return confirm(vendorChangeConfirm(picked, next?.currency && next.currency !== getValues("currency") ? next.currency : null));
  };
  return (
    <>
      <VendorDocumentInfoForm options={options} onVendorChange={onVendorChange} confirmVendorChange={confirmVendorChange} />
      {dialog}
    </>
  );
}

/** The shared item table showing "—" for a row without a Stock ID, "from {PO No.}" and "—" for a blank Location (display only). */
export function PurchaseItemTable(props: ComponentProps<typeof ItemTable>) {
  const lines = useMemo(() => props.lines.map(purchaseTableLine), [props.lines]);
  return <ItemTable {...props} lines={lines} />;
}

/**
 * Add Memo Stock with the rev 3 merge question (R3-01, ADR-0043): after OK, the Sold and In-stock parts of one item
 * (ticked together, or one already on the form, Q-PU-27) ask "Merge items?". Merge makes one row per pair, a pair with
 * a row on the form replaces that row; Don't merge adds every ticked row; ✕ / Escape keeps the picker open with the same
 * rows ticked (Q-PU-26).
 */
export function MemoStockPickStep({ values, onClose, onAdd }: { values: PurchaseFormValues; onClose: () => void; onAdd: (lines: PurchaseLine[]) => void }) {
  const { getValues, setValue } = useFormContext<PurchaseFormValues>();
  const [asking, setAsking] = useState<{ picked: PurchaseLine[]; pairs: MergePair[] } | null>(null);
  const book = useRateBook();
  const onConfirm = (rows: Parameters<typeof memoStockToPurchaseLine>[0][]) => {
    const picked = rows.map((row) => memoStockToPurchaseLine(row, DOCUMENT_PHOTOS.purchase.url, { document: values, book }));
    const pairs = findMergePairs(picked, getValues("lines"));
    if (pairs.length === 0) onAdd(picked);
    else setAsking({ picked, pairs });
  };
  const merge = () => {
    if (!asking) return;
    const { rows, replace } = applyMerge(asking.picked, asking.pairs);
    if (replace.size > 0) setValue("lines", getValues("lines").map((line, index) => replace.get(index) ?? line), { shouldDirty: true });
    setAsking(null);
    if (rows.length > 0) onAdd(rows);
    else onClose();
  };
  return (
    <>
      <MemoStockPicker vendorId={values.vendorId} currency={values.currency} excluded={pickedSourceKeys(values.lines)} onCancel={onClose} onConfirm={onConfirm} />
      {asking && (
        <MergeDialog
          pairs={asking.pairs}
          currency={values.currency}
          separateCount={asking.picked.length}
          onMerge={merge}
          onSplit={() => {
            const { picked } = asking;
            setAsking(null);
            onAdd(picked);
          }}
          onBack={() => setAsking(null)}
        />
      )}
    </>
  );
}

/** Add Purchase Order: lines of any currency, priced in the purchase currency when added (SA-PU-30). */
function PurchaseOrderPickStep({ values, onClose, onAdd }: { values: PurchaseFormValues; onClose: () => void; onAdd: (lines: PurchaseLine[]) => void }) {
  const book = useRateBook();
  return (
    <PurchaseOrderPicker
      vendorId={values.vendorId}
      currency={values.currency}
      excluded={pickedSourceKeys(values.lines)}
      onCancel={onClose}
      onConfirm={(rows) => onAdd(rows.map((row) => purchaseOrderLineToPurchaseLine(row, { document: values, book }, DOCUMENT_PHOTOS.purchase.url)))}
    />
  );
}

/** R-01: saved purchases, newest first. */
function PurchaseDaybook() {
  const { requireApproval } = useApprovalSetting("purchase");
  const filters = useDaybook(DAYBOOK.purchase, requireApproval);
  const daybook = usePurchaseDaybook(filters);
  const counts = usePurchaseDaybookCounts(filters);
  return (
    <DocumentDaybook
      daybook={filters}
      counts={counts}
      requireApproval={requireApproval}
      plural="purchases"
      href={purchaseHref}
      state={daybookState(daybook, (error) => daybookLoadError(error, "purchases"), (item) => String(item.vendorName ?? ""))}
    />
  );
}

/**
 * purchase UI rev 1 + rev 2 on SA rev 1 (owner 2026-11-04): a vendor document in the shared transaction layout, number
 * from Document Setup › Purchase. Rows are keyed in, picked from the vendor's Memo Stock or picked from approved PO
 * lines. Save checks availability and moves no stock; Approve takes the rows off Memo Stock and the POs (SA D2).
 */
export const PURCHASE_CONFIG: DocumentFormConfig<PurchaseFormValues, PurchaseInput, PurchaseOptions> = {
  noun: "purchase",
  noLabel: "Purchase No.:",
  newHref: PURCHASE_HREF,
  detailHref: purchaseHref,
  schema: purchaseSchema,
  empty: emptyPurchase,
  toInput: toPurchaseInput,
  useApi: usePurchaseApi,
  partyId: (values) => values?.vendorId,
  header: ({ options }) => <PurchaseInfoForm options={options} />,
  mapSaveError: mapPurchaseSaveError,
  mapRestoreError: purchaseRestoreError,
  pickLabel: "Memo Stock",
  pickHint: "Pick stones on memo from this vendor",
  picker: {
    blockedReason: purchasePickerBlocked,
    render: ({ values, onClose, onAdd }) => (
      <Suspense fallback={null}>
        <MemoStockPickStep values={values} onClose={onClose} onAdd={onAdd} />
      </Suspense>
    ),
    addedToast: added("Memo Stock"),
  },
  secondaryPicker: {
    label: "Purchase Order",
    hint: "Pick open lines from this vendor's approved purchase orders",
    render: ({ values, onClose, onAdd }) => {
      const blocked = purchasePickerBlocked(values);
      if (blocked) return <BlockedNotice message={blocked} onClose={onClose} />;
      return (
        <Suspense fallback={null}>
          <PurchaseOrderPickStep values={values} onClose={onClose} onAdd={onAdd} />
        </Suspense>
      );
    },
    addedToast: added("Purchase Order"),
  },
  emptyRowText: PURCHASE_EMPTY_ROW_TEXT,
  itemTable: PurchaseItemTable,
  kind: PURCHASE_KIND,
  // location-master FE-LM-003 (ADR-0053): typed rows choose an active Location Master name.
  kindFromOptions: (options) => ({ locations: locationOptions(options?.locations) }),
  approvalType: "purchase",
  photos: DOCUMENT_PHOTOS.purchase,
  noteMax: PURCHASE_NOTE_MAX,
  notePlaceholder: "e.g. Paid by transfer on delivery.",
  noteHint: PURCHASE_NOTE_HINT,
  daybook: <PurchaseDaybook />,
};

const message = "p-10 text-gms-body text-gms-text-secondary";
export const PURCHASE_DENIED = "You don't have permission to view purchases.";

/** `/purchase-order/purchase` — a new purchase. */
export function PurchasePage() {
  const access = useDocumentAccess("purchase");
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{PURCHASE_DENIED}</p>;
  return <DocumentForm config={PURCHASE_CONFIG} canAdd={access.add} canEdit={access.edit} canDelete={access.delete} />;
}

/** `/purchase-order/purchase/[id]` — a saved purchase; it remounts on every new server version. */
export function EditPurchasePage({ id }: { id: string }) {
  const access = useDocumentAccess("purchase");
  const detail = usePurchaseDetail(access?.view ? id : null);
  if (!access || (access.view && detail.isPending)) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{PURCHASE_DENIED}</p>;
  if (detail.isError || !detail.data) return <p className={message}>{detail.error ? purchaseLoadError(detail.error) : "Purchase not found."}</p>;
  return <DocumentForm key={`${id}:${detail.data.version}`} config={PURCHASE_CONFIG} initial={fromPurchase(detail.data)} deleted={deletedInfo(detail.data)} flow={flowOf(detail.data)} canAdd={access.add} canEdit={access.edit} canDelete={access.delete} />;
}
