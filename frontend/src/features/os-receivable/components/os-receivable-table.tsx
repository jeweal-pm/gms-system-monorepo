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
import { excludedCaption, EXPAND_TOOLTIP, isSettled, formatShortDate, lineSummaryParts, pendingCaption, rowNumber, saleHref, type Money, type SortDir, type SortKey } from "../model";
import type { OsReceivableRow, OsReceivableSummary, SaleHistory } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";
import { AmountCell, BalanceCell, DueCell, ReceivedCell, StatusBadge } from "./cells";
import { ReceivableRows } from "./receivable-rows";

type TableProps = {
  rows: readonly OsReceivableRow[];
  page: number;
  pageSize: number;
  prefs: ViewPrefs;
  sort: { key: SortKey; dir: SortDir };
  onSort: (key: SortKey) => void;
  selected: ReadonlySet<string>;
  onToggle: (row: OsReceivableRow) => void;
  /** Header checkbox: tick (true) or clear (false) every row of the current page. */
  onTogglePage: (checked: boolean) => void;
  summary: OsReceivableSummary | undefined;
  /** Sale VIEW: Sale no. links to the Sale, else plain text. */
  canOpenSale: boolean;
  /** Receivable VIEW: receivable numbers in the expansion link, else plain text. */
  canOpenReceivable: boolean;
  isOpen: (saleId: string) => boolean;
  onToggleOpen: (saleId: string) => void;
  receivables: ReadonlyMap<string, SaleHistory> | undefined;
  receivablesLoading: boolean;
  receivablesError: boolean;
  onRetryReceivables: () => void;
  money: Money;
};

/** Sentence-case headings (owner QA TC-26, `headCase`). */
export const OS_RECEIVABLE_HEADINGS = {
  document: headCase("Document"),
  date: headCase("Date"),
  customer: headCase("Customer"),
  dueDate: headCase("Due date"),
  amount: headCase("Amount"),
  received: headCase("Received"),
  balance: headCase("Balance"),
  status: headCase("Status"),
} as const;
const H = OS_RECEIVABLE_HEADINGS;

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

export const expansionId = (saleId: string) => `os-receivable-${saleId}-receivables`;

/** Number of table columns for the given view (the expansion and Total rows span them). */
export function columnCount(prefs: ViewPrefs): number {
  return 8 + (isShown(prefs, "date") ? 1 : 0) + (isShown(prefs, "received") ? 1 : 0) + (isShown(prefs, "status") ? 1 : 0);
}

/**
 * The O/S Receivable table (FE-OR-006): ☐, # + chevron, Document, Date, Customer, Due date, Amount, Received, Balance,
 * Status; 56 px rows; server sort; the Total row from `rows.summary` (whole filtered set); open rows list their receivables.
 */
export function OsReceivableTable(props: TableProps) {
  const { rows, page, pageSize, prefs, sort, onSort, selected, onToggle, onTogglePage, summary, canOpenSale, canOpenReceivable, isOpen, onToggleOpen, receivables, receivablesLoading, receivablesError, onRetryReceivables, money } = props;
  const showDate = isShown(prefs, "date");
  const showLines = isShown(prefs, "lines");
  const showReceived = isShown(prefs, "received");
  const showStatus = isShown(prefs, "status");
  const span = columnCount(prefs);
  const companyCurrency = summary?.companyCurrency ?? null;
  const allTicked = rows.length > 0 && rows.every((row) => selected.has(row.saleId));
  const someTicked = !allTicked && rows.some((row) => selected.has(row.saleId));
  const band = useRef<HTMLDivElement>(null);
  const tx = useDocText();
  useHeadBand(band);
  useStickyGroups(band);
  return (
    <div className={cx(REPORT_TABLE_FRAME, "border-gms-border")}>
    <div ref={band} className={REPORT_TABLE_SCROLL}>
      <table key={JSON.stringify(prefs)} aria-label={tx("O/S Receivable")} className="w-full min-w-[1200px] border-collapse whitespace-nowrap text-sm text-gms-text-heading">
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
            <SortTh resizable label={H.customer} sortKey="customer" sort={sort} onSort={onSort} className="w-full" />
            <SortTh resizable label={H.dueDate} sortKey="dueDate" sort={sort} onSort={onSort} />
            <SortTh resizable label={H.amount} sortKey="amount" sort={sort} onSort={onSort} align="right" />
            {showReceived && <SortTh resizable label={H.received} sortKey="received" sort={sort} onSort={onSort} align="right" />}
            <SortTh resizable label={H.balance} sortKey="balance" sort={sort} onSort={onSort} align="right" />
            {showStatus && <SortTh resizable label={H.status} sort={sort} onSort={onSort} />}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const checked = selected.has(row.saleId);
            const open = isOpen(row.saleId);
            const panelId = expansionId(row.saleId);
            const onRowClick = (event: MouseEvent<HTMLTableRowElement>) => {
              if (isRowToggleClick(event.target as unknown as { closest?: (selector: string) => unknown })) onToggleOpen(row.saleId);
            };
            return (
              <Fragment key={row.saleId}>
                <tr data-state={checked ? "selected" : undefined} data-group-head="" data-group-open={open ? "" : undefined} className={rowClass(checked, open)} onClick={onRowClick}>
                  <td className="w-10 px-1.5 py-2.5 align-middle">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={open ? panelId : undefined}
                      aria-label={`${tx(EXPAND_TOOLTIP)} ${row.docNo}`}
                      title={tx(EXPAND_TOOLTIP)}
                      onClick={() => onToggleOpen(row.saleId)}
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
                    {canOpenSale ? (
                      <Link href={saleHref(row.saleId)} className={cx("block truncate font-semibold text-gms-primary hover:underline", focusRing)}>
                        {row.docNo}
                      </Link>
                    ) : (
                      <span className="block truncate font-semibold">{row.docNo}</span>
                    )}
                    <span className="block text-gms-label text-gms-text-secondary">{tx("Sale")}</span>
                  </th>
                  {showDate && <td className={cell}>{formatShortDate(row.docDate)}</td>}
                  <td className={cx(cell, "max-w-0")}>
                    <span className="block truncate font-medium" title={row.customerCode ? `${row.customerCode} · ${row.customerName}` : row.customerName}>
                      {row.customerName || row.customerCode || "—"}
                    </span>
                    {showLines && <span className="block truncate text-gms-label text-gms-text-secondary">{tx(lineSummaryParts(row).count)}{lineSummaryParts(row).stone}</span>}
                  </td>
                  <td className={cell}>
                    <DueCell dueDate={row.dueDate} overdueDays={row.overdueDays} settled={isSettled(row)} />
                  </td>
                  <td className={numCell}>
                    <AmountCell row={row} companyCurrency={companyCurrency} money={money} />
                  </td>
                  {showReceived && (
                    <td className={numCell}>
                      <ReceivedCell row={row} money={money} />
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
                  <ReceivableRows
                    id={panelId}
                    row={row}
                    history={receivables?.get(row.saleId)}
                    loading={receivablesLoading}
                    failed={receivablesError}
                    onRetry={onRetryReceivables}
                    colSpan={span}
                    prefs={prefs}
                    companyCurrency={companyCurrency}
                    canOpenReceivable={canOpenReceivable}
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

/** Total over the whole filtered set (Q-OR-10), company currency; rows without a rate are excluded with a caption. */
function TotalRow({ summary, prefs, money }: { summary: OsReceivableSummary; prefs: ViewPrefs; money: Money }) {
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
        {isShown(prefs, "received") && (
          <td className={numCell}>
            <span className="block">{money(totals.received)}</span>
            {pending && <span className="mt-1 block text-xs font-normal text-gms-warning-text">{tx(pending)}</span>}
          </td>
        )}
        <td className={numCell}>{money(totals.balance)}</td>
        {isShown(prefs, "status") && <td />}
      </tr>
    </tfoot>
  );
}
