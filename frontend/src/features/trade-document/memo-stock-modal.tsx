"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { dec } from "@/features/quotation/lib/decimal";
import { formatMoneyText, formatUnitPrice, formatWeight } from "@/features/quotation/lib/format";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { cx } from "@/features/quotation/components/ui";
import { useDocText } from "@/i18n/doc-text";
import { memoStockLoadError, useMemoStock, type MemoStockItem } from "./memo-stock-api";
import { OWN_STOCK_UNAVAILABLE_TEXT, ownStockUnavailable, pickKey, useFromStock, type FromStockItem } from "./from-stock-api";
import { stockRef, stockRefLabel, type StockRefSource } from "./stock-ref";
import { transferLoadError, useTransferStock } from "@/features/stock-transfer-location/api";
import type { StockLot as TransferStockLot } from "@/features/stock-transfer-location/types";
import { useStockLots, type StockLot as AdjustmentStockLot } from "@/features/stock-adjustment/api";
import { OwnStockPicker } from "@/features/merge-split/components/own-stock-picker";
import type { OwnStockRow } from "@/features/merge-split/types";
import {
  PickerChip,
  PickerDialog,
  PickerFooter,
  PickerFrame,
  PickerGroupSubTh,
  PickerGroupTh,
  LotCell,
  PickerLoadMore,
  PickerMessage,
  PickerTh,
  PickerToolbar,
  pickerCell,
  pickerCheckbox,
  pickerCheckCell,
  pickerGroupTone,
  pickerHead,
  pickerIndexCell,
  pickerRowClass,
  pickerSub,
  lotSelectLabel,
  usePickerSort,
} from "./picker-ui";
import { stoneFilterDefs, usePickerFilters } from "./picker-filters";

/**
 * Ref. column (owner 2026-11-04/05, after Location): the transaction the item came from — the Memo Receive no. today,
 * a Load no. once the Load page exists — in bold with its Doc Date under it.
 */
export function RefCell({ item }: { item: StockRefSource }) {
  const ref = stockRef(item);
  const tx = useDocText();
  if (!ref) return <td className={pickerCell}>—</td>;
  return (
    <td className={pickerCell}>
      <div className="font-medium">
        {ref.docNo}
        {ref.type === "LOAD" && <span className="ml-1.5 text-[length:calc(11px+var(--gms-text-step))] font-normal text-gms-text-secondary">{tx("Load")}</span>}
      </div>
      <div className={pickerSub}>{ref.dateText}</div>
    </td>
  );
}

/**
 * Memo Stock picker (shared):
 * - Memo Return "Add Memo Stock" (memo-return design, SA-MR-11; look: design 139): the vendor's items in the return's
 *   currency, with Pending Pcs / Weight under the orange PENDING group, the price after the line discount (Q-MR-13)
 *   and amount.
 * - Quotation / Sale / Memo Out "Add From Stock" (look: designs 135 / 137 / 138): Memo Stock and our stock without
 *   prices; Pcs and Weight (cts) are plain columns.
 * - Stock Adjustment: our positive own stock at the selected Main Location, with current on-hand counts and unit price.
 * Every row is a lot (lot-based-stock): Memo Return reads `memoStock.lots`, From Stock `fromStock.lots`; one row per lot,
 * key `lotKey`, Lot chip over Stone Code and the note, no Stock ID anywhere. Location, Ref. Search + Start → Due (memo receive Doc
 * Date, Q-MR-10) filter; rows already on the document are left out; 50 a page with Load more. OK adds the checked rows.
 * - Stock Transfer Location "From Stock" (ADR-0060 D11, FE-STL-003): `source: "stock-transfer-location"` reads
 *   `GET /api/inventory/v1/stock-transfer-location/stock` (our own lots with on hand > 0 at any location); the lots
 *   on the document go to the server as `exclude` (stock UUIDs). Pcs / Weight are on hand, plus the Stock Price.
 */
type PickerItem = MemoStockItem | FromStockItem;

/** INV-20261204-002 E-4: a search or date filter that matches nothing says so, not that there is no stock at all. */
export const NO_STOCK_MATCH_TEXT = "No stock matches your search.";
export const pickerEmptyText = (emptyText: string, filter: { q: string; from: string; to: string }) =>
  filter.q.trim() || filter.from || filter.to ? NO_STOCK_MATCH_TEXT : emptyText;
type MemoStockModalProps = {
  title: string;
  showPrice: boolean;
  emptyText: string;
  /** Existing lot keys, or Stock UUIDs for the Stock Adjustment picker. */
  pickedIds: Set<string>;
  onCancel: () => void;
} & (
  | {
      /** Memo Return: the vendor's Memo Stock lots in its currency (`memoStock.lots`). */
      fromStock?: false;
      source?: undefined;
      vendorId: string;
      currency: string;
      onConfirm: (items: MemoStockItem[]) => void;
    }
  | {
      /**
       * load-to-stock phase 2 (quotation ui-spec Revision 3): the customer-side "Add From Stock" list of Memo Stock and
       * our stock (`fromStock.lots`, one row per lot); Location tells the source.
       */
      fromStock: true;
      source?: undefined;
      vendorId?: undefined;
      currency?: undefined;
      onConfirm: (items: FromStockItem[]) => void;
    }
  | {
      /** Stock Transfer Location (ADR-0060 D11): our own lots from backend-api-inventory. */
      source: "stock-transfer-location";
      /** Stock UUIDs of the lots already on the document (sent as `exclude`). */
      exclude: readonly string[];
      fromStock?: undefined;
      vendorId?: undefined;
      currency?: undefined;
      onConfirm: (items: TransferStockLot[]) => void;
    }
  | {
      /** Stock Adjustment: own stock only, filtered to the selected Main Location. */
      source: "stock-adjustment";
      location: string;
      vendorId?: undefined;
      currency?: undefined;
      fromStock?: undefined;
      onConfirm: (items: AdjustmentStockLot[]) => void;
    }
  | {
      /**
       * merge-split P-01 (FE-MS-003, ADR-0060): our own stock only, one row per Stock ID with its available on hand
       * (`GET /merge-split/stock`); `pickedIds` are the stock UUIDs on the document, sent as `exclude`.
       */
      source: "merge-split";
      locations: readonly string[];
      excludeDocId?: string;
      currency: string;
      vendorId?: undefined;
      fromStock?: undefined;
      onConfirm: (items: OwnStockRow[]) => void;
    }
);

/**
 * The picker key of a transfer lot: its stock UUID. lot-based-stock Revision 2 (FE-LOT-R2-001): several stocks can share
 * one `lotKey` (own lot key without price), so the lot key no longer identifies a row.
 */
export const transferLotKey = (lot: Pick<TransferStockLot, "stockUuid">) => lot.stockUuid;

/** A transfer lot in the picker's row shape: on hand as Pcs / Weight, the Stock Price as the unit price. */
export function transferPickerRow(lot: TransferStockLot): FromStockItem {
  const { attrs } = lot;
  return {
    lotKey: transferLotKey(lot),
    source: "OWN_STOCK",
    lot: attrs.lot,
    merged: false,
    stoneCode: attrs.stoneCode,
    stone: attrs.stone,
    shape: attrs.shape,
    size: attrs.size,
    color: attrs.color,
    clarity: attrs.clarity,
    cutting: attrs.cutting,
    quality: attrs.quality,
    cerType: attrs.cerType,
    cerNo: attrs.cerNo,
    location: lot.location || attrs.location,
    itemNote: "",
    ref: { type: "LOAD", id: "", docNo: lot.refDocNo, docDate: lot.refDocDate },
    refCount: 1,
    pendingPcs: lot.onHandPcs,
    pendingWeightCt: lot.onHandWeightCt,
    priceUnit: lot.priceUnit,
    unitPrice: lot.stockPrice,
    netUnitPrice: lot.stockPrice,
    amount: null,
    currency: lot.currency,
    vendor: null,
  } as unknown as FromStockItem;
}

/** Ref. date filter on the loaded rows (the transfer stock route has no date parameters). */
export const inDateRange = (date: string, from: string, to: string) => (!from || date >= from) && (!to || date <= to);

const NO_EXCLUDE: readonly string[] = [];

export function MemoStockModal(props: MemoStockModalProps) {
  if ("source" in props && props.source === "stock-adjustment") return <StockAdjustmentStockPicker props={props} />;
  if ("source" in props && props.source === "merge-split") {
    const { title, emptyText, pickedIds, locations, excludeDocId, currency, onCancel, onConfirm } = props;
    return <OwnStockPicker title={title} emptyText={emptyText} pickedIds={pickedIds} locations={locations} excludeDocId={excludeDocId} currency={currency} onCancel={onCancel} onConfirm={onConfirm} />;
  }
  return <MemoStockContent props={props as ExistingMemoStockModalProps} />;
}

type ExistingMemoStockModalProps = Exclude<MemoStockModalProps, { source: "stock-adjustment" } | { source: "merge-split" }>;

// Owner 2026-12-16: Stone code · Location · Stone · Color · Clarity dropdowns in the picker toolbar.
const ITEM_FILTERS = stoneFilterDefs<PickerItem>((item) => item);

function MemoStockContent({ props }: { props: ExistingMemoStockModalProps }) {
  const { title, vendorId, currency, showPrice, emptyText, pickedIds, onCancel } = props;
  const fromStock = props.fromStock === true;
  const transfer = props.source === "stock-transfer-location";
  const transferExclude = props.source === "stock-transfer-location" ? props.exclude : NO_EXCLUDE;
  const titleId = useId();
  const [search, setSearch] = useState("");
  const nf = useNumberFormat();
  const tx = useDocText();
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());

  useEffect(() => {
    const timer = setTimeout(() => setQ(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const memoStock = useMemoStock(fromStock || transfer ? { vendorId: "", currency: "", q, from, to } : { vendorId: vendorId ?? "", currency: currency ?? "", q, from, to });
  const ownAndMemo = useFromStock({ q, from, to }, fromStock);
  const transferStock = useTransferStock({ q, exclude: transferExclude }, transfer);
  const stock = transfer ? transferStock : fromStock ? ownAndMemo : memoStock;
  const transferLots = useMemo(() => {
    const excluded = new Set(transferExclude);
    return (transferStock.data?.pages ?? []).flatMap((page) => page.items).filter((lot) => !excluded.has(lot.stockUuid));
  }, [transferStock.data, transferExclude]);
  const pages = (transfer ? [{ items: transferLots.filter((lot) => inDateRange(lot.refDocDate, from, to)).map(transferPickerRow) }] : (stock.data?.pages ?? [])) as {
    items: PickerItem[];
    ownStock?: "OK" | "UNAVAILABLE";
  }[];
  const keyOf = (item: PickerItem) => pickKey(item);
  const items = pages.flatMap((page) => page.items).filter((item) => !pickedIds.has(keyOf(item)));
  // FE-LS-P2-03: our stock down → Memo Stock rows stay listed and pickable under a notice (also instead of the empty text).
  const ownDown = fromStock && ownStockUnavailable(pages as { ownStock: "OK" | "UNAVAILABLE" }[]);
  const filtered = usePickerFilters(items, ITEM_FILTERS);
  const allChecked = filtered.rows.length > 0 && filtered.rows.every((item) => checked.has(keyOf(item)));
  // From Stock (Quotation, Reserve, Memo Out, Sale) adds Sale Price + Amount after Weight (cts).
  const columns = showPrice ? 12 : fromStock ? 12 : transfer ? 11 : 10;
  const pending = pickerGroupTone.orange;
  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const confirm = () => {
    const picked = items.filter((item) => checked.has(keyOf(item)));
    if (props.source === "stock-transfer-location") {
      const byKey = new Map(transferLots.map((lot) => [transferLotKey(lot), lot]));
      props.onConfirm(picked.flatMap((item) => byKey.get(keyOf(item)) ?? []));
    } else if (props.fromStock) props.onConfirm(picked);
    else props.onConfirm(picked);
  };
  // Memo Return has the PENDING group row (2-row header); From Stock has a single 56 px header row.
  const rows = showPrice ? 2 : undefined;
  // Owner 2026-12-07: every column sorts (the rows loaded so far).
  const num = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
  const sale = (item: PickerItem) => item as PickerItem & { salePrice?: string | null; saleAmount?: string | null };
  const { rows: shown, sortProps } = usePickerSort(filtered.rows, {
    lot: (item) => item.lot,
    location: (item) => item.location,
    ref: (item) => stockRef(item)?.docNo,
    stone: (item) => item.stone,
    color: (item) => [item.color, item.clarity].filter(Boolean).join(" · "),
    cer: (item) => item.cerType,
    pcs: (item) => num(item.pendingPcs),
    weight: (item) => num(item.pendingWeightCt),
    salePrice: (item) => num(sale(item).salePrice),
    saleAmount: (item) => num(sale(item).saleAmount),
    stockPrice: (item) => num(item.unitPrice),
    price: (item) => num(item.netUnitPrice),
    amount: (item) => num(item.amount),
  });

  return (
    <PickerDialog titleId={titleId} title={title} onClose={onCancel}>
      <PickerToolbar
        selection={{ count: checked.size, total: filtered.rows.length, allSelected: allChecked, onSelectAll: () => setChecked((prev) => new Set([...prev, ...filtered.rows.map(keyOf)])), onClear: () => setChecked(new Set()) }}
        filter={filtered.filter}
        search={
          transfer
            ? { value: search, onChange: setSearch, placeholder: "Search Stock ID, Lot, Stone Code, Ref. No., Location", label: "Search stock", maxLength: 100 }
            : { value: search, onChange: setSearch, placeholder: "Search Lot, Stone, Stone Code, Cer No., Doc No., Location", label: "Search memo stock" }
        }
        dates={{ from, to, onFrom: setFrom, onTo: setTo, fromLabel: "Received from", toLabel: "Received to" }}
      />
      <PickerFrame footer={<PickerFooter count={checked.size} onCancel={onCancel} onOk={confirm} />}>
        <thead className={pickerHead}>
          <tr className={showPrice ? undefined : "h-14"}>
            <th scope="col" rowSpan={rows} className="w-14 px-4">
              <input
                type="checkbox"
                aria-label="Select all"
                className={pickerCheckbox}
                checked={allChecked}
                disabled={filtered.rows.length === 0}
                onChange={() => setChecked(allChecked ? new Set() : new Set(filtered.rows.map(keyOf)))}
              />
            </th>
            <th scope="col" rowSpan={rows} className="w-8 text-sm font-medium">#</th>
            <PickerTh rowSpan={rows} title="Lot" sub="Stone Code" plainSub sort={sortProps("lot")} />
            <PickerTh rowSpan={rows} title="Location" upper sort={sortProps("location")} />
            <PickerTh rowSpan={rows} title="Ref." sub="Doc Date" plainSub sort={sortProps("ref")} />
            <PickerTh rowSpan={rows} title="Stone" sub="Shape · Size" upper sort={sortProps("stone")} />
            <PickerTh rowSpan={rows} title="Color · Clarity" sub="Cutting · Quality" upper sort={sortProps("color")} />
            <PickerTh rowSpan={rows} title="Cer Type" sub="Cer No." upper sort={sortProps("cer")} />
            {showPrice ? (
              <PickerGroupTh title="Pending" span={2} tone="orange" />
            ) : (
              <>
                <PickerTh title="Pcs" right upper className="w-[90px]" sort={sortProps("pcs")} />
                <PickerTh title="Weight (Cts)" right className="w-[110px]" sort={sortProps("weight")} />
                {fromStock && <PickerTh title="Sale Price" sub="Unit" right upper sort={sortProps("salePrice")} />}
                {fromStock && <PickerTh title="Amount" right sort={sortProps("saleAmount")} />}
                {transfer && <PickerTh title="Stock Price" sub="Unit" right upper sort={sortProps("stockPrice")} />}
              </>
            )}
            {showPrice && <PickerTh rowSpan={rows} title="Price" sub="Unit" right upper sort={sortProps("price")} />}
            {showPrice && <PickerTh rowSpan={rows} title="Amount" right sort={sortProps("amount")} />}
          </tr>
          {showPrice && (
            <tr>
              <PickerGroupSubTh title="Pcs" tone="orange" className="w-[90px]" sort={sortProps("pcs")} />
              <PickerGroupSubTh title="Weight (Cts)" tone="orange" className="w-[100px]" sort={sortProps("weight")} />
            </tr>
          )}
        </thead>
        <tbody>
          {stock.isPending && <PickerMessage span={columns}>Loading…</PickerMessage>}
          {stock.isError && (
            <PickerMessage span={columns} error>
              {transfer ? transferLoadError(stock.error, "stock") : memoStockLoadError(stock.error)}
            </PickerMessage>
          )}
          {ownDown && (
            <tr>
              <td colSpan={columns} className="bg-[#FFF8E6] px-4 py-3 text-sm text-[#7A5A00]">
                <span role="status">{tx(OWN_STOCK_UNAVAILABLE_TEXT)}</span>
                {" — "}
                <button type="button" className="font-medium underline" disabled={stock.isRefetching} onClick={() => void stock.refetch()}>
                  {tx("Retry")}
                </button>
              </td>
            </tr>
          )}
          {stock.isSuccess && items.length === 0 && !ownDown && <PickerMessage span={columns}>{pickerEmptyText(emptyText, { q, from, to })}</PickerMessage>}
          {shown.map((item, index) => {
            const key = keyOf(item);
            const ticked = checked.has(key);
            return (
              <tr key={key} onClick={() => toggle(key)} className={pickerRowClass(ticked)}>
                <td className={pickerCheckCell}>
                  <input
                    type="checkbox"
                    aria-label={lotSelectLabel(item.lot, item.stoneCode, stockRefLabel(item))}
                    className={pickerCheckbox}
                    checked={ticked}
                    onChange={() => toggle(key)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </td>
                <td className={pickerIndexCell}>{index + 1}</td>
                <LotCell lot={item.lot} stoneCode={item.stoneCode} note={item.itemNote} detail={fromStock ? item.vendor?.code : undefined} />
                <td className={pickerCell}>{item.location}</td>
                <RefCell item={item} />
                <td className={pickerCell}>
                  <div className="font-medium">{item.stone}</div>
                  <div className={pickerSub}>{[item.shape, item.size].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={pickerCell}>
                  <div>{[item.color, item.clarity].filter(Boolean).join(" · ")}</div>
                  <div className={pickerSub}>{[item.cutting, item.quality].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={pickerCell}>
                  {item.cerType && <PickerChip>{item.cerType}</PickerChip>}
                  <div className={pickerSub}>{item.cerNo}</div>
                </td>
                <td className={cx(pickerCell, "text-right tabular-nums", showPrice && pending.cell)}>{item.pendingPcs}</td>
                <td className={cx(pickerCell, "text-right tabular-nums", showPrice && pending.cell)}>{formatWeight(dec(item.pendingWeightCt), nf.weightPlaces)}</td>
                {fromStock && !showPrice && <SalePriceCells item={item} />}
                {transfer && (
                  <td className={cx(pickerCell, "text-right tabular-nums")}>
                    {formatUnitPrice(item.unitPrice ?? "0", nf.pricePlaces)} {item.currency}
                    <div className={pickerSub}>{item.priceUnit === "PER_PCS" ? "pcs" : "cts"}</div>
                  </td>
                )}
                {showPrice && (
                  <td className={cx(pickerCell, "text-right tabular-nums")}>
                    {formatUnitPrice(item.netUnitPrice ?? "0", nf.pricePlaces)} {item.currency}
                    <div className={pickerSub}>{item.priceUnit === "PER_PCS" ? "pcs" : "cts"}</div>
                  </td>
                )}
                {showPrice && <td className={cx(pickerCell, "text-right tabular-nums")}>{formatMoneyText(item.amount ?? "0", nf.pricePlaces)}</td>}
              </tr>
            );
          })}
          {stock.hasNextPage && <PickerLoadMore span={columns} loading={stock.isFetchingNextPage} onMore={() => void stock.fetchNextPage()} />}
        </tbody>
      </PickerFrame>
    </PickerDialog>
  );
}

const LOT_FILTERS = stoneFilterDefs<AdjustmentStockLot>((item) => item.attrs);

function StockAdjustmentStockPicker({ props }: { props: Extract<MemoStockModalProps, { source: "stock-adjustment" }> }) {
  const titleId = useId();
  const nf = useNumberFormat();
  const tx = useDocText();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  useEffect(() => {
    const timer = setTimeout(() => setQ(search), 250);
    return () => clearTimeout(timer);
  }, [search]);
  const stock = useStockLots(props.location, q, [...props.pickedIds], true);
  const items = (stock.data?.pages ?? []).flatMap((page) => page.items);
  const filtered = usePickerFilters(items, LOT_FILTERS);
  const allChecked = filtered.rows.length > 0 && filtered.rows.every((item) => checked.has(item.stockUuid));
  const num = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
  const { rows: shown, sortProps } = usePickerSort(filtered.rows, {
    lot: (item) => item.attrs.lot,
    ref: (item) => item.refDocNo,
    stone: (item) => item.attrs.stone,
    color: (item) => [item.attrs.color, item.attrs.clarity].filter(Boolean).join(" · "),
    location: (item) => item.attrs.location,
    pcs: (item) => num(item.onHandPcs),
    weight: (item) => num(item.onHandWeightCt),
    price: (item) => num(item.stockPrice),
  });
  const toggle = (id: string) => setChecked((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  return (
    <PickerDialog titleId={titleId} title={`${tx(props.title)} · ${props.location}`} onClose={props.onCancel}>
      <PickerToolbar selection={{ count: checked.size, total: filtered.rows.length, allSelected: allChecked, onSelectAll: () => setChecked((prev) => new Set([...prev, ...filtered.rows.map((item) => item.stockUuid)])), onClear: () => setChecked(new Set()) }} filter={filtered.filter} search={{ value: search, onChange: setSearch, placeholder: "Search Stock ID, Lot, Stone Code or Reference", label: "Search stock" }} />
      <PickerFrame minWidth="min-w-[1100px]" footer={<PickerFooter count={checked.size} onCancel={props.onCancel} onOk={() => props.onConfirm(items.filter((item) => checked.has(item.stockUuid)))} />}>
        <thead className={pickerHead}>
          <tr className="h-14">
            <th scope="col" className="w-14 px-4"><input type="checkbox" aria-label={tx("Select all stock")} className={pickerCheckbox} checked={allChecked} disabled={filtered.rows.length === 0} onChange={() => setChecked(allChecked ? new Set() : new Set(filtered.rows.map((item) => item.stockUuid)))} /></th>
            <th scope="col" className="w-8 text-sm font-medium">#</th>
            {/* Owner 2026-12-08: the first column is Lot over Stone Code, as in the other From Stock pickers. */}
            <PickerTh title="Lot" sub="Stone Code" plainSub sort={sortProps("lot")} />
            <PickerTh title="Reference" sub="Doc Date" plainSub sort={sortProps("ref")} />
            <PickerTh title="Stone" sub="Shape · Size" upper sort={sortProps("stone")} />
            <PickerTh title="Color · Clarity" sub="Cutting · Quality" upper sort={sortProps("color")} />
            <PickerTh title="Location" upper sort={sortProps("location")} />
            <PickerTh title="Pcs" right upper className="w-[90px]" sort={sortProps("pcs")} />
            <PickerTh title="Weight (Cts)" right className="w-[110px]" sort={sortProps("weight")} />
            <PickerTh title="Price" sub="Unit" right upper sort={sortProps("price")} />
          </tr>
        </thead>
        <tbody>
          {stock.isPending && <PickerMessage span={10}>Loading stock…</PickerMessage>}
          {stock.isError && <PickerMessage span={10} error>{tx("Could not load stock.")} <button type="button" className="underline" onClick={() => void stock.refetch()}>{tx("Retry")}</button></PickerMessage>}
          {stock.isSuccess && items.length === 0 && <PickerMessage span={10}>{props.emptyText}</PickerMessage>}
          {shown.map((item, index) => {
            const selected = checked.has(item.stockUuid);
            return <tr key={item.stockUuid} onClick={() => toggle(item.stockUuid)} className={pickerRowClass(selected)}>
              <td className={pickerCheckCell}><input type="checkbox" aria-label={`Select ${item.stockId}`} className={pickerCheckbox} checked={selected} onChange={() => toggle(item.stockUuid)} onClick={(event) => event.stopPropagation()} /></td>
              <td className={pickerIndexCell}>{index + 1}</td>
              <LotCell lot={item.attrs.lot} stoneCode={item.attrs.stoneCode} note="" />
              <td className={pickerCell}><div className="font-medium">{item.refDocNo || "—"}</div><div className={pickerSub}>{item.refDocDate}</div></td>
              <td className={pickerCell}><div className="font-medium">{item.attrs.stone}</div><div className={pickerSub}>{[item.attrs.shape, item.attrs.size].filter(Boolean).join(" · ")}</div></td>
              <td className={pickerCell}><div>{[item.attrs.color, item.attrs.clarity].filter(Boolean).join(" · ")}</div><div className={pickerSub}>{[item.attrs.cutting, item.attrs.quality].filter(Boolean).join(" · ")}</div></td>
              <td className={pickerCell}>{item.attrs.location}</td>
              <td className={cx(pickerCell, "text-right tabular-nums")}>{item.onHandPcs}</td>
              <td className={cx(pickerCell, "text-right tabular-nums")}>{formatWeight(dec(item.onHandWeightCt), nf.weightPlaces)}</td>
              <td className={cx(pickerCell, "text-right tabular-nums")}>{formatUnitPrice(item.stockPrice, nf.pricePlaces)}<div className={pickerSub}>{item.priceUnit === "PER_PCS" ? "pcs" : "cts"}</div></td>
            </tr>;
          })}
          {stock.hasNextPage && <PickerLoadMore span={10} loading={stock.isFetchingNextPage} onMore={() => void stock.fetchNextPage()} />}
        </tbody>
      </PickerFrame>
    </PickerDialog>
  );
}

/** Sale Price (with its currency and unit) and the server-computed Amount of a From Stock row; "—" when the lot has no price (Memo Stock). */
function SalePriceCells({ item }: { item: FromStockItem }) {
  const nf = useNumberFormat();
  const row = item as FromStockItem & { salePrice?: string | null; saleAmount?: string | null; saleCurrency?: string | null };
  const priced = row.salePrice != null && row.saleAmount != null;
  return (
    <>
      <td className={cx(pickerCell, "text-right tabular-nums")}>
        {priced ? `${formatUnitPrice(row.salePrice!, nf.pricePlaces)}${row.saleCurrency ? ` ${row.saleCurrency}` : ""}` : "—"}
        <div className={pickerSub}>{item.priceUnit === "PER_PCS" ? "pcs" : "cts"}</div>
      </td>
      <td className={cx(pickerCell, "text-right tabular-nums")}>{priced ? formatMoneyText(row.saleAmount!, nf.pricePlaces) : "—"}</td>
    </>
  );
}
