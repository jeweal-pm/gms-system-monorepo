"use client";

import Link from "next/link";
import { useRef, type MouseEvent } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { REPORT_TABLE_FRAME, REPORT_TABLE_SCROLL } from "@/features/trade-document/table-row";
import { useHeadBand } from "@/features/trade-document/use-head-band";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import {
  pickerCell,
  pickerCheckbox,
  pickerCheckCell,
  pickerGroupHover,
  pickerGroupTone,
  pickerHead,
  pickerIndexCell,
  pickerPurpleTicked,
  pickerRowClass,
  pickerSub,
  PickerGroupTh,
} from "@/features/trade-document/picker-ui";
import { GroupSortTh, PlainTh, SortTh } from "@/features/stock-card/components/parts";
import { AMOUNT_TOOLTIP, cardName, detailLine, formatPcs, formatWeight, noCostNote, PL_TOOLTIP, rowNumber, stockValueHref, unpricedNote, type ListSortKey, type SortDir } from "../model";
import type { ValueRow, ValueTotals } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";
import { AmountText, PriceBlock, ProfitLossText, ReservedNote, UnitText } from "./value-cells";

type TableProps = {
  rows: readonly ValueRow[];
  /** Server totals of the whole filtered set (never the sum of the page rows). */
  totals: ValueTotals;
  page: number;
  pageSize: number;
  prefs: ViewPrefs;
  sort: { key: ListSortKey; dir: SortDir };
  onSort: (key: ListSortKey) => void;
  selected: ReadonlySet<string>;
  onToggle: (row: ValueRow) => void;
  /** Opens the card (route push); the stone code is also a real link, so Enter on it works without this. */
  onOpen: (cardKey: string) => void;
};

const balanceTone = pickerGroupTone.purple;
const numCell = "px-3 py-2 text-right align-middle tabular-nums whitespace-nowrap";

/** A press on a control or link inside the row never opens the card twice. */
const fromControl = (event: MouseEvent) => (event.target as HTMLElement).closest("a, button, input, label") !== null;

/**
 * The list table (V1 / V4): 66 px rows on the picker table kit, a checkbox for Print, LOCATION, STONE CODE, LOT NO., the
 * purple BALANCE group (Pcs, Weight, Price with its source, Unit, Amount) and Profit/Loss. The whole row opens the card;
 * the checkbox does not. The Total row comes from the server.
 */
export function StockValueTable({ rows, totals, page, pageSize, prefs, sort, onSort, selected, onToggle, onOpen }: TableProps) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const showLocation = isShown(prefs, "location");
  const showLot = isShown(prefs, "lot");
  const showUnit = isShown(prefs, "unit");
  const showSource = isShown(prefs, "priceSource");
  const labelSpan = 3 + (showLocation ? 1 : 0) + (showLot ? 1 : 0);
  // Owner 2026-12-18: fixed-height scroll box like the other reports, so the pager stays on screen.
  const band = useRef<HTMLDivElement>(null);
  useHeadBand(band);
  return (
    <div className={cx(REPORT_TABLE_FRAME, "border-gms-border")}>
    <div ref={band} className={REPORT_TABLE_SCROLL}>
      <table className="w-full min-w-[1200px] border-collapse whitespace-nowrap text-sm text-gms-text-heading">
        <caption className="sr-only">{tx("Stock value: balance valued at the current price, by stone code, location and lot")}</caption>
        <thead className={pickerHead}>
          <tr>
            <PlainTh rowSpan={2} className="w-14">
              <span className="sr-only">{tx("Select")}</span>
            </PlainTh>
            <PlainTh rowSpan={2} className="w-8 text-right">
              #
            </PlainTh>
            {showLocation && <SortTh resizable label="Location" sortKey="location" sort={sort} onSort={onSort} rowSpan={2} />}
            <SortTh resizable label="Stone Code" sortKey="stoneCode" sort={sort} onSort={onSort} rowSpan={2} />
            {showLot && <SortTh resizable label="Lot No." sortKey="lot" sort={sort} onSort={onSort} rowSpan={2} />}
            <PickerGroupTh title="Balance" span={showUnit ? 5 : 4} tone="purple" />
            <SortTh resizable label="Profit/Loss" sortKey="profitLoss" sort={sort} onSort={onSort} rowSpan={2} align="right" className="w-40" title={PL_TOOLTIP} />
          </tr>
          <tr>
            <GroupSortTh resizable label="Pcs" tone="purple" sort={sort} onSort={onSort} />
            <GroupSortTh resizable label="Weight" tone="purple" sort={sort} onSort={onSort} />
            <GroupSortTh resizable label="Price" tone="purple" sort={sort} onSort={onSort} />
            {showUnit && <GroupSortTh resizable label="Unit" tone="purple" sort={sort} onSort={onSort} />}
            <GroupSortTh resizable label="Amount" tone="purple" sort={sort} onSort={onSort} title={AMOUNT_TOOLTIP} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const checked = selected.has(row.cardKey);
            const name = cardName(row);
            const details = isShown(prefs, "details") ? detailLine(row) : "";
            const group = checked ? pickerPurpleTicked : cx(balanceTone.cell, pickerGroupHover.purple);
            return (
              <tr
                key={row.cardKey}
                data-state={checked ? "selected" : undefined}
                onClick={(event) => {
                  if (!fromControl(event)) onOpen(row.cardKey);
                }}
                className={cx(pickerRowClass(checked), "group/row h-[66px]")}
              >
                <td className={pickerCheckCell}>
                  <input type="checkbox" aria-label={tx(`Select ${name}`)} checked={checked} onChange={() => onToggle(row)} className={cx(pickerCheckbox, "cursor-pointer", focusRing)} />
                </td>
                <td className={cx(pickerIndexCell, "pr-3 text-right")}>{rowNumber(page, pageSize, index)}</td>
                {showLocation && (
                  <td className={pickerCell}>
                    <span className="font-medium">{row.location || "—"}</span>
                  </td>
                )}
                <td className={pickerCell}>
                  <Link href={stockValueHref(row.cardKey)} className={cx("font-medium hover:underline", focusRing)}>
                    {name}
                  </Link>
                  {details && <div className={pickerSub}>{details}</div>}
                </td>
                {showLot && (
                  <td className={pickerCell}>
                    <span>{row.lot || "—"}</span>
                  </td>
                )}
                <td className={cx(numCell, group)}>{formatPcs(row.balancePcs)}</td>
                <td className={cx(numCell, group, "font-semibold")}>{formatWeight(row.balanceWeightCt, nf.weightPlaces)}</td>
                <td className={cx(numCell, group)}>
                  <PriceBlock price={row.price} source={row.priceSource} label={row.priceSourceLabel} priceRef={row.priceRef} showCaption={showSource} />
                </td>
                {showUnit && (
                  <td className={cx(pickerCell, group, "whitespace-nowrap")}>
                    <UnitText unit={row.priceUnit} />
                  </td>
                )}
                <td className={cx(numCell, group, "font-semibold")}>
                  <AmountText value={row.amount} />
                  <ReservedNote part={row} unit={row.priceUnit} className="font-normal" />
                </td>
                <td className={cx(numCell)}>
                  <ProfitLossText value={row.profitLoss} />
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-gms-border bg-gms-table-total font-semibold">
            <th scope="row" colSpan={labelSpan} className="px-3 py-2 text-left align-middle">
              <span className="pl-[60px]">{tx("Total")}</span>
            </th>
            <td className={numCell}>{formatPcs(totals.balancePcs)}</td>
            <td className={numCell}>{formatWeight(totals.balanceWeightCt, nf.weightPlaces)}</td>
            <td />
            {showUnit && <td />}
            <td className={numCell}>
              <AmountText value={totals.amount} />
              {totals.unpricedCards > 0 && <div className={cx(pickerSub, "font-normal")}>{tx(unpricedNote(totals.unpricedCards))}</div>}
              <ReservedNote part={totals} unit={null} className="font-normal" />
            </td>
            <td className={numCell}>
              <ProfitLossText value={totals.profitLoss} />
              {totals.noCostCards > 0 && <div className={cx(pickerSub, "font-normal")}>{tx(noCostNote(totals.noCostCards))}</div>}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
    </div>
  );
}
