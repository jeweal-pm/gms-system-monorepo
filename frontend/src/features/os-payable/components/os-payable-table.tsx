"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { Fragment, type MouseEvent, useRef } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { PlainTh, SortTh } from "@/features/stock-card/components/parts";
import { headCase, REPORT_TABLE_FRAME, REPORT_TABLE_SCROLL } from "@/features/trade-document/table-row";
import { useHeadBand } from "@/features/trade-document/use-head-band";
import { useStickyGroups } from "@/features/trade-document/use-sticky-groups";
import { pickerCheckbox, pickerHead } from "@/features/trade-document/picker-ui";
import { excludedCaption, EXPAND_TOOLTIP, isSettled, formatShortDate, lineSummaryParts, pendingCaption, rowNumber, purchaseHref, type Money, type SortDir, type SortKey } from "../model";
import type { OsPayableRow, OsPayableSummary, PurchaseHistory } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";
import { AmountCell, BalanceCell, DueCell, PaidCell, StatusBadge } from "./cells";
import { PayableRows } from "./payable-rows";

type TableProps = {
  rows: readonly OsPayableRow[];
  page: number;
  pageSize: number;
  prefs: ViewPrefs;
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
  selected: ReadonlySet<string>;
  onToggle: (row: OsPayableRow) => void;
  /** Header checkbox: tick (true) or clear (false) every row of the current page. */
  onTogglePage: (checked: boolean) => void;
  summary: OsPayableSummary | undefined;
  /** Purchase VIEW: Purchase no. links to the Purchase, else plain text. */
  canOpenPurchase: boolean;
  /** Payable VIEW: payable numbers in the expansion link, else plain text. */
  canOpenPayable: boolean;
  isOpen: (purchaseId: string) => boolean;
  onToggleOpen: (purchaseId: string) => void;
  payables: ReadonlyMap<string, PurchaseHistory> | undefined;
  payablesLoading: boolean;
  payablesError: boolean;
  onRetryPayables: () => void;
  money: Money;
};

/** Sentence-case headings (owner QA TC-26, `headCase`). */
export const OS_PAYABLE_HEADINGS = {
  document: headCase("Document"),
  date: headCase("Date"),
  vendor: headCase("Vendor"),
  dueDate: headCase("Due date"),
  amount: headCase("Amount"),
  paid: headCase("Paid"),
  balance: headCase("Balance"),
  status: headCase("Status"),
} as const;
const H = OS_PAYABLE_HEADINGS;

// Owner 2026-12-14: every cell is centred vertically in its row, so one- and two-line cells share the same top / bottom space.
const cell = "px-3 py-2.5 align-middle";
const numCell = "px-3 py-2.5 text-right align-middle tabular-nums whitespace-nowrap";
/** Parent rows as Memo Outstanding document rows: `border-t`, an open row tinted `bg-gms-primary-subtle` (owner 2026-12-03). */
const rowClass = (checked: boolean, open: boolean) =>
  cx("gms-tint group/row h-14 cursor-pointer border-t border-gms-border bg-gms-surface", (checked || open) && "gms-tint-on");

/** A click on the row background toggles the expansion; links, buttons, inputs and labels keep their own action. */
export function isRowToggleClick(target: { closest?: (selector: string) => unknown } | null): boolean {
  if (!target || typeof target.closest !== "function") return true;
  return !target.closest("a, button, input, label, select, textarea");
}

export const expansionId = (purchaseId: string) => `os-payable-${purchaseId}-payables`;

/** Number of table columns for the given view (the expansion and Total rows span them). */
export function columnCount(prefs: ViewPrefs): number {
  return 8 + (isShown(prefs, "date") ? 1 : 0) + (isShown(prefs, "paid") ? 1 : 0) + (isShown(prefs, "status") ? 1 : 0);
}

/**
 * The O/S Payable table (FE-OP-006): ☐, # + chevron, Document, Date, Vendor, Due date, Amount, Paid, Balance,
 * Status; 56 px rows; server sort; the Total row from `rows.summary` (whole filtered set); open rows list their payables.
 */
export function OsPayableTable(props: TableProps) {
  const { rows, page, pageSize, prefs, sort, onSort, selected, onToggle, onTogglePage, summary, canOpenPurchase, canOpenPayable, isOpen, onToggleOpen, payables, payablesLoading, payablesError, onRetryPayables, money } = props;
  const showDate = isShown(prefs, "date");
  const showLines = isShown(prefs, "lines");
  const showPaid = isShown(prefs, "paid");
  const showStatus = isShown(prefs, "status");
  const span = columnCount(prefs);
  const companyCurrency = summary?.companyCurrency ?? null;
  const allTicked = rows.length > 0 && rows.every((row) => selected.has(row.purchaseId));
  const someTicked = !allTicked && rows.some((row) => selected.has(row.purchaseId));
  const band = useRef<HTMLDivElement>(null);
  const tx = useDocText();
  useHeadBand(band);
  useStickyGroups(band);
  return (
    <div className={cx(REPORT_TABLE_FRAME, "border-gms-border")}>
    <div ref={band} className={REPORT_TABLE_SCROLL}>
      <table key={JSON.stringify(prefs)} aria-label={tx("O/S Payable")} className="w-full min-w-[1200px] border-collapse whitespace-nowrap text-sm text-gms-text-heading">
        <thead className={pickerHead}>
          <tr className="h-14">
            <th scope="col" className="w-10">
              <span className="sr-only">{tx("Expand")}</span>
            </th>
            <PlainTh className="w-12">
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
            <PlainTh className="w-10 text-right">#</PlainTh>
            <SortTh resizable label={H.document} sortKey="docNo" sort={sort} onSort={onSort} />
            {showDate && <SortTh resizable label={H.date} sortKey="docDate" sort={sort} onSort={onSort} />}
            <SortTh resizable label={H.vendor} sortKey="vendor" sort={sort} onSort={onSort} className="w-full" />
            <SortTh resizable label={H.dueDate} sortKey="dueDate" sort={sort} onSort={onSort} />
            <SortTh resizable label={H.amount} sortKey="amount" sort={sort} onSort={onSort} align="right" />
            {showPaid && <SortTh resizable label={H.paid} sortKey="paid" sort={sort} onSort={onSort} align="right" />}
            <SortTh resizable label={H.balance} sortKey="balance" sort={sort} onSort={onSort} align="right" />
            {showStatus && <SortTh resizable label={H.status} sort={sort} onSort={onSort} />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const checked = selected.has(row.purchaseId);
            const open = isOpen(row.purchaseId);
            const panelId = expansionId(row.purchaseId);
            const onRowClick = (event: MouseEvent<HTMLTableRowElement>) => {
              if (isRowToggleClick(event.target as unknown as { closest?: (selector: string) => unknown })) onToggleOpen(row.purchaseId);
            };
            return (
              <Fragment key={row.purchaseId}>
                <tr data-state={checked ? "selected" : undefined} data-group-head="" data-group-open={open ? "" : undefined} className={rowClass(checked, open)} onClick={onRowClick}>
                  <td className="w-10 px-1.5 py-2.5 align-middle">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={open ? panelId : undefined}
                      aria-label={`${tx(EXPAND_TOOLTIP)} ${row.docNo}`}
                      title={tx(EXPAND_TOOLTIP)}
                      onClick={() => onToggleOpen(row.purchaseId)}
                      className={cx("inline-flex h-7 w-7 items-center justify-center rounded-gms-sm hover:bg-gms-surface-sunken", focusRing)}
                    >
                      {open ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
                    </button>
                  </td>
                  <td className="w-12 px-3 py-2.5 align-middle leading-none">
                    <input type="checkbox" aria-label={tx(`Select ${row.docNo}`)} checked={checked} onChange={() => onToggle(row)} className={cx(pickerCheckbox, "cursor-pointer", focusRing)} />
                  </td>
                  <td className="py-2.5 pr-3 align-middle text-right text-gms-text-muted">{rowNumber(page, pageSize, index)}</td>
                  <th scope="row" className="px-3 py-2.5 text-left align-middle font-normal">
                    {canOpenPurchase ? (
                      <Link href={purchaseHref(row.purchaseId)} className={cx("block truncate font-semibold text-gms-primary hover:underline", focusRing)}>
                        {row.docNo}
                      </Link>
                    ) : (
                      <span className="block truncate font-semibold">{row.docNo}</span>
                    )}
                    <span className="block text-gms-label text-gms-text-secondary">{tx("Purchase")}</span>
                  </th>
                  {showDate && <td className={cell}>{formatShortDate(row.docDate)}</td>}
                  <td className={cx(cell, "max-w-0")}>
                    <span className="block truncate font-medium" title={row.vendorCode ? `${row.vendorCode} · ${row.vendorName}` : row.vendorName}>
                      {row.vendorName || row.vendorCode || "—"}
                    </span>
                    {showLines && <span className="block truncate text-gms-label text-gms-text-secondary">{tx(lineSummaryParts(row).count)}{lineSummaryParts(row).stone}</span>}
                  </td>
                  <td className={cell}>
                    <DueCell dueDate={row.dueDate} overdueDays={row.overdueDays} settled={isSettled(row)} />
                  </td>
                  <td className={numCell}>
                    <AmountCell row={row} companyCurrency={companyCurrency} money={money} />
                  </td>
                  {showPaid && (
                    <td className={numCell}>
                      <PaidCell row={row} money={money} />
                    </td>
                  )}
                  <td className={numCell}>
                    <BalanceCell row={row} money={money} />
                  </td>
                  {showStatus && (
                    <td className={cell}>
                      <StatusBadge status={row.status} />
                    </td>
                  )}
                </tr>
                {open && (
                  <PayableRows
                    id={panelId}
                    row={row}
                    history={payables?.get(row.purchaseId)}
                    loading={payablesLoading}
                    failed={payablesError}
                    onRetry={onRetryPayables}
                    colSpan={span}
                    prefs={prefs}
                    companyCurrency={companyCurrency}
                    canOpenPayable={canOpenPayable}
                    money={money}
                  />
                )}
              </Fragment>
            );
          })}
        </tbody>
        {summary && <TotalRow summary={summary} prefs={prefs} money={money} />}
      </table>
    </div>
    </div>
  );
}

/** Total over the whole filtered set (Q-OP-10), company currency; rows without a rate are excluded with a caption. */
function TotalRow({ summary, prefs, money }: { summary: OsPayableSummary; prefs: ViewPrefs; money: Money }) {
  const { totals, excludedNoRate } = summary;
  const caption = excludedCaption(excludedNoRate);
  const pending = pendingCaption(totals.pending, money);
  const tx = useDocText();
  return (
    // Owner 2026-12-14: the Total stays at the bottom of the scroll box while rows scroll.
    <tfoot className="gms-foot sticky bottom-0 z-[2]">
      <tr className="h-10 bg-gms-surface-sunken font-semibold">
        <td colSpan={3} />
        <th scope="row" className={cx(cell, "text-left")}>
          {tx("Total")}
          {caption && <span className="mt-1 block text-xs font-normal text-gms-text-secondary">{tx(caption)}</span>}
        </th>
        {isShown(prefs, "date") && <td />}
        <td />
        <td />
        <td className={numCell}>{money(totals.amount)}</td>
        {isShown(prefs, "paid") && (
          <td className={numCell}>
            <span className="block">{money(totals.paid)}</span>
            {pending && <span className="mt-1 block text-xs font-normal text-gms-warning-text">{tx(pending)}</span>}
          </td>
        )}
        <td className={numCell}>{money(totals.balance)}</td>
        {isShown(prefs, "status") && <td />}
      </tr>
    </tfoot>
  );
}
