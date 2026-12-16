"use client";

import { skipToken } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useNumberFormat, type NumberFormat } from "@/features/decimal-setup/number-format-provider";
import { cx } from "@/features/quotation/components/ui";
import { dec } from "@/features/quotation/lib/decimal";
import { formatDate, formatMoneyText, formatUnitPrice, formatWeight } from "@/features/quotation/lib/format";
import { documentLoadError } from "@/features/trade-document/document-api";
import { memoStockLoadError } from "@/features/trade-document/memo-stock-api";
import { stockRefLabel } from "@/features/trade-document/stock-ref";
import { PickerChip, PickerLot, PickerLotText, PickerNote, lotSelectLabel, pickerCell, pickerSub, type PickerSortValue } from "@/features/trade-document/picker-ui";
import { masterTrpc } from "@/lib/master-trpc";
import { retryTransient } from "@/lib/trpc-error";
import { memoStockKey, type PurchaseMemoStockRow, type PurchaseOrderLineRow } from "../form";
import { StockPicker, usePickerFilters, type PickerColumn, type PickerData, type PickerFilter, type PickerGroup, type PickerTab, type StockPickerProps } from "@/features/trade-document/stock-picker";
import { stoneFilterDefs } from "@/features/trade-document/picker-filters";

/**
 * The two Purchase pickers on the shared shell (FE-PU-004 / FE-PU-009): "Add Memo Stock" (`purchase.memoStockLots`, R2-MS,
 * one row per lot and part, lot-based-stock FE-LOT-003)
 * and "Add Purchase Order" (`purchase.purchaseOrderLines`, R2-PO). Both are scoped to the document's vendor, in every
 * currency (SA-PU-28, owner 2026-12-16): each row shows its own currency and its price is converted when it is added;
 * 50 rows a page, with the server's counts. Loaded lazily when a dialog opens.
 */

export const PICKER_PAGE_SIZE = 50;
export type MemoTab = "ALL" | "SOLD" | "IN_STOCK";
export type PurchaseOrderTab = "ALL" | "OPEN" | "PARTLY_PURCHASED";

/** Picker input: the vendor (no currency, SA-PU-28), the tab as `status`, and only the filters that are set. */
export function pickerInput<S extends string>(vendorId: string, filter: PickerFilter<S>) {
  return {
    vendorId,
    status: filter.status,
    limit: PICKER_PAGE_SIZE,
    ...(filter.q ? { q: filter.q } : {}),
    ...(filter.from ? { from: filter.from } : {}),
    ...(filter.to ? { to: filter.to } : {}),
  };
}

type Infinite<T> = {
  data?: { pages: { items: T[] }[] };
  isPending: boolean;
  isError: boolean;
  error: unknown;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
};
const pickerData = <T,>(query: Infinite<T>): PickerData<T> => ({
  rows: (query.data?.pages ?? []).flatMap((page) => page.items),
  isPending: query.isPending,
  isError: query.isError,
  error: query.error,
  hasNextPage: query.hasNextPage,
  isFetchingNextPage: query.isFetchingNextPage,
  fetchNextPage: () => void query.fetchNextPage(),
});
const lastCounts = <C,>(query: { data?: { pages: { counts: C }[] } }): C | undefined => query.data?.pages.at(-1)?.counts;
type LotCounts = { all?: number; sold: number; inStock: number };
const pageOptions = { getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor ?? undefined, staleTime: 10_000, retry: retryTransient };

/** `purchase.memoStockLots` input: the tab is the `group` (ALL / SOLD / IN_STOCK). */
export function lotPickerInput(vendorId: string, filter: PickerFilter<MemoTab>) {
  const { status, ...rest } = pickerInput(vendorId, filter);
  return { ...rest, group: status };
}

export function usePurchaseMemoStock(vendorId: string, currency: string, filter: PickerFilter<MemoTab>) {
  const query = masterTrpc.purchase.memoStockLots.useInfiniteQuery(vendorId && currency ? lotPickerInput(vendorId, filter) : skipToken, pageOptions);
  const counts = lastCounts<LotCounts>(query);
  return { data: pickerData<PurchaseMemoStockRow>(query), counts: counts && { all: counts.all ?? counts.sold + counts.inStock, sold: counts.sold, inStock: counts.inStock } };
}

export function usePurchaseOrderLines(vendorId: string, currency: string, filter: PickerFilter<PurchaseOrderTab>) {
  const query = masterTrpc.purchase.purchaseOrderLines.useInfiniteQuery(vendorId && currency ? pickerInput(vendorId, filter) : skipToken, pageOptions);
  return { data: pickerData<PurchaseOrderLineRow>(query) };
}

// ---- shared cells ----

const sub = pickerSub;
const cell = pickerCell;
const num = cx(pickerCell, "text-right");
const unitText = (currency: string, perCt: boolean) => `${currency} per ${perCt ? "cts" : "pcs"}`;

function StoneCells({ row }: { row: Pick<PurchaseMemoStockRow, "location" | "stone" | "shape" | "size" | "color" | "clarity" | "cutting" | "quality" | "cerType" | "cerNo"> }) {
  return (
    <>
      <td className={cell}>{row.location || "—"}</td>
      <td className={cell}>
        <div className="font-medium">{row.stone}</div>
        <div className={sub}>{[row.shape, row.size].filter(Boolean).join(" · ")}</div>
      </td>
      <td className={cell}>
        <div>{[row.color, row.clarity].filter(Boolean).join(" · ")}</div>
        <div className={sub}>{[row.cutting, row.quality].filter(Boolean).join(" · ")}</div>
      </td>
      <td className={cell}>
        {row.cerType && <PickerChip>{row.cerType}</PickerChip>}
        <div className={sub}>{row.cerNo}</div>
      </td>
    </>
  );
}

function QuantityPriceCells({ pcs, weightCt, price, perCt, amount, currency, nf }: { pcs: number; weightCt: string; price: string; perCt: boolean; amount: string; currency: string; nf: NumberFormat }) {
  return (
    <>
      <td className={num}>
        <div>{pcs}</div>
        <div className={sub}>{formatWeight(dec(weightCt), nf.weightPlaces)} cts</div>
      </td>
      <td className={num}>
        <div>{formatUnitPrice(price, nf.pricePlaces)}</div>
        <div className={sub}>{unitText(currency, perCt)}</div>
      </td>
      <td className={num}>{formatMoneyText(amount, nf.pricePlaces)}</td>
    </>
  );
}

const Note = PickerNote;

/** Status badge (DV-09): the design's fills with darker text for WCAG AA; the status is always given as text. */
export function StatusBadge({ tone, children }: { tone: "sold" | "inStock" | "open" | "partly"; children: ReactNode }) {
  const tones = {
    sold: "bg-[#FAE6E4] text-[#C2141A]",
    inStock: "bg-[#C1EFD2] text-[#166534]",
    open: "bg-[#EEF0F2] text-[#1C252E]",
    partly: "bg-[#FDF1DC] text-[#B4540A]",
  };
  return <span className={cx("inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

const sortNum = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
type StoneSortRow = { location?: string | null; stone?: string | null; color?: string | null; clarity?: string | null; cerType?: string | null };
type QuantitySort<R> = { pcs: (row: R) => PickerSortValue; price: (row: R) => PickerSortValue; amount: (row: R) => PickerSortValue };

/** Designs 144 / 146: attribute columns in capitals, identity columns and Amount as written; every column sorts (owner 2026-12-07). */
const columns = <R extends StoneSortRow>(lead: PickerColumn<R>[], status: PickerColumn<R> | null, price: string, quantity: QuantitySort<R>): PickerColumn<R>[] => [
  ...lead,
  { title: "Location", upper: true, sortValue: (row) => row.location },
  { title: "Stone", sub: "Shape · Size", upper: true, sortValue: (row) => row.stone },
  { title: "Color · Clarity", sub: "Cutting · Quality", upper: true, sortValue: (row) => [row.color, row.clarity].filter(Boolean).join(" · ") },
  { title: "Cer Type", sub: "Cer No.", upper: true, sortValue: (row) => row.cerType },
  ...(status ? [status] : []),
  { title: "Pcs", sub: "Weight", right: true, upper: true, sortValue: quantity.pcs },
  { title: price, sub: "Unit", right: true, upper: true, sortValue: quantity.price },
  { title: "Amount", right: true, sortValue: quantity.amount },
];

// ---- Add Memo Stock (R2-MS) ----

/**
 * Design 144 (owner 2026-11-20): the Lot leads with its Stone Code and the Memo Receive no. under it (lot-based-stock,
 * no Stock ID); Memo Price per unit is the lot's weighted average.
 */
export const MEMO_STOCK_COLUMNS = columns<PurchaseMemoStockRow>(
  [{ title: "Lot", sub: "Stone Code · Memo No.", plainSub: true, className: "w-[240px]", sortValue: (row) => row.lot }],
  { title: "Status", sub: "Sale Invoice · Customer", upper: true, sortValue: (row) => row.memoGroup },
  "Memo Price",
  { pcs: (row) => sortNum(row.pendingPcs), price: (row) => sortNum(row.netUnitPrice), amount: (row) => sortNum(row.amount) },
);
export const SOLD_GROUP_LABEL = "Sold to customers · must be purchased";
export const IN_STOCK_GROUP_LABEL = "Still in stock on memo · buy now or return later";
type MemoCounts = { all: number; sold: number; inStock: number };

export function memoStockTabs(counts: MemoCounts | undefined): PickerTab<MemoTab>[] {
  return [
    { id: "ALL", label: "All", count: counts?.all },
    { id: "SOLD", label: "Sold", count: counts?.sold },
    { id: "IN_STOCK", label: "In stock", count: counts?.inStock },
  ];
}

/** Sold first, then In stock (source 05). A group's count is the server's for the current search and dates. */
export function memoStockGroups(rows: readonly PurchaseMemoStockRow[], counts: MemoCounts | undefined): PickerGroup<PurchaseMemoStockRow>[] {
  const sold = rows.filter((row) => row.memoGroup === "SOLD");
  const inStock = rows.filter((row) => row.memoGroup !== "SOLD");
  return [
    { id: "SOLD", label: SOLD_GROUP_LABEL, tone: "sold", count: counts?.sold ?? sold.length, rows: sold },
    { id: "IN_STOCK", label: IN_STOCK_GROUP_LABEL, tone: "neutral", count: counts?.inStock ?? inStock.length, rows: inStock },
  ];
}

export function memoStockEmptyText() {
  return (tab: MemoTab, filtered: boolean) => {
    if (filtered) return "Nothing matches your search.";
    if (tab === "SOLD") return "No sold items waiting to be purchased.";
    if (tab === "IN_STOCK") return "No items in stock on memo.";
    return "No memo stock from this vendor.";
  };
}

/** One Memo Stock row's cells after the checkbox and # (columns 3–11 of R2-MS). Prices in the row's own currency (SA-PU-28). */
export function MemoStockCells({ row, currency }: { row: PurchaseMemoStockRow; currency: string }) {
  const nf = useNumberFormat();
  return (
    <>
      <td className={cell}>
        <div>{row.lot ? <PickerLotText>{row.lot}</PickerLotText> : <span className="text-gms-text-muted">—</span>}</div>
        <div className={sub}>{[row.stoneCode || "—", stockRefLabel(row)].filter(Boolean).join(" · ")}</div>
        <Note text={row.itemNote} />
      </td>
      <StoneCells row={row} />
      <td className={cell}>
        {row.memoGroup === "SOLD" ? (
          <StatusBadge tone="sold">Sold</StatusBadge>
        ) : (
          <>
            <StatusBadge tone="inStock">In stock</StatusBadge>
            <div className={sub}>with us since memo</div>
          </>
        )}
      </td>
      <QuantityPriceCells pcs={row.pendingPcs} weightCt={row.pendingWeightCt} price={row.netUnitPrice ?? "0"} perCt={row.priceUnit !== "PER_PCS"} amount={row.amount ?? "0"} currency={row.currency ?? currency} nf={nf} />
    </>
  );
}

type PickerScope<R> = { currency: string; excluded: ReadonlySet<string>; onCancel: () => void; onConfirm: (rows: R[]) => void };

/** The Add Memo Stock settings on the shell (R2-MS). */
// Owner 2026-12-16: Stone code · Location · Stone · Color · Clarity dropdowns in the picker toolbar.
const MEMO_STOCK_FILTERS = stoneFilterDefs<PurchaseMemoStockRow>((row) => row);

export function memoStockPickerProps({ currency, counts, excluded, onCancel, onConfirm }: PickerScope<PurchaseMemoStockRow> & { counts: MemoCounts | undefined }): StockPickerProps<PurchaseMemoStockRow, MemoTab> {
  return {
    title: "Add Memo Stock",
    filterDefs: MEMO_STOCK_FILTERS,
    tabs: memoStockTabs(counts),
    searchPlaceholder: "Search Lot, Stone, Stone Code, Cer No., Doc No., Location",
    searchLabel: "Search memo stock",
    dateLabels: { from: "Received from", to: "Received to" },
    columns: MEMO_STOCK_COLUMNS,
    groups: (rows) => memoStockGroups(rows, counts),
    rowKey: (row) => memoStockKey(row.lotKey, row.memoGroup),
    rowLabel: (row) => lotSelectLabel(row.lot, row.stoneCode, stockRefLabel(row)),
    rowMarked: (row) => row.memoGroup === "SOLD",
    cells: (row) => <MemoStockCells row={row} currency={currency} />,
    emptyText: memoStockEmptyText(),
    loadError: memoStockLoadError,
    excluded,
    onCancel,
    onConfirm,
  };
}

export function MemoStockPicker({ vendorId, ...scope }: PickerScope<PurchaseMemoStockRow> & { vendorId: string }) {
  const filters = usePickerFilters<MemoTab>("ALL");
  const { data, counts } = usePurchaseMemoStock(vendorId, scope.currency, filters.filter);
  return <StockPicker {...memoStockPickerProps({ ...scope, counts })} filters={filters} data={data} />;
}

// ---- Add Purchase Order (R2-PO, rev 3) ----

/**
 * Rev 3 (owner 2026-11-04): the dialog looks like the normal From Stock picker: a flat list (no tabs, no PO groups,
 * no Status column), the PO No. with its Doc Date first, then Stone Code with Stock ID · Lot.
 */
export const PURCHASE_ORDER_COLUMNS = columns<PurchaseOrderLineRow>(
  [
    { title: "PO No.", sub: "Doc Date", plainSub: true, className: "w-[150px]", sortValue: (row) => row.purchaseOrder.docNo },
    { title: "Stone Code", sub: "Stock ID · Lot", className: "w-[220px]", sortValue: (row) => row.stoneCode },
  ],
  null,
  "Price",
  { pcs: (row) => sortNum(row.availablePcs), price: (row) => sortNum(row.netUnitPrice), amount: (row) => sortNum(row.amount) },
);

/** One flat list in the server's order (newest PO first, lines by position). */
export function purchaseOrderGroups(rows: readonly PurchaseOrderLineRow[]): PickerGroup<PurchaseOrderLineRow>[] {
  return [{ id: "ALL", label: "", tone: "neutral", count: rows.length, rows: [...rows] }];
}

export function purchaseOrderEmptyText() {
  return (_tab: PurchaseOrderTab, filtered: boolean) => (filtered ? "Nothing matches your search." : "No open purchase order lines from this vendor.");
}

export const purchaseOrderLinesLoadError = (error: unknown) => documentLoadError(error, "PURCHASE", "purchase order lines", "purchase order lines");

/** One PO line's cells after the checkbox and # (rev 3). PO lines have no Stock ID: "—" (ADR-0051 / Q-PU-37). */
export function PurchaseOrderLineCells({ row, currency }: { row: PurchaseOrderLineRow; currency: string }) {
  const nf = useNumberFormat();
  return (
    <>
      <td className={cell}>
        <div className="font-medium">{row.purchaseOrder.docNo}</div>
        <div className={sub}>{formatDate(row.purchaseOrder.docDate)}</div>
      </td>
      <td className={cell}>
        <div className="font-medium">{row.stoneCode || "—"}</div>
        <div className={cx(sub, "flex flex-wrap items-center gap-2")}>
          <span>—</span>
          {row.lot && <PickerLot>{row.lot}</PickerLot>}
        </div>
        <Note text={row.itemNote} />
      </td>
      <StoneCells row={row} />
      <QuantityPriceCells pcs={row.availablePcs} weightCt={row.availableWeightCt} price={row.netUnitPrice} perCt={row.priceUnit === "PER_CT"} amount={row.amount} currency={row.currency || currency} nf={nf} />
    </>
  );
}

/** The Add Purchase Order settings on the shell (rev 3: flat, no tabs; the query keeps status ALL). */
const PO_LINE_FILTERS = stoneFilterDefs<PurchaseOrderLineRow>((row) => row);

export function purchaseOrderPickerProps({ currency, excluded, onCancel, onConfirm }: PickerScope<PurchaseOrderLineRow>): StockPickerProps<PurchaseOrderLineRow, PurchaseOrderTab> {
  return {
    title: "Add Purchase Order",
    filterDefs: PO_LINE_FILTERS,
    tabs: [],
    flat: true,
    searchPlaceholder: "Search PO No., lot, stone, cer no.",
    searchLabel: "Search purchase order lines",
    dateLabels: { from: "Ordered from", to: "Ordered to" },
    columns: PURCHASE_ORDER_COLUMNS,
    groups: purchaseOrderGroups,
    rowKey: (row) => row.purchaseOrderLineId,
    rowLabel: (row) => `Select line ${row.position} of ${row.purchaseOrder.docNo}`,
    cells: (row) => <PurchaseOrderLineCells row={row} currency={currency} />,
    emptyText: purchaseOrderEmptyText(),
    loadError: purchaseOrderLinesLoadError,
    excluded,
    onCancel,
    onConfirm,
  };
}

export function PurchaseOrderPicker({ vendorId, ...scope }: PickerScope<PurchaseOrderLineRow> & { vendorId: string }) {
  const filters = usePickerFilters<PurchaseOrderTab>("ALL");
  const { data } = usePurchaseOrderLines(vendorId, scope.currency, filters.filter);
  return <StockPicker {...purchaseOrderPickerProps(scope)} filters={filters} data={data} />;
}
