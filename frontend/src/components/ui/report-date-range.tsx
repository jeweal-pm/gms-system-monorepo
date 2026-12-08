"use client";

import { ArrowRight } from "lucide-react";
import { DateInput } from "./date-input";
import { CalendarIcon } from "./report-icons";

/** One half of the range: the calendar sits before the text; the half being edited is tinted with a dark outline (Figma). */
const part =
  "flex h-7 items-center rounded-gms-md border border-transparent text-gms-body focus-within:border-[#1C252E] focus-within:bg-[#E3F0F0] has-[[aria-expanded=true]]:border-[#1C252E] has-[[aria-expanded=true]]:bg-[#E3F0F0]";
const input = "h-7 w-[96px] bg-transparent text-gms-body text-gms-text outline-none placeholder:text-gms-text";

/**
 * Report date range (owner Figma 2026-12-03): one bordered box "[cal] Start → [cal] Due". The caller validates the range and
 * shows its own message; `invalid` turns the box red. `fromPlaceholder` / `toPlaceholder` rename the two halves (O/S
 * Payable / Receivable rev 2: "Due from" → "Due to"); other reports keep "Start" → "Due".
 */
export function ReportDateRange({
  label,
  from,
  to,
  onFrom,
  onTo,
  fromLabel = `${label} from`,
  toLabel = `${label} to`,
  fromPlaceholder = "Start",
  toPlaceholder = "Due",
  invalid,
  className,
}: {
  label: string;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
  fromLabel?: string;
  toLabel?: string;
  fromPlaceholder?: string;
  toPlaceholder?: string;
  invalid?: boolean;
  /** Extra classes on the box (e.g. full width in the Daybook). */
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      data-invalid={invalid ? "" : undefined}
      className={`flex h-9 items-center gap-1 rounded-gms-md border border-gms-border bg-gms-surface px-1 data-[invalid]:border-gms-danger ${className ?? ""}`}
    >
      <DateInput aria-label={fromLabel} placeholder={fromPlaceholder} value={from} onChange={onFrom} wrapperClassName={part} className={input} iconStart icon={<CalendarIcon />} aria-invalid={invalid ? true : undefined} />
      <ArrowRight aria-hidden className="size-4 shrink-0 text-gms-text" />
      <DateInput aria-label={toLabel} placeholder={toPlaceholder} value={to} onChange={onTo} wrapperClassName={part} className={input} iconStart icon={<CalendarIcon />} aria-invalid={invalid ? true : undefined} />
    </div>
  );
}
