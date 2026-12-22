"use client";

import { useTranslations } from "next-intl";
import { forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { MonthCalendar } from "./month-calendar";
import { CalendarIcon } from "./report-icons";

/**
 * English date field (owner 2026-10-28: no Thai placeholders). The browser `<input type="date">` shows its
 * placeholder and calendar in the Windows/browser language (e.g. "วว/ดด/ปปปป"), so this field types
 * dd/mm/yyyy itself and opens an English month calendar. The value stays ISO `YYYY-MM-DD` ("" when empty or
 * incomplete), the same as the native input, so schemas and APIs don't change.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-10-28" → "28/10/2026"; anything else → "". */
export function formatDateText(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
}

/** "28/10/2026" → "2026-10-28"; null when incomplete or not a real date. */
export function parseDateText(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1000 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/** Keeps at most 8 digits and puts the slashes in: "2810" → "28/10". */
export function maskDateText(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  return digits.slice(0, 2) + (digits.length > 2 ? `/${digits.slice(2, 4)}` : "") + (digits.length > 4 ? `/${digits.slice(4)}` : "");
}

/** Six weeks (Sunday first) around a month; `month` is 0-based. */
export function monthGrid(year: number, month: number): { iso: string; day: number; inMonth: boolean }[] {
  const start = new Date(Date.UTC(year, month, 1));
  start.setUTCDate(1 - start.getUTCDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return { iso: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`, day: date.getUTCDate(), inMonth: date.getUTCMonth() === month };
  });
}

/** True when both are ISO dates and `iso` is before `min` (Due Date before Doc Date). */
export function isBeforeDate(iso: string | undefined, min: string | undefined): boolean {
  return Boolean(iso && min && /^\d{4}-\d{2}-\d{2}$/.test(iso) && /^\d{4}-\d{2}-\d{2}$/.test(min) && iso < min);
}

export type DateInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "defaultValue" | "onChange" | "type" | "min"> & {
  /** ISO `YYYY-MM-DD`, or "". */
  value: string;
  onChange: (value: string) => void;
  /** Earliest date the calendar offers (ISO); earlier days are greyed out (Due Date ≥ Doc Date, owner 2026-10-29). */
  min?: string;
  wrapperClassName?: string;
  /** Calendar button before the text (report date range, owner Figma 2026-12-03); clicking the text also opens the calendar. */
  iconStart?: boolean;
  /** Replaces the calendar glyph. */
  icon?: ReactNode;
};

export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { value, onChange, onBlur, onClick, className, wrapperClassName, disabled, readOnly, min, placeholder = "dd/mm/yyyy", iconStart, icon, ...props },
  ref,
) {
  const [text, setText] = useState(() => formatDateText(value));
  const [seenValue, setSeenValue] = useState(value);
  const [open, setOpen] = useState(false);
  const t = useTranslations("calendar");
  const boxRef = useRef<HTMLDivElement>(null);

  // A new value from outside (reset, calendar, load) replaces the text unless the text already means it.
  if (value !== seenValue) {
    setSeenValue(value);
    if ((parseDateText(text) ?? "") !== value) setText(formatDateText(value));
  }

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const pick = (iso: string) => {
    setText(formatDateText(iso));
    onChange(iso);
    setOpen(false);
  };
  const locked = disabled || readOnly;
  const toggle = () => {
    setOpen((current) => !current);
  };
  const calendarButton = (
    <button
      type="button"
      aria-label={t("open")}
      aria-expanded={open}
      disabled={locked}
      // No hover background on an invalid or locked (disabled / read-only) field (owner 2026-10-29).
      className={`${iconStart ? "shrink-0 text-gms-text" : "absolute top-1/2 right-2 -translate-y-1/2 text-gms-text"} rounded p-1 hover:bg-gms-page peer-aria-invalid:hover:bg-transparent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:outline-gms-primary`}
      onClick={toggle}
    >
      {/* Owner 2026-12-17: the website's one calendar icon (report-icons CalendarIcon), #1C252E. */}
      {icon ?? <CalendarIcon className="size-4" />}
    </button>
  );

  return (
    <div ref={boxRef} className={`relative ${wrapperClassName ?? ""}`}>
      {iconStart && calendarButton}
      <input
        ref={ref}
        {...props}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        value={text}
        className={`peer ${className ?? ""} ${iconStart ? "" : "pr-10"}`}
        onClick={(event) => {
          onClick?.(event);
          if (iconStart && !locked && !open) toggle();
        }}
        onChange={(event) => {
          const next = maskDateText(event.target.value);
          setText(next);
          onChange(parseDateText(next) ?? "");
        }}
        onBlur={(event) => {
          // An incomplete or impossible date doesn't stay on screen.
          if (text !== "" && parseDateText(text) === null) setText(formatDateText(value));
          onBlur?.(event);
        }}
      />
      {!iconStart && calendarButton}
      {open && !locked && <MonthCalendar from={value} min={min} onPick={pick} anchorRef={boxRef} />}
    </div>
  );
});
