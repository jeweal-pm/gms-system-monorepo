"use client";

import { Inbox, MinusCircle } from "lucide-react";
import Link from "next/link";
import { cx } from "@/features/quotation/components/ui";
import { formatDate } from "@/features/quotation/lib/format";
import { shortDate } from "@/features/approve-center/model";
import { money, originalCurrencyText, overdueDays, REMARK_MAX, rowBalanceOf, settlementTotals, type SettlementLabels, type SettlementRow } from "../form";
import { MoneyInput } from "./money-input";
import { useDocText } from "@/i18n/doc-text";

type Labels = Pick<SettlementLabels, "idPrefix" | "amountField" | "amount" | "documentNo" | "tableCaption" | "balanceLeft" | "emptyTable" | "messages">;

/** INV-20261204-001 P-5: the Balance sub text. A negative balance is never "settled". */
export const OVER_OUTSTANDING_LABEL = "More than outstanding";
export function balanceLabel(balance: bigint, balanceLeft: string): { text: string; over: boolean } {
  if (balance > BigInt(0)) return { text: balanceLeft, over: false };
  if (balance < BigInt(0)) return { text: OVER_OUTSTANDING_LABEL, over: true };
  return { text: "settled", over: false };
}

/**
 * P-5: the row's message while editing: a Save / server message first, else the over-outstanding message as soon as the
 * amount is above the outstanding (before, it appeared only on Save).
 */
export function rowMessage(saved: string | undefined, row: Pick<SettlementRow, "outstanding" | "amount">, labels: Pick<SettlementLabels, "messages">, readOnly: boolean): string | undefined {
  if (saved) return saved;
  return !readOnly && rowBalanceOf(row) < BigInt(0) ? labels.messages.amountOver(row.outstanding) : undefined;
}

/**
 * T-04 (payable UI rev 2, shared with receivable by FE-RC-002): the documents being settled. No row checkboxes (no bulk
 * action). The amount (Paid / Received) and Remark are inputs while editing and text in view mode; a foreign document
 * shows its original outstanding and rate under the company amount; in view mode its number links to the document.
 */
export function SettlementTable({
  labels,
  documentHref,
  rows,
  companyCurrency,
  readOnly,
  errors,
  today,
  onAmountChange,
  onRemarkChange,
  onRemove,
}: {
  labels: Labels;
  documentHref: (documentId: string) => string;
  rows: readonly SettlementRow[];
  companyCurrency: string;
  readOnly: boolean;
  /** Row index → message (S-04 / S-05 / server row errors). */
  errors: ReadonlyMap<number, string>;
  today?: string;
  onAmountChange: (index: number, value: string) => void;
  onRemarkChange: (index: number, value: string) => void;
  onRemove: (index: number) => void;
}) {
  const tx = useDocText();
  const totals = settlementTotals(rows);
  const th = "h-14 px-3 text-left text-[length:calc(13px+var(--gms-text-step))] font-medium whitespace-nowrap text-[#1C252E]";
  const td = "border-b border-gms-border px-3 py-2 align-top";
  return (
    <div className="overflow-x-auto rounded-gms-md border border-gms-border">
      <table className="w-full min-w-[900px] border-collapse text-sm text-[#1C252E]">
        <caption className="sr-only">{tx(labels.tableCaption)}</caption>
        <thead className="bg-[#EEF0F2]">
          <tr>
            {!readOnly && <th scope="col" className={cx(th, "w-6")}><span className="sr-only">{tx("Remove")}</span></th>}
            <th scope="col" className={cx(th, "w-10")}>#</th>
            <th scope="col" className={th}>{tx(labels.documentNo)}</th>
            <th scope="col" className={cx(th, "text-right")}>{tx("Outstanding")}</th>
            <th scope="col" className={cx(th, "w-[180px] text-right")}>
              {tx(labels.amount)}
              {!readOnly && <span className="text-gms-danger"> *</span>}
            </th>
            <th scope="col" className={cx(th, "text-right")}>{tx("Balance")}</th>
            <th scope="col" className={th}>{tx("Remark")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={readOnly ? 6 : 7} className="py-12 text-center text-gms-text-secondary">
                <Inbox aria-hidden className="mx-auto mb-2 size-8 text-gms-text-muted" />
                <span className="block font-medium text-[#1C252E]">{tx("No data")}</span>
                <span className="block text-xs">{tx(labels.emptyTable)}</span>
              </td>
            </tr>
          ) : (
            rows.map((row, index) => {
              const balance = rowBalanceOf(row);
              const error = rowMessage(errors.get(index), row, labels, readOnly);
              const sub = balanceLabel(balance, labels.balanceLeft);
              const errorId = `${labels.idPrefix}-row-${row.key}-error`;
              const late = overdueDays(row.dueDate, today);
              const original = originalCurrencyText(row.outstandingDoc, row.currency, row.rate, companyCurrency);
              return (
                <tr key={row.key} data-row={index} className={cx("gms-tint", error ? "bg-[#FDECEC]" : "bg-white")}>
                  {!readOnly && (
                    <td className={td}>
                      <button type="button" aria-label={tx(`Remove ${row.docNo}`)} onClick={() => onRemove(index)} className="mt-2 text-[#E74C50] hover:text-[#DF1016]">
                        <MinusCircle aria-hidden className="size-4" />
                      </button>
                    </td>
                  )}
                  <td className={cx(td, "pt-4 text-gms-text-muted tabular-nums")}>{index + 1}</td>
                  <td className={td}>
                    {readOnly ? (
                      <Link href={documentHref(row.documentId)} className="font-medium underline">
                        {row.docNo}
                      </Link>
                    ) : (
                      <span className="font-medium">{row.docNo}</span>
                    )}
                    <span className="mt-0.5 block text-xs text-gms-text-secondary">
                      {shortDate(row.docDate)} · {tx(`due ${shortDate(row.dueDate)}`)}
                      {late > 0 && <span className="text-[#DF1016]"> · {tx(`${late} d overdue`)}</span>}
                    </span>
                  </td>
                  <td className={cx(td, "text-right tabular-nums")}>
                    <span className="block pt-2">{money(row.outstanding)}</span>
                    {original && <span className="block text-xs text-gms-text-secondary">{original}</span>}
                  </td>
                  <td className={cx(td, "text-right")}>
                    {readOnly ? (
                      <span className="block pt-2 tabular-nums">{money(row.amount)}</span>
                    ) : (
                      <>
                        <MoneyInput
                          aria-label={tx(`${labels.amount} for ${row.docNo}`)}
                          name={`lines.${index}.${labels.amountField}`}
                          value={row.amount}
                          onValueChange={(value) => onAmountChange(index, value)}
                          invalid={Boolean(error)}
                          aria-describedby={error ? errorId : undefined}
                        />
                        {error && (
                          <span id={errorId} className="mt-1 block text-left text-xs text-[#DF1016]">
                            {tx(error)}
                          </span>
                        )}
                      </>
                    )}
                  </td>
                  <td className={cx(td, "text-right tabular-nums")}>
                    <span className={cx("block pt-2 font-medium", sub.over && "text-[#DF1016]")}>{money(balance)}</span>
                    <span className={cx("block text-xs", sub.over ? "text-[#DF1016]" : "text-gms-text-secondary")}>{tx(sub.text)}</span>
                  </td>
                  <td className={td}>
                    {readOnly ? (
                      <span className="block pt-2">{row.remark.trim() || "–"}</span>
                    ) : (
                      <input
                        aria-label={tx(`Remark for ${row.docNo}`)}
                        value={row.remark}
                        maxLength={REMARK_MAX}
                        placeholder={tx("Remark")}
                        onChange={(event) => onRemarkChange(index, event.target.value)}
                        className="h-10 w-full rounded-gms-md border border-gms-border px-3 text-sm outline-none focus:border-gms-primary focus:ring-2 focus:ring-gms-primary/20"
                      />
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="bg-[#F4F6F8] font-medium">
            <tr>
              <td className="px-3 py-3" colSpan={readOnly ? 2 : 3}>
                {tx("Total")}
              </td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.outstanding)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.amount)}</td>
              <td className="px-3 py-3 text-right tabular-nums">{money(totals.balance)}</td>
              <td className="px-3 py-3" />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** The view card's Doc Date text (dd/mm/yyyy). */
export const viewDate = (iso: string) => (iso ? formatDate(iso) : "–");
