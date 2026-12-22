"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { cx } from "@/features/quotation/components/ui";
import { dec, ZERO } from "@/features/quotation/lib/decimal";
import { formatMoneyText, formatUnitPrice, formatWeight } from "@/features/quotation/lib/format";
import {
  PickerChip,
  PickerDialog,
  PickerFooter,
  PickerFrame,
  PickerLoadMore,
  PickerMessage,
  PickerTh,
  usePickerSort,
  PickerToolbar,
  pickerCell,
  pickerCheckbox,
  pickerCheckCell,
  pickerHead,
  pickerIndexCell,
  pickerRowClass,
  pickerSub,
} from "@/features/trade-document/picker-ui";
import { mergeSplitLoadError, useOwnStock } from "../api";
import type { OwnStockRow } from "../types";
import { stoneFilterDefs, usePickerFilters } from "@/features/trade-document/picker-filters";
import { SelectPopup } from "@/components/ui/select-popup";
import { useDocText } from "@/i18n/doc-text";

export const OWN_STOCK_EMPTY = "No own stock available";
export const OWN_STOCK_SEARCH = "Search Stock ID, Stone Code, Lot, Cer No., Location";
const SPAN = 12;

export type OwnStockPickerProps = {
  title: string;
  emptyText?: string;
  /** Stock UUIDs already on the document (sent as `exclude`). */
  pickedIds: ReadonlySet<string>;
  locations: readonly string[];
  excludeDocId?: string;
  currency: string;
  onCancel: () => void;
  onConfirm: (items: OwnStockRow[]) => void;
};

/**
 * merge-split P-01 "Add From Stock" (FE-MS-003): our own stock only, one row per Stock ID with its available on hand
 * (Q-MS-01/02, `GET /merge-split/stock`). Search (250 ms) + Location filter, 50 a page with Load more, OK adds the
 * ticked rows. Rendered through `MemoStockModal` with `source: "merge-split"`; no Memo Stock fallback.
 */
// Owner 2026-12-16: Stone code · Stone · Color · Clarity dropdowns beside the existing Location filter.
const STOCK_FILTERS = stoneFilterDefs<OwnStockRow>((item) => ({ ...item.attrs, location: item.location })).filter((def) => def.key !== "location");

export function OwnStockPicker({ title, emptyText = OWN_STOCK_EMPTY, pickedIds, locations, excludeDocId, currency, onCancel, onConfirm }: OwnStockPickerProps) {
  const titleId = useId();
  const nf = useNumberFormat();
  const tx = useDocText();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [location, setLocation] = useState("");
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
  const exclude = useMemo(() => [...pickedIds].sort(), [pickedIds]);
  const stock = useOwnStock({ q, location, exclude, excludeDocId }, true);
  const items = (stock.data?.pages ?? []).flatMap((page) => page.items).filter((item) => !pickedIds.has(item.stockUuid) && (item.availPcs > 0 || dec(item.availWeightCt) > ZERO));
  const num = (value: string | number | null | undefined) => (value === null || value === undefined || value === "" ? null : Number(value));
  // Owner 2026-12-07: every column sorts (the rows loaded so far).
  const filtered = usePickerFilters(items, STOCK_FILTERS);
  const { rows: shown, sortProps } = usePickerSort(filtered.rows, {
    code: (item) => item.attrs.stoneCode,
    location: (item) => item.location,
    stone: (item) => item.attrs.stone,
    color: (item) => [item.attrs.color, item.attrs.clarity].filter(Boolean).join(" · "),
    cer: (item) => item.attrs.cerType,
    pcs: (item) => num(item.availPcs),
    weight: (item) => num(item.availWeightCt),
    cost: (item) => num(item.unitCostBase),
    salePrice: (item) => num(item.salePrice),
    amount: (item) => num(item.costAmountBase),
  });
  const allChecked = filtered.rows.length > 0 && filtered.rows.every((item) => checked.has(item.stockUuid));
  const toggle = (id: string) =>
    setChecked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const locationFilter = (
    <label className="flex h-9 items-center gap-2 text-sm">
      <span className="text-gms-text-secondary">{tx("Location")}</span>
      <select aria-label={tx("Location filter")} value={location} onChange={(event) => setLocation(event.target.value)} className="h-9 rounded-gms-md border border-gms-border bg-white px-2">
        <option value="">{tx("All")}</option>
        {locations.map((name) => (
          <option key={name} value={name}>{name}</option>
        ))}
      </select>
      <SelectPopup />
    </label>
  );
  return (
    <PickerDialog titleId={titleId} title={title} onClose={onCancel}>
      <PickerToolbar selection={{ count: checked.size, total: filtered.rows.length, allSelected: allChecked, onSelectAll: () => setChecked((prev) => new Set([...prev, ...filtered.rows.map((item) => item.stockUuid)])), onClear: () => setChecked(new Set()) }} lead={locationFilter} filter={filtered.filter} search={{ value: search, onChange: setSearch, placeholder: OWN_STOCK_SEARCH, label: "Search stock", maxLength: 100 }} />
      <PickerFrame minWidth="min-w-[1250px]" footer={<PickerFooter count={checked.size} onCancel={onCancel} onOk={() => onConfirm(items.filter((item) => checked.has(item.stockUuid)))} />}>
        <thead className={pickerHead}>
          <tr className="h-14">
            <th scope="col" className="w-14 px-4">
              <input type="checkbox" aria-label={tx("Select all stock")} className={pickerCheckbox} checked={allChecked} disabled={filtered.rows.length === 0} onChange={() => setChecked(allChecked ? new Set() : new Set(filtered.rows.map((item) => item.stockUuid)))} />
            </th>
            <th scope="col" className="w-8 text-sm font-medium">#</th>
            <PickerTh title="Stone Code" sub="Stock ID · Lot" plainSub sort={sortProps("code")} />
            <PickerTh title="Location" upper sort={sortProps("location")} />
            <PickerTh title="Stone" sub="Shape · Size" upper sort={sortProps("stone")} />
            <PickerTh title="Color · Clarity" sub="Cutting · Quality" upper sort={sortProps("color")} />
            <PickerTh title="Cer Type" sub="Cer No." upper sort={sortProps("cer")} />
            <PickerTh title="Avail. Pcs" right upper className="w-[90px]" sort={sortProps("pcs")} />
            <PickerTh title="Avail. Weight" right className="w-[110px]" sort={sortProps("weight")} />
            <PickerTh title="Cost" sub="Unit" right upper sort={sortProps("cost")} />
            <PickerTh title="Sale Price" sub="Unit" right upper sort={sortProps("salePrice")} />
            <PickerTh title="Amount" right sort={sortProps("amount")} />
          </tr>
        </thead>
        <tbody>
          {stock.isPending && <PickerMessage span={SPAN}>Loading…</PickerMessage>}
          {stock.isError && (
            <PickerMessage span={SPAN} error>
              {tx(mergeSplitLoadError(stock.error, "own stock"))}{" "}
              <button type="button" className="underline" onClick={() => void stock.refetch()}>{tx("Retry")}</button>
            </PickerMessage>
          )}
          {stock.isSuccess && items.length === 0 && <PickerMessage span={SPAN}>{emptyText}</PickerMessage>}
          {shown.map((item, index) => {
            const selected = checked.has(item.stockUuid);
            const unit = item.priceUnit === "PER_PCS" ? "pcs" : "cts";
            return (
              <tr key={item.stockUuid} onClick={() => toggle(item.stockUuid)} className={pickerRowClass(selected)} data-stock-id={item.stockId}>
                <td className={pickerCheckCell}>
                  <input type="checkbox" aria-label={tx(`Select ${item.stockId}`)} className={pickerCheckbox} checked={selected} onChange={() => toggle(item.stockUuid)} onClick={(event) => event.stopPropagation()} />
                </td>
                <td className={pickerIndexCell}>{index + 1}</td>
                <td className={pickerCell}>
                  <div className="font-medium">{item.attrs.stoneCode || "—"}</div>
                  <div className={pickerSub}>
                    <span className="font-mono">{item.stockId}</span>
                    {item.lot ? ` · ${item.lot}` : ""}
                  </div>
                </td>
                <td className={pickerCell}>{item.location}</td>
                <td className={pickerCell}>
                  <div className="font-medium">{item.attrs.stone}</div>
                  <div className={pickerSub}>{[item.attrs.shape, item.attrs.size].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={pickerCell}>
                  <div>{[item.attrs.color, item.attrs.clarity].filter(Boolean).join(" · ")}</div>
                  <div className={pickerSub}>{[item.attrs.cutting, item.attrs.quality].filter(Boolean).join(" · ")}</div>
                </td>
                <td className={pickerCell}>
                  {item.attrs.cerType ? <PickerChip>{item.attrs.cerType}</PickerChip> : <span className={pickerSub}>{tx("No certificate")}</span>}
                  <div className={pickerSub}>{item.attrs.cerNo}</div>
                </td>
                <td className={cx(pickerCell, "text-right tabular-nums")}>{item.availPcs}</td>
                <td className={cx(pickerCell, "text-right tabular-nums")}>{formatWeight(dec(item.availWeightCt), nf.weightPlaces)}</td>
                <td className={cx(pickerCell, "text-right tabular-nums")}>
                  {formatUnitPrice(item.unitCostBase, nf.pricePlaces)} {currency}
                  <div className={pickerSub}>{unit}</div>
                </td>
                <td className={cx(pickerCell, "text-right tabular-nums")}>
                  {formatUnitPrice(item.salePrice, nf.pricePlaces)} {item.currency || currency}
                  <div className={pickerSub}>{unit}</div>
                </td>
                <td className={cx(pickerCell, "text-right tabular-nums")}>{formatMoneyText(item.costAmountBase, nf.pricePlaces)}</td>
              </tr>
            );
          })}
          {stock.hasNextPage && <PickerLoadMore span={SPAN} loading={stock.isFetchingNextPage} onMore={() => void stock.fetchNextPage()} />}
        </tbody>
      </PickerFrame>
    </PickerDialog>
  );
}
