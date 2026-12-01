"use client";

import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { PrintFrame, StockCardPrintView } from "@/features/stock-card/components/print-view";
import { moneyText } from "@/features/stock-value/model";
import { formatDate, formatPcs, formatWeight, isOverYear, priceSourceLabel, specLine, startCaption } from "../model";
import type { AgingRow } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";

const cell = "border border-black px-1.5 py-1 text-left align-top";
const num = `${cell} text-right`;

/** Portal into <body> with Stock Card's print isolation (selected rows, else the current page; FE-AG-007). */
export const AgingStockPrintView = StockCardPrintView;

/** The table as printed: the selected rows, or the current page when none is selected, with filters and printed time. */
export function AgingPrintContent({ rows, prefs, scope, filters, printedAt }: { rows: readonly AgingRow[]; prefs: ViewPrefs; scope: string; filters: readonly string[]; printedAt: string }) {
  const nf = useNumberFormat();
  const showLoadNo = isShown(prefs, "loadNo");
  const showAccount = isShown(prefs, "account");
  return (
    <PrintFrame title="Aging Stock" scope={scope} filters={filters} printedAt={printedAt}>
      <table className="mt-3 w-full border-collapse text-gms-label">
        <thead>
          <tr>
            <th className={cell}>Stock ID</th>
            <th className={cell}>Load date</th>
            {showLoadNo && <th className={cell}>Load no.</th>}
            {showAccount && <th className={cell}>Account</th>}
            <th className={cell}>Stone code</th>
            <th className={num}>Aging</th>
            <th className={num}>Balance pcs</th>
            <th className={num}>Balance weight</th>
            <th className={num}>Price</th>
            <th className={num}>Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const caption = startCaption(row.agingStartKind, row.agingRestarted);
            const details = isShown(prefs, "details") ? specLine(row) : "";
            const source = priceSourceLabel(row.priceSource, row.priceUnit);
            return (
              <tr key={row.stockUuid} className="break-inside-avoid">
                <td className={cell}>{row.stockId}</td>
                <td className={cell}>
                  {formatDate(row.agingStartDate)}
                  {caption && <span className="block">{caption}</span>}
                </td>
                {showLoadNo && <td className={cell}>{row.loadNo || "—"}</td>}
                {showAccount && <td className={cell}>{row.account || "—"}</td>}
                <td className={cell}>
                  <span className="font-semibold">{row.stoneCode || "—"}</span>
                  {details && <span className="block">{details}</span>}
                </td>
                <td className={num}>
                  <span className={isOverYear(row.agingDays) ? "font-semibold" : undefined}>{formatPcs(row.agingDays)}</span>
                </td>
                <td className={num}>{formatPcs(row.balancePcs)}</td>
                <td className={num}>{formatWeight(row.balanceWeightCt, nf.weightPlaces)}</td>
                <td className={num}>
                  {moneyText(row.price, nf.money)}
                  {source && <span className="block">{source}</span>}
                </td>
                <td className={num}>{moneyText(row.amount, nf.money)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </PrintFrame>
  );
}
