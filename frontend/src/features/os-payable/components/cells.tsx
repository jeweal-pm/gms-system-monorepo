"use client";

import { cx } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { dueCaption, foreignCaption, formatShortDate, labelOf, NO_RATE, PAYABLE_STATUS_LABEL, rowValues, STATUS_LABEL, type DueTone, type Money } from "../model";
import type { OsPayableRow } from "../types";

/**
 * os-payable FE-OP-002: formatting-only cells. Values are the server's; these pick the company or Purchase-currency text,
 * the "{x} {CUR} @ {rate}" caption, "-" for nothing paid, the amber "+ x pending" line and "No exchange rate".
 */

const sub = "mt-1 block text-xs leading-4";
const toneClass: Record<DueTone, string> = { overdue: "text-gms-danger", soon: "text-gms-warning-text", later: "text-gms-text-secondary" };

/** Due date with its caption (none on a settled row, rev 2) (Q-OP-08): red overdue, amber due within 7 days, grey later. */
export function DueCell({ dueDate, overdueDays, settled = false }: { dueDate: string; overdueDays: number; settled?: boolean }) {
  const { text, tone } = dueCaption(overdueDays);
  const tx = useDocText();
  return (
    <>
      <span className="block">{formatShortDate(dueDate)}</span>
      {!settled && <span className={cx(sub, toneClass[tone])}>{tx(text)}</span>}
    </>
  );
}

const pill = "inline-flex h-6 items-center rounded-[6px] px-2 text-xs font-medium whitespace-nowrap";

/** Overdue (danger) / Open (success) / Settled "Paid" (success, rev 2); an unknown status is plain text in a neutral pill. */
export function StatusBadge({ status }: { status: string }) {
  const tx = useDocText();
  const tone = status === "OVERDUE" ? "bg-gms-danger-subtle text-gms-danger" : status === "OPEN" || status === "SETTLED" ? "bg-gms-success-subtle text-gms-success-text" : "bg-gms-surface-sunken text-gms-text";
  return <span className={cx(pill, tone)}>{tx(labelOf(STATUS_LABEL, status))}</span>;
}

/** Approved (green) · Pending approval (amber) · Revision requested (amber outline). */
export function PayableStatusBadge({ status }: { status: string }) {
  const tx = useDocText();
  const tone =
    status === "APPROVED"
      ? "bg-gms-success-subtle text-gms-success-text"
      : status === "PENDING_APPROVAL"
        ? "bg-gms-warning-subtle text-gms-warning-text"
        : status === "REVISION_REQUESTED"
          ? "border border-gms-warning-text text-gms-warning-text"
          : "bg-gms-surface-sunken text-gms-text";
  return <span className={cx(pill, tone)}>{tx(labelOf(PAYABLE_STATUS_LABEL, status))}</span>;
}

/** Amount: company value, "{x} {CUR} @ {rate}" for a foreign Purchase, or the Purchase-currency value with "No exchange rate". */
export function AmountCell({ row, companyCurrency, money }: { row: OsPayableRow; companyCurrency: string | null; money: Money }) {
  const values = rowValues(row, money);
  const caption = foreignCaption(row, companyCurrency, money);
  const tx = useDocText();
  return (
    <>
      <span className="block">{values.amount}</span>
      {values.noRate ? <span className={cx(sub, "text-gms-danger")}>{tx(NO_RATE)}</span> : caption && <span className={cx(sub, "text-gms-text-secondary")}>{caption}</span>}
    </>
  );
}

/** Paid (approved only, "-" when 0) with the amber pending line (Q-OP-06). */
export function PaidCell({ row, money }: { row: OsPayableRow; money: Money }) {
  const values = rowValues(row, money);
  const tx = useDocText();
  return (
    <>
      <span className="block">{values.paid}</span>
      {values.pending && <span className={cx(sub, "text-gms-warning-text")}>{tx(values.pending)}</span>}
    </>
  );
}

/** Balance = Amount − approved Paid (server value), bold. */
export function BalanceCell({ row, money }: { row: OsPayableRow; money: Money }) {
  return <span className="block font-semibold">{rowValues(row, money).balance}</span>;
}
