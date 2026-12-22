"use client";

import { cx } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { pickerSub } from "@/features/trade-document/picker-ui";
import { agingLabel, agingTooltip, formatDate, formatPcs, isOverYear, startCaption } from "../model";

/**
 * Aging cell (FE-AG-003): the server's whole days; more than 365 is red (#DF1016, `text-gms-danger`) and medium weight.
 * The visible number is hidden from assistive tech and replaced by "<n> days[, over one year]", so colour is not the only
 * signal. The tooltip names the original Load date (Q-AG-03).
 */
export function AgingDays({ days, loadDate }: { days: number; loadDate: string }) {
  const tx = useDocText();
  const tip = agingTooltip(loadDate);
  return (
    <span title={tip === undefined ? undefined : tx(tip)} className={cx(isOverYear(days) && "font-medium text-gms-danger")} data-over-year={isOverYear(days) ? "" : undefined}>
      <span aria-hidden>{formatPcs(days)}</span>
      <span className="sr-only">{tx(agingLabel(days))}</span>
    </span>
  );
}

/** Load date cell (Q-AG-03): the aging start date; after a location change a 12 px caption "Location change" under it. */
export function AgingStartDate({ date, kind, restarted }: { date: string; kind: string; restarted: boolean }) {
  const tx = useDocText();
  const caption = tx(startCaption(kind, restarted));
  return (
    <>
      <span>{formatDate(date)}</span>
      {caption && <div className={pickerSub}>{caption}</div>}
    </>
  );
}
