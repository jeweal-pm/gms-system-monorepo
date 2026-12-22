"use client";

import Link from "next/link";
import { useRef } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { GroupSortTh, PlainTh, SortTh } from "@/features/stock-card/components/parts";
import { AmountText, PriceBlock } from "@/features/stock-value/components/value-cells";
import { headCase, REPORT_TABLE_FRAME, REPORT_TABLE_SCROLL } from "@/features/trade-document/table-row";
import { useHeadBand } from "@/features/trade-document/use-head-band";
import {
  pickerCell,
  pickerCheckbox,
  pickerCheckCell,
  pickerGroupHover,
  pickerGroupTone,
  pickerHead,
  pickerIndexCell,
  pickerPurpleTicked,
  pickerSub,
  PickerGroupTh,
} from "@/features/trade-document/picker-ui";
import { formatPcs, formatWeight, loadToStockHref, priceSourceLabel, rowNumber, specLine, type ListSortKey, type SortDir } from "../model";
import type { AgingRow } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";
import { AgingDays, AgingStartDate } from "./aging-cell";

type TableProps = {
  rows: readonly AgingRow[];
  page: number;
  pageSize: number;
  prefs: ViewPrefs;
  sort: { key: ListSortKey; dir: SortDir };
  onSort: (key: ListSortKey) => void;
  selected: ReadonlySet<string>;
  onToggle: (row: AgingRow) => void;
  /** Header checkbox: tick (true) or clear (false) every row of the current page. */
  onTogglePage: (checked: boolean) => void;
  /** Load to Stock VIEW: Load no. is a link to the Load document, else plain text (Q-AG-10). */
  canOpenLoad: boolean;
};

const balanceTone = pickerGroupTone.purple;
const numCell = "px-3 py-2 text-right align-middle tabular-nums whitespace-nowrap";
/** Row states (A1): white, hover #F6FAFA, ticked #E5F3F2. No row click target in rev 1 (Q-AG-09), so no pointer cursor. */
const rowClass = (checked: boolean) => cx("gms-tint group/row h-14 border-b border-gms-border bg-white", checked && "gms-tint-on");

/** Sentence-case headings (owner 2026-11-30, `headCase`). */
export const AGING_HEADINGS = {
  stockId: headCase("Stock ID"),
  loadDate: headCase("Load date"),
  loadNo: headCase("Load no."),
  account: headCase("Account"),
  stoneCode: headCase("Stone code"),
  // Owner 2026-12-01: the unit in the heading.
  aging: headCase("Aging (day)"),
  balance: "Balance",
  pcs: headCase("Pcs"),
  weight: headCase("Weight"),
  price: headCase("Price"),
  amount: headCase("Amount"),
} as const;
const H = AGING_HEADINGS;

/**
 * The Aging Stock table (FE-AG-006): the Stock Card picker table kit with a two-tier 36 + 32 px header, 56 px rows, a
 * checkbox (print scope), Stock ID, Load date (aging start), Load no., Account, Stone code, Aging and the purple Balance group
 * (Pcs, Weight, Price, Amount). Every value is the server's; cells only format.
 */
export function AgingStockTable({ rows, page, pageSize, prefs, sort, onSort, selected, onToggle, onTogglePage, canOpenLoad }: TableProps) {
  const nf = useNumberFormat();
  const tx = useDocText();
  const showLoadNo = isShown(prefs, "loadNo");
  const showAccount = isShown(prefs, "account");
  const showDetails = isShown(prefs, "details");
  const allTicked = rows.length > 0 && rows.every((row) => selected.has(row.stockUuid));
  const someTicked = !allTicked && rows.some((row) => selected.has(row.stockUuid));
  const band = useRef<HTMLDivElement>(null);
  useHeadBand(band);
  return (
    <div className={cx(REPORT_TABLE_FRAME, "border-gms-border")}>
    <div ref={band} className={REPORT_TABLE_SCROLL}>
      <table className="w-full min-w-[1100px] border-collapse whitespace-nowrap text-sm text-gms-text-heading">
        <caption className="sr-only">{tx("Aging stock: days each Stock ID has been held since its load or last location change")}</caption>
        <thead className={pickerHead}>
          <tr className="h-9">
            <PlainTh rowSpan={2} className="w-14">
              <input
                type="checkbox"
                aria-label={tx("Select all rows on this page")}
                checked={allTicked}
                ref={(input) => {
                  if (input) input.indeterminate = someTicked;
                }}
                onChange={() => onTogglePage(!allTicked)}
                className={cx(pickerCheckbox, "cursor-pointer align-middle", focusRing)}
              />
            </PlainTh>
            <PlainTh rowSpan={2} className="w-8 text-right">
              #
            </PlainTh>
            <SortTh resizable label={H.stockId} sortKey="stockId" sort={sort} onSort={onSort} rowSpan={2} />
            <SortTh resizable label={H.loadDate} sortKey="agingStart" sort={sort} onSort={onSort} rowSpan={2} />
            {showLoadNo && <SortTh resizable label={H.loadNo} sortKey="loadNo" sort={sort} onSort={onSort} rowSpan={2} />}
            {showAccount && <SortTh resizable label={H.account} sortKey="account" sort={sort} onSort={onSort} rowSpan={2} />}
            <SortTh resizable label={H.stoneCode} sortKey="stoneCode" sort={sort} onSort={onSort} rowSpan={2} />
            <SortTh resizable label={H.aging} sortKey="aging" sort={sort} onSort={onSort} rowSpan={2} align="right" iconEnd />
            <PickerGroupTh title={H.balance} span={4} tone="purple" />
          </tr>
          <tr>
            <GroupSortTh resizable label={H.pcs} tone="purple" sortKey="balancePcs" sort={sort} onSort={onSort} />
            <GroupSortTh resizable label={H.weight} tone="purple" sortKey="balanceWeightCt" sort={sort} onSort={onSort} />
            <GroupSortTh resizable label={H.price} tone="purple" sort={sort} onSort={onSort} />
            <GroupSortTh resizable label={H.amount} tone="purple" sortKey="amount" sort={sort} onSort={onSort} title="Balance x price, computed by the system" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const checked = selected.has(row.stockUuid);
            const group = checked ? pickerPurpleTicked : cx(balanceTone.cell, pickerGroupHover.purple);
            const details = showDetails ? specLine(row) : "";
            return (
              <tr key={row.stockUuid} data-state={checked ? "selected" : undefined} className={rowClass(checked)}>
                <td className={pickerCheckCell}>
                  <input type="checkbox" aria-label={tx(`Select ${row.stockId}`)} checked={checked} onChange={() => onToggle(row)} className={cx(pickerCheckbox, "cursor-pointer", focusRing)} />
                </td>
                <td className={cx(pickerIndexCell, "pr-3 text-right")}>{rowNumber(page, pageSize, index)}</td>
                <td className={pickerCell}>
                  <span className="font-medium">{row.stockId}</span>
                </td>
                <td className={pickerCell}>
                  <AgingStartDate date={row.agingStartDate} kind={row.agingStartKind} restarted={row.agingRestarted} />
                </td>
                {showLoadNo && (
                  <td className={pickerCell}>
                    {!row.loadNo ? (
                      "—"
                    ) : canOpenLoad && row.loadId ? (
                      <Link href={loadToStockHref(row.loadId)} className={cx("text-gms-primary hover:underline", focusRing)}>
                        {row.loadNo}
                      </Link>
                    ) : (
                      <span>{row.loadNo}</span>
                    )}
                  </td>
                )}
                {showAccount && <td className={pickerCell}>{row.account || "—"}</td>}
                <td className={pickerCell}>
                  <span className="font-medium">{row.stoneCode || "—"}</span>
                  {details && <div className={pickerSub}>{details}</div>}
                </td>
                <td className={numCell}>
                  <AgingDays days={row.agingDays} loadDate={row.loadDate} />
                </td>
                <td className={cx(numCell, group)}>{formatPcs(row.balancePcs)}</td>
                <td className={cx(numCell, group, "font-medium")}>{formatWeight(row.balanceWeightCt, nf.weightPlaces)}</td>
                <td className={cx(numCell, group)}>
                  <PriceBlock price={row.price} source={row.priceSource} label={priceSourceLabel(row.priceSource, row.priceUnit)} priceRef={row.priceRef} />
                </td>
                <td className={cx(numCell, group, "font-medium")}>
                  <AmountText value={row.amount} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}
