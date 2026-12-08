"use client";

import { Fragment } from "react";
import { PrintFrame, StockCardPrintView } from "@/features/stock-card/components/print-view";
import { dueCaption, excludedCaption, isSettled, formatLongDate, foreignCaption, labelOf, lineSummary, PAGE_TITLE, printTotals, PAYABLE_STATUS_LABEL, rowValues, STATUS_LABEL, truncatedNote, type Money } from "../model";
import type { OsPayableRow, PurchaseHistory } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";

const cell = "border border-black px-1.5 py-1 text-left align-top";
const num = `${cell} text-right`;

/** Portal into <body> with Stock Card's print isolation (FE-OP-008). */
export const OsPayablePrintView = StockCardPrintView;

type Props = {
  rows: readonly OsPayableRow[];
  /** Payables of the rows that are open on screen; only those print under their Purchase (Q-OP-16). */
  payables: ReadonlyMap<string, PurchaseHistory>;
  prefs: ViewPrefs;
  scope: string;
  filters: readonly string[];
  printedAt: string;
  companyCurrency: string | null;
  money: Money;
};

/** The printed table: selected rows, else the current page; visible columns; Total of the printed rows. */
export function OsPayablePrintContent({ rows, payables, prefs, scope, filters, printedAt, companyCurrency, money }: Props) {
  const showDate = isShown(prefs, "date");
  const showPaid = isShown(prefs, "paid");
  const showStatus = isShown(prefs, "status");
  const span = 5 + (showDate ? 1 : 0) + (showPaid ? 1 : 0) + (showStatus ? 1 : 0);
  const totals = printTotals(rows);
  const excluded = excludedCaption(totals.excluded);
  return (
    <PrintFrame title={PAGE_TITLE} scope={scope} filters={filters} printedAt={printedAt}>
      <table className="mt-3 w-full border-collapse text-gms-label">
        <thead>
          <tr>
            <th className={cell}>Document</th>
            {showDate && <th className={cell}>Date</th>}
            <th className={cell}>Vendor</th>
            <th className={cell}>Due date</th>
            <th className={num}>Amount</th>
            {showPaid && <th className={num}>Paid</th>}
            <th className={num}>Balance</th>
            {showStatus && <th className={cell}>Status</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const values = rowValues(row, money);
            const caption = values.noRate ? "No exchange rate" : foreignCaption(row, companyCurrency, money);
            const history = payables.get(row.purchaseId);
            return (
              <Fragment key={row.purchaseId}>
                <tr className="break-inside-avoid">
                  <td className={cell}>
                    <span className="font-semibold">{row.docNo}</span>
                  </td>
                  {showDate && <td className={cell}>{formatLongDate(row.docDate)}</td>}
                  <td className={cell}>
                    {row.vendorName || row.vendorCode}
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
                  {showPaid && (
                    <td className={num}>
                      {values.paid}
                      {values.pending && <span className="block">{values.pending}</span>}
                    </td>
                  )}
                  <td className={`${num} font-semibold`}>{values.balance}</td>
                  {showStatus && <td className={cell}>{labelOf(STATUS_LABEL, row.status)}</td>}
                </tr>
                {/* Payables of an open Purchase: child rows aligned to the parent columns, as on screen (owner 2026-12-03). */}
                {history?.payables.map((item) => (
                  <tr key={item.payableId} className="break-inside-avoid">
                    <td className={`${cell} pl-4`}>
                      {item.docNo}
                      <span className="block">Payable</span>
                    </td>
                    {showDate && <td className={cell}>{formatLongDate(item.docDate)}</td>}
                    <td className={cell}>{item.remark.trim() || "–"}</td>
                    <td className={cell} />
                    <td className={num} />
                    {showPaid && <td className={num}>{money(item.paidAmount)}</td>}
                    <td className={num} />
                    {showStatus && <td className={cell}>{labelOf(PAYABLE_STATUS_LABEL, item.status)}</td>}
                  </tr>
                ))}
                {history?.truncated && (
                  <tr className="break-inside-avoid">
                    <td className={`${cell} pl-4`} colSpan={span}>
                      {truncatedNote(history.payables.length)}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className={cell} colSpan={span - 2 - (showPaid ? 1 : 0) - (showStatus ? 1 : 0)}>
              Total
              {excluded && <span className="block font-normal">{excluded}</span>}
            </td>
            <td className={num}>{money(totals.amount)}</td>
            {showPaid && <td className={num}>{money(totals.paid)}</td>}
            <td className={num}>{money(totals.balance)}</td>
            {showStatus && <td className={cell} />}
          </tr>
        </tfoot>
      </table>
    </PrintFrame>
  );
}
