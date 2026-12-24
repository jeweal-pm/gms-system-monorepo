"use client";

import { PickerChip, PickerLot, pickerCell, pickerSub } from "@/features/trade-document/picker-ui";
import { formatDate } from "@/features/quotation/lib/format";
import { StockPicker, usePickerFilters, type PickerColumn, type PickerGroup, type StockPickerProps } from "@/features/trade-document/stock-picker";
import { useQuery } from "@tanstack/react-query";
import { MemoStockModal } from "@/features/trade-document/memo-stock-modal";
import { retryTransient } from "@/lib/trpc-error";
import type { ReactNode } from "react";
import { saleApi, saleKeys, saleLoadError, salePhotoUrl, sourceLinePickerData, useMemoOutLines, useReserveLines } from "../api";
import { useRateBook } from "@/features/trade-document/use-rate-book";
import { lotToSaleLine, memoOutLineAmount, pickedStockIds, type SaleFormValues, type SaleLine, type SaleMemoOutLineRef, type SaleReserveLineRef } from "../form";
import { stoneFilterDefs, type PickerFilterDef } from "@/features/trade-document/picker-filters";

/**
 * P-01 "Add From Reserve" (sale FE-SL-004) and P-03 "Add From Memo Out" (sale UI rev 2, FE-SL-014) on the shared stock picker
 * shell: the open lines of the customer's approved Reserves (`GET /sale/reserve-lines`) or the outstanding lines of the
 * customer's approved Memo Outs (`GET /sale/memo-out-lines`) in the document currency, oldest document first, 50 a page with
 * Load more, search (250 ms debounce) and Start → Due on the document date. Lines already on the document are left out (server
 * `exclude` and the shell's own check). P-02 "Add From Stock" is `SaleStockPicker` below.
 */

type Tab = "ALL";

const flat = <R,>(rows: R[]): PickerGroup<R>[] => [{ id: "ALL", label: "", tone: "neutral", count: rows.length, rows }];
const sub = pickerSub;

const num = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
const dash = (value: string) => value || "—";
const joined = (...parts: string[]) => parts.filter(Boolean).join(" · ") || "—";
const perUnit = (price: string, unit: "PER_CT" | "PER_PCS") => `${price} / ${unit === "PER_PCS" ? "pcs" : "ct"}`;

/** The stone part of a customer picker row (Stone Code / Stock ID · lot … Cer Type), shared by P-01 and P-03. */
type StoneRow = Pick<SaleReserveLineRef, "stoneCode" | "stockId" | "lot" | "location" | "stone" | "shape" | "size" | "color" | "clarity" | "cutting" | "quality" | "cerType" | "cerNo">;

/** Every column sorts (owner 2026-12-07). */
const stoneColumns = <R extends StoneRow>(): PickerColumn<R>[] => [
  { title: "Stone Code", sub: "Stock ID · Lot", className: "w-[200px]", sortValue: (row) => row.stoneCode },
  { title: "Location", upper: true, sortValue: (row) => row.location },
  { title: "Stone", sub: "Shape · Size", upper: true, sortValue: (row) => row.stone },
  { title: "Color", upper: true, sortValue: (row) => row.color },
  { title: "Clarity", sub: "Cutting · Quality", upper: true, sortValue: (row) => row.clarity },
  { title: "Cer Type", sub: "Cer No.", upper: true, sortValue: (row) => row.cerType },
];

function StoneCells({ row }: { row: StoneRow }) {
  return (
    <>
      <td className={pickerCell}>
        <div className="font-medium">{dash(row.stoneCode)}</div>
        <div className={`${sub} flex flex-wrap items-center gap-2`}>
          <span>{row.stockId}</span>
          {row.lot && <PickerLot>{row.lot}</PickerLot>}
        </div>
      </td>
      <td className={pickerCell}>{dash(row.location)}</td>
      <td className={pickerCell}>
        <div>{dash(row.stone)}</div>
        <div className={sub}>{joined(row.shape, row.size)}</div>
      </td>
      <td className={pickerCell}>{dash(row.color)}</td>
      <td className={pickerCell}>
        <div>{dash(row.clarity)}</div>
        <div className={sub}>{joined(row.cutting, row.quality)}</div>
      </td>
      <td className={pickerCell}>
        {row.cerType ? <PickerChip>{row.cerType}</PickerChip> : <div>—</div>}
        <div className={sub}>{dash(row.cerNo)}</div>
      </td>
    </>
  );
}

/** The source document cell: its number, then its date · due date. */
function DocCell({ docNo, date, dueDate }: { docNo: string; date: string; dueDate: string }) {
  return (
    <td className={pickerCell}>
      <div className="font-medium">{docNo}</div>
      <div className={sub}>{`${formatDate(date)} · ${dueDate ? formatDate(dueDate) : "—"}`}</div>
    </td>
  );
}

const right = `${pickerCell} text-right`;

/** P-01 columns (ui-spec): Reserve No. · Stone Code / Stock ID · lot … Open Pcs / Weight · Sale Price · Amount. */
export const RESERVE_LINE_COLUMNS: PickerColumn<SaleReserveLineRef>[] = [
  { title: "Reserve No.", sub: "Reserve date · Due date", plainSub: true, className: "w-[170px]", sortValue: (row) => row.reserveNo },
  ...stoneColumns<SaleReserveLineRef>(),
  { title: "Open Pcs", right: true, upper: true, sortValue: (row) => num(row.openPcs) },
  { title: "Open Weight", sub: "Cts", plainSub: true, right: true, upper: true, sortValue: (row) => num(row.openWeightCt) },
  { title: "Sale Price", right: true, upper: true, sortValue: (row) => num(row.netUnitPrice) },
  { title: "Amount", right: true, sortValue: (row) => num(row.openAmount) },
];

export function ReserveLineCells({ row }: { row: SaleReserveLineRef }) {
  return (
    <>
      <DocCell docNo={row.reserveNo} date={row.reserveDate} dueDate={row.dueDate} />
      <StoneCells row={row} />
      <td className={right}>{row.openPcs}</td>
      <td className={right}>{row.openWeightCt}</td>
      <td className={right}>{perUnit(row.netUnitPrice, row.priceUnit)}</td>
      <td className={right}>{row.openAmount}</td>
    </>
  );
}

/** P-03c columns: as P-01 with Memo Out No. (Memo Out date · Return due) and the Outstanding Pcs / Weight. No Own / Memo tag. */
export const MEMO_OUT_LINE_COLUMNS: PickerColumn<SaleMemoOutLineRef>[] = [
  { title: "Memo Out No.", sub: "Memo Out date · Return due", plainSub: true, className: "w-[170px]", sortValue: (row) => row.memoOutNo },
  ...stoneColumns<SaleMemoOutLineRef>(),
  { title: "Outstanding Pcs", right: true, upper: true, sortValue: (row) => num(row.outstandingPcs) },
  { title: "Outstanding Weight", sub: "Cts", plainSub: true, right: true, upper: true, sortValue: (row) => num(row.outstandingWeightCt) },
  { title: "Sale Price", right: true, upper: true, sortValue: (row) => num(row.netUnitPrice) },
  { title: "Amount", right: true, sortValue: (row) => num(memoOutLineAmount(row)) },
];

export function MemoOutLineCells({ row }: { row: SaleMemoOutLineRef }) {
  return (
    <>
      <DocCell docNo={row.memoOutNo} date={row.memoOutDate} dueDate={row.dueDate} />
      <StoneCells row={row} />
      <td className={right}>{row.outstandingPcs}</td>
      <td className={right}>{row.outstandingWeightCt}</td>
      <td className={right}>{perUnit(row.netUnitPrice, row.priceUnit)}</td>
      <td className={right}>{memoOutLineAmount(row)}</td>
    </>
  );
}

type Scope<R> = { currency: string; excluded: ReadonlySet<string>; onCancel: () => void; onConfirm: (rows: R[]) => void };

/** What differs between the customer pickers; the shell settings are shared. */
type SourceSpec<R> = {
  title: string;
  searchPlaceholder: string;
  searchLabel: string;
  columns: PickerColumn<R>[];
  rowKey: (row: R) => string;
  rowLabel: (row: R) => string;
  cells: (row: R) => ReactNode;
  empty: (currency: string) => string;
  what: string;
  /** Owner 2026-12-16: Stone code · Location · Stone · Color · Clarity dropdowns in the picker toolbar. */
  filterDefs: PickerFilterDef<R>[];
};

/** A customer picker's settings: title, search, Start → Due on the document date, flat list, the stone filters. */
function sourceLinePickerProps<R extends StoneRow>(spec: SourceSpec<R>, { currency, excluded, onCancel, onConfirm }: Scope<R>): StockPickerProps<R, Tab> {
  return {
    title: spec.title,
    filterDefs: spec.filterDefs,
    tabs: [],
    flat: true,
    searchPlaceholder: spec.searchPlaceholder,
    searchLabel: spec.searchLabel,
    dateLabels: { from: "Start", to: "Due" },
    columns: spec.columns,
    groups: flat,
    rowKey: spec.rowKey,
    rowLabel: spec.rowLabel,
    cells: spec.cells,
    emptyText: (_tab, filtered) => (filtered ? "Nothing matches your search." : spec.empty(currency)),
    loadError: (error) => saleLoadError(error, spec.what),
    excluded,
    onCancel,
    onConfirm,
  };
}

const RESERVE_SPEC: SourceSpec<SaleReserveLineRef> = {
  title: "Add From Reserve",
  searchPlaceholder: "Search Reserve No., Stock ID, Lot, Stone, Cer No.",
  searchLabel: "Search reserve lines",
  columns: RESERVE_LINE_COLUMNS,
  rowKey: (row) => row.reserveLineId,
  rowLabel: (row) => `Select ${row.stockId} of ${row.reserveNo}`,
  cells: (row) => <ReserveLineCells row={row} />,
  empty: (currency) => `No open reservations for this customer in ${currency}.`,
  what: "the reserve lines",
  filterDefs: stoneFilterDefs<SaleReserveLineRef>((row) => row),
};

const MEMO_OUT_SPEC: SourceSpec<SaleMemoOutLineRef> = {
  title: "Add From Memo Out",
  searchPlaceholder: "Search Memo Out No., Stock ID, Lot, Stone, Cer No.",
  searchLabel: "Search memo out lines",
  columns: MEMO_OUT_LINE_COLUMNS,
  rowKey: (row) => row.memoOutLineId,
  rowLabel: (row) => `Select ${row.stockId || row.lot || row.stone} of ${row.memoOutNo}`,
  cells: (row) => <MemoOutLineCells row={row} />,
  empty: (currency) => `No outstanding Memo Out for this customer in ${currency}.`,
  what: "the memo out lines",
  filterDefs: stoneFilterDefs<SaleMemoOutLineRef>((row) => row),
};

/** P-01 settings. */
export const reserveLinePickerProps = (scope: Scope<SaleReserveLineRef>) => sourceLinePickerProps(RESERVE_SPEC, scope);
/** P-03 settings. */
export const memoOutLinePickerProps = (scope: Scope<SaleMemoOutLineRef>) => sourceLinePickerProps(MEMO_OUT_SPEC, scope);

/** P-01 dialog with its live query. */
export function ReserveLinePicker({ customerId, ...scope }: Scope<SaleReserveLineRef> & { customerId: string }) {
  const filters = usePickerFilters<Tab>("ALL");
  const query = useReserveLines({ customerId, currency: scope.currency, q: filters.filter.q, from: filters.filter.from, to: filters.filter.to, exclude: [...scope.excluded] });
  return <StockPicker {...reserveLinePickerProps(scope)} filters={filters} data={sourceLinePickerData<SaleReserveLineRef>(query)} />;
}

/** P-03 dialog with its live query. */
export function MemoOutLinePicker({ customerId, ...scope }: Scope<SaleMemoOutLineRef> & { customerId: string }) {
  const filters = usePickerFilters<Tab>("ALL");
  const query = useMemoOutLines({ customerId, currency: scope.currency, q: filters.filter.q, from: filters.filter.from, to: filters.filter.to, exclude: [...scope.excluded] });
  return <StockPicker {...memoOutLinePickerProps(scope)} filters={filters} data={sourceLinePickerData(query)} />;
}

/**
 * P-02 "Add From Stock" (ADR-0058): the shared lot dialog over `fromStock.lots` (own stock loaded by Load to Stock first, with its
 * real Location, then Memo Stock lots; Sale permission is enough). An own-stock row's unit price is prefilled from the lot's Sale
 * Price (÷ the Selling Rate in a foreign currency) and stays editable.
 */
export function SaleStockPicker({ values, onClose, onAdd }: { values: SaleFormValues; onClose: () => void; onAdd: (lines: SaleLine[]) => void }) {
  const options = useQuery({ queryKey: saleKeys.options(values.customerId || undefined), queryFn: () => saleApi.options(values.customerId || undefined), staleTime: 60_000, retry: retryTransient });
  const book = useRateBook();
  const price = { currency: values.currency, exchangeRate: values.exchangeRate ?? "", companyCurrency: options.data?.companyCurrency ?? undefined, book };
  return (
    <MemoStockModal
      title="Add From Stock"
      fromStock
      showPrice={false}
      emptyText="No stock with anything available."
      pickedIds={pickedStockIds(values.lines)}
      onCancel={onClose}
      onConfirm={(items) => onAdd(items.map((item) => lotToSaleLine(item, price, salePhotoUrl)))}
    />
  );
}
