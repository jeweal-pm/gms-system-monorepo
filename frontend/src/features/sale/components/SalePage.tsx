"use client";

import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { useFormContext } from "react-hook-form";
import { QuotationInfoForm } from "@/features/quotation/components/info/QuotationInfoForm";
import { ItemTable } from "@/features/quotation/components/items/ItemTable";
import { useConfirm, type ConfirmRequest } from "@/features/quotation/components/use-confirm";
import { QUOTATION_KIND, type DocumentKind } from "@/features/quotation/document-kind";
import { QuotationOptionsContext } from "@/features/quotation/options-context";
import { useApprovalSetting } from "@/features/trade-document/approval-flow";
import { afterDialogClose, convertDocumentMoney, rateOf, type DocumentMoney, type RateBook } from "@/features/trade-document/document-currency";
import { useRateBook } from "@/features/trade-document/use-rate-book";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { useDaybook } from "@/features/trade-document/daybook/use-daybook";
import { daybookLoadError, DocumentDaybook, documentAccess, useDocumentAccess, type DaybookState, type DeletedInfo, type RestoreOutcome } from "@/features/trade-document/document-api";
import { DocumentForm, type DocumentApi, type DocumentFormConfig, type PickerRender, type SaveOutcome } from "@/features/trade-document/document-form";
import type { DocumentPhotos } from "@/features/trade-document/document-photos";
import type { DocFlow, DocumentApprovalType } from "@/features/trade-document/flow-status";
import {
  clearSourceRows,
  emptySale,
  memoOutLineToSaleLine,
  memoOutRowCount,
  pickedMemoOutLineIds,
  pickedReserveLineIds,
  reserveLineToSaleLine,
  reserveRowCount,
  SALE_HREF,
  SALE_NOTE_MAX,
  saleHeaderChangeConfirm,
  saleHref,
  salePickerBlocked,
  saleSchema,
  saleSourceTag,
  saleStockNote,
  saleTableLine,
  toSaleInput,
  type SaleFormValues,
  type SaleInput,
} from "../form";
import {
  fromSale,
  mapSaleSaveError,
  SALE_PHOTOS,
  saleDeleted,
  saleFlow,
  saleLoadError,
  saleRestoreError,
  useSaleApi,
  useSaleDaybook,
  useSaleDaybookCounts,
  useSaleDetail,
  type SaleOptions,
} from "../api";
import { MemoOutLinePicker, ReserveLinePicker, SaleStockPicker } from "./sale-pickers";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";

export { SALE_HREF };

export type { SaleOptions };

/** UX only (the server checks every call): the existing catalog leaf `sale` (F-04). */
export function canViewSale(mine: Parameters<typeof documentAccess>[0]): boolean {
  return documentAccess(mine, "sale").view;
}

/** T-07 (Q-SL-07): every row is picked; an empty row opens From Reserve. */
export const SALE_EMPTY_ROW_TEXT = "Empty row · click to pick From Reserve, or use From Memo Out or From Stock";
export const SALE_NOTE_HINT = "Printed on the sale for the customer";
export const SALE_NOTE_PLACEHOLDER = "e.g. Paid in full by transfer.";
export const SALE_DENIED = "You don't have permission to view sales.";
export const SALE_NOT_FOUND = "Sale not found.";

/**
 * T-06 / T-09: the Reserve / Quotation table and row panel with stock quantities (Pcs / Weight up to the row's cap, Pcs
 * fills Weight), pick-only rows (no Add row, Q-SL-07), the row's cap note and a 250-character note.
 */
export const SALE_KIND: DocumentKind = {
  ...QUOTATION_KIND,
  stockQuantity: true,
  pickOnly: true,
  emptyRowText: SALE_EMPTY_ROW_TEXT,
  stockNote: (line) => saleStockNote(line),
  sourceTag: (line) => saleSourceTag(line),
  documentNote: { max: SALE_NOTE_MAX, hint: SALE_NOTE_HINT },
  // FE-SL-007: the page's `photos` (SALE_PHOTOS) replace this; a sale never uploads to the Quotation photo route.
  uploadPhoto: () => Promise.reject(new Error("Sale photos need the sale photo route")),
};

const added = (source: string) => (count: number) => `Added ${count} item${count === 1 ? "" : "s"} from ${source}`;

/** What a saved sale gives the edit page (the REST adapter maps `GET /sale/{id}` to it, FE-SL-006). */
export type SaleDetailState = {
  isPending: boolean;
  error: unknown;
  loaded: { initial: SaleFormValues; version: number; deleted: DeletedInfo | null; flow: DocFlow | null } | null;
};

/**
 * Everything the page reads from the inventory Sale API (ADR-0054, SA rev 1): the REST adapter (options, number
 * preview, writes, errors, detail, daybook; FE-SL-006), From Reserve (FE-SL-004), From Stock (FE-SL-005), photos
 * (FE-SL-007) and the `sale` approval type (FE-SL-009). The pages take it as a prop so tests can pass typed fixtures.
 */
export type SaleBinding = {
  useApi: (customerId: string | undefined, docDate: string, isNew: boolean) => DocumentApi<SaleInput, SaleOptions>;
  useDetail: (id: string | null) => SaleDetailState;
  loadError: (error: unknown) => string;
  mapSaveError: (error: unknown, values?: SaleFormValues) => SaveOutcome;
  mapRestoreError: (error: unknown) => RestoreOutcome;
  approvalType: DocumentApprovalType;
  photos?: DocumentPhotos;
  daybook: ReactNode;
  /** P-01 "Add From Reserve" (FE-SL-004). */
  fromReserve: PickerRender<SaleFormValues>;
  /** P-03 "Add From Memo Out" (UI rev 2, FE-SL-014). */
  fromMemoOut: PickerRender<SaleFormValues>;
  /** P-02 "Add From Stock" (FE-SL-005, `SaleStockPicker`). */
  fromStock: PickerRender<SaleFormValues>;
};

/** R-01 Daybook rows (ADR-0050 D6): customer name and the Revise / Reject note. */
export function saleDaybookState(list: ReturnType<typeof useSaleDaybook>): DaybookState {
  return {
    isPending: list.isPending,
    isError: list.isError,
    errorMessage: list.error ? daybookLoadError(list.error, "sales") : undefined,
    items: (list.data?.pages ?? []).flatMap((page) =>
      page.items.map((item) => ({
        id: item.id,
        docNo: item.docNo,
        docDate: item.docDate,
        status: item.status,
        name: item.customerName,
        grandTotal: item.grandTotal,
        currency: item.currency,
        note: item.status === "REVISION_REQUESTED" || item.status === "REJECTED" ? (item.reviewNote ?? undefined) : undefined,
      })),
    ),
    hasMore: list.hasNextPage,
    loadingMore: list.isFetchingNextPage,
    onLoadMore: () => void list.fetchNextPage(),
  };
}

function SaleDaybook() {
  const { requireApproval } = useApprovalSetting("sale");
  const daybook = useDaybook(DAYBOOK.sale, requireApproval);
  const list = useSaleDaybook(daybook);
  const counts = useSaleDaybookCounts(daybook);
  return <DocumentDaybook requireApproval={requireApproval} daybook={daybook} counts={counts} plural="sales" href={saleHref} state={saleDaybookState(list)} />;
}

/** `GET /sale/{id}` → the edit page's state (form values, version, deleted banner, `Flow`). */
export function useSaleDetailState(id: string | null): SaleDetailState {
  const detail = useSaleDetail(id);
  return {
    isPending: detail.isPending,
    error: detail.error,
    loaded: detail.data ? { initial: fromSale(detail.data), version: detail.data.version, deleted: saleDeleted(detail.data), flow: saleFlow(detail.data) } : null,
  };
}

/** The live binding: inventory REST (`/api/inventory/v1/sale*`) and master Memo Stock for From Stock. */
export const SALE_BINDING: SaleBinding = {
  useApi: useSaleApi,
  useDetail: useSaleDetailState,
  loadError: (error) => saleLoadError(error),
  mapSaveError: mapSaleSaveError,
  mapRestoreError: saleRestoreError,
  approvalType: "sale",
  photos: SALE_PHOTOS,
  daybook: <SaleDaybook />,
  fromReserve: ({ values, onClose, onAdd }) => (
    <ReserveLinePicker
      customerId={values.customerId}
      currency={values.currency}
      excluded={pickedReserveLineIds(values.lines)}
      onCancel={onClose}
      onConfirm={(rows) => onAdd(rows.map((row) => reserveLineToSaleLine(row, SALE_PHOTOS.url)))}
    />
  ),
  fromMemoOut: ({ values, onClose, onAdd }) => (
    <MemoOutLinePicker
      customerId={values.customerId}
      currency={values.currency}
      excluded={pickedMemoOutLineIds(values.lines)}
      onCancel={onClose}
      onConfirm={(rows) => onAdd(rows.map((row) => memoOutLineToSaleLine(row, SALE_PHOTOS.url)))}
    />
  ),
  // P-02 (ADR-0058): the shared "Add From Stock" lot dialog, own stock (Load to Stock) first, then Memo Stock lots, no prices.
  fromStock: ({ values, onClose, onAdd }) => <SaleStockPicker values={values} onClose={onClose} onAdd={onAdd} />,
};

type HeaderField = "customerId" | "shippingAddressId" | "invoiceAddressId" | "currency" | "exchangeRate";
const HEADER_FIELDS: readonly HeaderField[] = ["customerId", "shippingAddressId", "invoiceAddressId", "currency", "exchangeRate"];
type HeaderSnapshot = Record<HeaderField, string>;
/** The parts of the sale a currency change converts (INV-20261214-002). */
type MoneyField = "lines" | "discount" | "serviceCharges" | "labor";
type WatchInfo = { name?: string; type?: string };

/**
 * Q-SL-05 / TC-SL-07 / I-02b: a user change of the customer or currency asks first when From Reserve or From Memo Out rows
 * would go; OK empties them (From Stock rows stay), Cancel puts the customer, addresses, currency and rate back. INV-20261214-002 (owner
 * 2026-12-15): a currency change with money on the sale also asks to Recalculate it (old price × old rate ÷ new rate) in the
 * same question. The check runs after the header's own follow-up updates (default addresses and currency), so it sees the
 * whole change. Resets and loads are not user changes and only record the new header.
 */
export function createReserveRowGuard(form: {
  getValues: () => SaleFormValues;
  setValue: (name: HeaderField | MoneyField, value: never, options: { shouldDirty: boolean }) => void;
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  defer?: (run: () => void) => void;
  /** Setup › Currency rates (undefined until loaded: then only the sale's own rates are known). */
  rates?: () => RateBook | undefined;
  /** Waits for the dialog to close before the header changes (default: one painted frame). */
  afterClose?: () => Promise<void>;
}) {
  const snapshot = (): HeaderSnapshot => {
    const values = form.getValues();
    return Object.fromEntries(HEADER_FIELDS.map((field) => [field, values[field] ?? ""])) as HeaderSnapshot;
  };
  const defer = form.defer ?? ((run: () => void) => setTimeout(run, 0));
  let settled = snapshot();
  let handling = false;
  const set = (name: HeaderField | MoneyField, value: unknown) => form.setValue(name, value as never, { shouldDirty: true });

  const afterClose = form.afterClose ?? afterDialogClose;

  const handle = async (field: "customer" | "currency", previous: HeaderSnapshot) => {
    const values = form.getValues();
    const counts = { reserve: reserveRowCount(values.lines), memoOut: memoOutRowCount(values.lines) };
    const count = counts.reserve + counts.memoOut;
    const customerChanged = values.customerId !== previous.customerId;
    const currencyChanged = values.currency !== previous.currency;
    const book = form.rates?.();
    const from = currencyChanged ? rateOf(previous.currency, book, { currency: previous.currency, exchangeRate: previous.exchangeRate }) : null;
    const to = currencyChanged ? rateOf(values.currency, book, { currency: values.currency, exchangeRate: values.exchangeRate ?? "" }) : null;
    // What stays after OK: From Reserve and From Memo Out rows go, the rest is converted.
    const remaining = () => {
      const current = form.getValues();
      return { ...current, lines: (count > 0 ? clearSourceRows(current.lines) : null) ?? current.lines };
    };
    const recalc = previous.currency && currencyChanged ? convertDocumentMoney(remaining() as DocumentMoney, from, to) !== null : false;
    if ((count === 0 || !(customerChanged || currencyChanged)) && !recalc) {
      settled = snapshot();
      handling = false;
      return;
    }
    const kind = customerChanged ? "customer" : field;
    const ok = await form.confirm(saleHeaderChangeConfirm(counts, kind, recalc ? { from: previous.currency, to: values.currency } : undefined));
    await afterClose();
    if (ok) {
      const next = remaining();
      if (count > 0) set("lines", next.lines);
      const patch = recalc ? convertDocumentMoney(next as DocumentMoney, from, to) : null;
      for (const [name, value] of Object.entries(patch ?? {})) set(name as MoneyField, value);
      settled = snapshot();
    } else {
      for (const name of HEADER_FIELDS) set(name, previous[name]);
      settled = previous;
    }
    handling = false;
  };

  return {
    onWatch(info: WatchInfo) {
      if (handling) return;
      if (info.type === "change" && (info.name === "customerId" || info.name === "currency")) {
        handling = true;
        const previous = settled;
        const field = info.name === "customerId" ? "customer" : "currency";
        defer(() => void handle(field, previous));
        return;
      }
      settled = snapshot();
    },
  };
}

/** I-01…I-08: the Reserve header (`QuotationInfoForm`) with the From Reserve row guard. */
export function SaleInfoForm({ options }: { options: SaleOptions | undefined }) {
  const { getValues, setValue, watch } = useFormContext<SaleFormValues>();
  const { confirm, dialog } = useConfirm();
  const confirmRef = useRef(confirm);
  const book = useRateBook();
  const bookRef = useRef(book);
  useEffect(() => {
    confirmRef.current = confirm;
    bookRef.current = book;
  });
  useEffect(() => {
    const guard = createReserveRowGuard({
      getValues: () => getValues(),
      setValue: (name, value, opts) => setValue(name, value, opts),
      confirm: (request) => confirmRef.current(request),
      rates: () => bookRef.current,
    });
    const subscription = watch((_value, info) => guard.onWatch(info));
    return () => subscription.unsubscribe();
  }, [getValues, setValue, watch]);
  return (
    <QuotationOptionsContext.Provider value={options}>
      <QuotationInfoForm />
      {dialog}
    </QuotationOptionsContext.Provider>
  );
}

/** T-06 / T-06b: the shared item table with "from {Reserve / Memo Out / Memo Receive No.}" under the Stock ID (display only). */
export function SaleItemTable(props: ComponentProps<typeof ItemTable>) {
  const lines = useMemo(() => props.lines.map(saleTableLine), [props.lines]);
  return <ItemTable {...props} lines={lines} />;
}

/**
 * sale UI rev 1 + SA rev 1 (owner 2026-11-18): a customer document in the shared transaction layout, number from
 * Document Setup › Sale (SL). Items come only from dark buttons, in this order (Q-SL-17): **From Reserve** (`picker`, blocked
 * until a customer and currency are chosen; an empty row opens it), **From Memo Out** (`middlePicker`, UI rev 2, blocked the
 * same way) and **From Stock** (`secondaryPicker`).
 */
export function saleConfig(binding: SaleBinding): DocumentFormConfig<SaleFormValues, SaleInput, SaleOptions> {
  return {
    noun: "sale",
    noLabel: "Sale No.:",
    newHref: SALE_HREF,
    detailHref: saleHref,
    schema: saleSchema,
    empty: emptySale,
    toInput: toSaleInput,
    useApi: binding.useApi,
    partyId: (values) => values?.customerId,
    header: ({ options }) => <SaleInfoForm options={options} />,
    mapSaveError: binding.mapSaveError,
    mapRestoreError: binding.mapRestoreError,
    pickLabel: "From Reserve",
    pickHint: "Pick open lines from this customer's approved reserves",
    picker: {
      blockedReason: salePickerBlocked,
      render: binding.fromReserve,
      addedToast: added("Reserve"),
    },
    middlePicker: {
      label: "From Memo Out",
      hint: "Pick outstanding lines from this customer's approved memo outs",
      blockedReason: salePickerBlocked,
      render: binding.fromMemoOut,
      addedToast: added("Memo Out"),
    },
    secondaryPicker: {
      label: "From Stock",
      hint: "Pick stones from stock (Memo Stock)",
      render: binding.fromStock,
      addedToast: added("Stock"),
    },
    emptyRowText: SALE_EMPTY_ROW_TEXT,
    itemTable: SaleItemTable,
    kind: SALE_KIND,
    approvalType: binding.approvalType,
    photos: binding.photos,
    noteMax: SALE_NOTE_MAX,
    notePlaceholder: SALE_NOTE_PLACEHOLDER,
    noteHint: SALE_NOTE_HINT,
    daybook: binding.daybook,
  };
}

/** The page config on the live binding. */
export const SALE_CONFIG = saleConfig(SALE_BINDING);

const message = "p-10 text-gms-body text-gms-text-secondary";

/** `/sale/sale` — a new sale. */
export function SalePage({ binding = SALE_BINDING }: { binding?: SaleBinding }) {
  const access = useDocumentAccess("sale");
  const config = useMemo(() => saleConfig(binding), [binding]);
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{SALE_DENIED}</p>;
  return <DocumentForm config={config} canAdd={access.add} canEdit={access.edit} canDelete={access.delete} />;
}

function BoundEditSalePage({ id, binding, access }: { id: string; binding: SaleBinding; access: NonNullable<ReturnType<typeof useDocumentAccess>> }) {
  const config = useMemo(() => saleConfig(binding), [binding]);
  const detail = binding.useDetail(id);
  if (detail.isPending) return <DocumentFormSkeleton />;
  if (!detail.loaded) return <p className={message}>{detail.error ? binding.loadError(detail.error) : SALE_NOT_FOUND}</p>;
  const { initial, version, deleted, flow } = detail.loaded;
  return <DocumentForm key={`${id}:${version}`} config={config} initial={initial} deleted={deleted} flow={flow} canAdd={access.add} canEdit={access.edit} canDelete={access.delete} />;
}

/** `/sale/sale/[id]` — a saved sale; it remounts on every new server version. */
export function EditSalePage({ id, binding = SALE_BINDING }: { id: string; binding?: SaleBinding }) {
  const access = useDocumentAccess("sale");
  if (!access) return <DocumentFormSkeleton />;
  if (!access.view) return <p className={message}>{SALE_DENIED}</p>;
  return <BoundEditSalePage id={id} binding={binding} access={access} />;
}
