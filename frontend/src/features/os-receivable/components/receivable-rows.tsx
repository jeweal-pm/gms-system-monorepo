"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { formatShortDate, hasRate, isForeign, receivableHref, RECEIVABLES_EMPTY, RECEIVABLES_ERROR, truncatedNote, type Money } from "../model";
import type { OsReceivableRow, SaleHistory } from "../types";
import { isShown, type ViewPrefs } from "../view-prefs";
import { ReceivableStatusBadge } from "./cells";

/**
 * os-receivable FE-OR-007, restyled per owner 2026-12-03 ("make it like the other outstanding reports"): the receivables of an
 * open Sale are child rows of the same table, aligned to the parent columns, as Memo Outstanding item rows (`border-t`,
 * `bg-gms-surface-muted`, 14 px primary / 12 px caption). Document: receivable no. + "Receivable"; Date; Customer: remark;
 * Received: the amount; Status: the receivable badge. Loading, empty, error (Retry) and truncated are one muted row each.
 */

type Props = {
  id: string;
  row: OsReceivableRow;
  history: SaleHistory | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  colSpan: number;
  prefs: ViewPrefs;
  companyCurrency: string | null;
  canOpenReceivable: boolean;
  money: Money;
};

/** Memo Outstanding child-row tokens (outstanding-table.tsx `ItemRow` / item status rows). */
export const childRow = "gms-tint border-t border-gms-border bg-gms-surface-muted";
const childCell = "px-3 py-2.5 align-middle";
const childNum = "px-3 py-2.5 text-right align-middle tabular-nums whitespace-nowrap";
const caption = "block text-gms-label text-gms-text-secondary";
/** One muted line under the parent (loading / empty / error / truncated), indented like Memo Outstanding. */
const noteCell = "px-12 py-2.5 text-gms-label text-gms-text-secondary whitespace-normal";

export function ReceivableRows({ id, row, history, loading, failed, onRetry, colSpan, prefs, companyCurrency, canOpenReceivable, money }: Props) {
  const tx = useDocText();
  const note = (content: ReactNode, rowId = id) => (
    <tr id={rowId} className={childRow}>
      <td colSpan={colSpan} className={noteCell}>
        {content}
      </td>
    </tr>
  );
  if (history === undefined) {
    return failed && !loading
      ? note(
          <span role="alert">
            {`${tx(RECEIVABLES_ERROR)} `}
            <button type="button" onClick={onRetry} className={cx("font-medium text-gms-primary underline", focusRing)}>
              {tx("Retry")}
            </button>
          </span>,
        )
      : note(<span aria-busy="true">{tx("Loading receivables…")}</span>);
  }
  if (history.receivables.length === 0) return note(tx(RECEIVABLES_EMPTY));

  const foreign = hasRate(row) && isForeign(row, companyCurrency);
  return (
    <>
      {history.receivables.map((item, index) => (
        <tr key={item.receivableId} id={index === 0 ? id : undefined} className={childRow}>
          {/* Expand, checkbox and # columns stay empty (Memo Outstanding indents its child rows the same way). */}
          <td colSpan={3} />
          <td className={childCell}>
            {canOpenReceivable ? (
              <Link href={receivableHref(item.receivableId)} className={cx("block truncate font-semibold text-gms-primary hover:underline", focusRing)}>
                {item.docNo}
              </Link>
            ) : (
              <span className="block truncate font-semibold">{item.docNo}</span>
            )}
            <span className={caption}>{tx("Receivable")}</span>
          </td>
          {isShown(prefs, "date") && <td className={childCell}>{formatShortDate(item.docDate)}</td>}
          <td className={cx(childCell, "max-w-0")}>
            <span className="block truncate text-gms-text-secondary" title={item.remark.trim() || undefined}>
              {item.remark.trim() || "–"}
            </span>
          </td>
          <td />
          <td />
          {isShown(prefs, "received") && (
            <td className={childNum}>
              <span className="block">{money(item.receivedAmount)}</span>
              {foreign && <span className={caption}>{`${money(item.receivedAmountDoc)} ${row.currency}`}</span>}
            </td>
          )}
          <td />
          {isShown(prefs, "status") && (
            <td className={childCell}>
              <ReceivableStatusBadge status={item.status} />
            </td>
          )}
        </tr>
      ))}
      {history.truncated && note(tx(truncatedNote(history.receivables.length)), `${id}-truncated`)}
    </>
  );
}
