"use client";

import { Fragment } from "react";
import { PrintFrame, StockCardPrintView } from "@/features/stock-card/components/print-view";
import { dueCaption, excludedCaption, isSettled, formatLongDate, foreignCaption, labelOf, lineSummary, PAGE_TITLE, printTotals, RECEIVABLE_STATUS_LABEL, rowValues, STATUS_LABEL, truncatedNote, type Money } from "../model";
import type { OsReceivableRow, SaleHistory } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";

const cell = "border border-black px-1.5 py-1 text-left align-top";
const num = `${cell} text-right`;

/** Portal into <body> with Stock Card's print isolation (FE-OR-008). */
export const OsReceivablePrintView = StockCardPrintView;

type Props = {
  rows: readonly OsReceivableRow[];
  /** Receivables of the rows that are open on screen; only those print under their Sale (Q-OR-16). */
  receivables: ReadonlyMap<string, SaleHistory>;
  prefs: ViewPrefs;
  scope: string;
  filters: readonly string[];
  printedAt: string;
  companyCurrency: string | null;
  money: Money;
};

/** The printed table: selected rows, else the current page; visible columns; Total of the printed rows. */
export function OsReceivablePrintContent({ rows, receivables, prefs, scope, filters, printedAt, companyCurrency, money }: Props) {
  const showDate = isShown(prefs, "date");
  const showReceived = isShown(prefs, "received");
  const showStatus = isShown(prefs, "status");
  const span = 5 + (showDate ? 1 : 0) + (showReceived ? 1 : 0) + (showStatus ? 1 : 0);
  const totals = printTotals(rows);
  const excluded = excludedCaption(totals.excluded);
  return (
    <PrintFrame title={PAGE_TITLE} scope={scope} filters={filters} printedAt={printedAt}>
      <table className="mt-3 w-full border-collapse text-gms-label">
        <thead>
          <tr>
            <th className={cell}>Document</th>
            {showDate && <th className={cell}>Date</th>}
            <th className={cell}>Customer</th>
            <th className={cell}>Due date</th>
            <th className={num}>Amount</th>
            {showReceived && <th className={num}>Received</th>}
            <th className={num}>Balance</th>
            {showStatus && <th className={cell}>Status</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const values = rowValues(row, money);
            const caption = values.noRate ? "No exchange rate" : foreignCaption(row, companyCurrency, money);
            const history = receivables.get(row.saleId);
            return (
              <Fragment key={row.saleId}>
                <tr className="break-inside-avoid">
                  <td className={cell}>
                    <span className="font-semibold">{row.docNo}</span>
                  </td>
                  {showDate && <td className={cell}>{formatLongDate(row.docDate)}</td>}
                  <td className={cell}>
                    {row.customerName || row.customerCode}
                    {isShown(prefs, "lines") && <span className="block">{lineSummary(row)}</span>}
                  </td>
                  <td className={cell}>
                    {formatLongDate(row.dueDate)}
                    {!isSettled(row) && <span className="block">{dueCaption(row.overdueDays).text}</span>}
                  </td>
                  <td className={num}>
                    {values.amount}
                    {caption && <span className="block">{caption}</span>}
                  </td>
                  {showReceived && (
                    <td className={num}>
                      {values.received}
                      {values.pending && <span className="block">{values.pending}</span>}
                    </td>
                  )}
                  <td className={`${num} font-semibold`}>{values.balance}</td>
                  {showStatus && <td className={cell}>{labelOf(STATUS_LABEL, row.status)}</td>}
                </tr>
                {/* Receivables of an open Sale: child rows aligned to the parent columns, as on screen (owner 2026-12-03). */}
                {history?.receivables.map((item) => (
                  <tr key={item.receivableId} className="break-inside-avoid">
                    <td className={`${cell} pl-4`}>
                      {item.docNo}
                      <span className="block">Receivable</span>
                    </td>
                    {showDate && <td className={cell}>{formatLongDate(item.docDate)}</td>}
                    <td className={cell}>{item.remark.trim() || "–"}</td>
                    <td className={cell} />
                    <td className={num} />
                    {showReceived && <td className={num}>{money(item.receivedAmount)}</td>}
                    <td className={num} />
                    {showStatus && <td className={cell}>{labelOf(RECEIVABLE_STATUS_LABEL, item.status)}</td>}
                  </tr>
                ))}
                {history?.truncated && (
                  <tr className="break-inside-avoid">
                    <td className={`${cell} pl-4`} colSpan={span}>
                      {truncatedNote(history.receivables.length)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className={cell} colSpan={span - 2 - (showReceived ? 1 : 0) - (showStatus ? 1 : 0)}>
              Total
              {excluded && <span className="block font-normal">{excluded}</span>}
            </td>
            <td className={num}>{money(totals.amount)}</td>
            {showReceived && <td className={num}>{money(totals.received)}</td>}
            <td className={num}>{money(totals.balance)}</td>
            {showStatus && <td className={cell} />}
          </tr>
        </tfoot>
      </table>
    </PrintFrame>
  );
}
