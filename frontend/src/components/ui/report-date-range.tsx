"use client";

import { ArrowRight, ChevronDown, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDateText, maskDateText, parseDateText } from "./date-input";
import { CalendarIcon } from "./report-icons";

/*
 * Report date range (owner Figma 2026-12-03, sizes/states 2026-12-14): one 36 px box "[cal] Start → [cal] Due" that hugs
 * its content (padding 4, 8 between the parts). Each half types dd/mm/yyyy or opens one shared range calendar
 * (350 px, padding 20; Month / Year selects and "To day" with 16 below; Monday first). The half being edited is tinted
 * #E3F0F0 with a dark outline; a filled half shows a clear ×. The caller validates the range and shows its own message;
 * `invalid` turns the box red. `fromPlaceholder` / `toPlaceholder` rename the halves (O/S reports: "Due from" / "Due to").
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const pad = (n: number) => String(n).padStart(2, "0");
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The weeks (Monday first) that hold a month — 4 to 6 rows, as in the Figma calendar (`month` 0-based). */
export function mondayGrid(year: number, month: number): { iso: string; day: number; inMonth: boolean; weekend: boolean }[] {
  const start = new Date(Date.UTC(year, month, 1));
  const lead = (start.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  start.setUTCDate(1 - lead);
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const weekday = date.getUTCDay();
    return {
      iso: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month,
      weekend: weekday === 0 || weekday === 6,
    };
  });
}

export type DayRole = "single" | "start" | "end" | "middle" | null;

/** Where a day sits in the chosen range: both ends set → start / middle / end; one end only → that day is "single". */
export function dayRole(iso: string, from: string, to: string): DayRole {
  const a = ISO.test(from) ? from : "";
  const b = ISO.test(to) ? to : "";
  if (a && b && a < b) {
    if (iso === a) return "start";
    if (iso === b) return "end";
    return iso > a && iso < b ? "middle" : null;
  }
  return iso === a || iso === b ? "single" : null;
}

/** Day cell classes per Figma "Date range days": 36 px circle; start / end carry a half #E3F0F0 band toward the middle. */
export function dayClasses(role: DayRole, cell: { inMonth: boolean; weekend: boolean }, today: boolean) {
  const band =
    role === "start"
      ? "bg-[linear-gradient(to_right,transparent_50%,#E3F0F0_50%)]"
      : role === "end"
        ? "bg-[linear-gradient(to_left,transparent_50%,#E3F0F0_50%)]"
        : role === "middle"
          ? "bg-[#E3F0F0]"
          : "";
  const filled = role === "single" || role === "start" || role === "end";
  const tone = !cell.inMonth ? "text-[#A9A9A9]" : today ? "text-[#006A70]" : cell.weekend ? "text-[#637381]" : "text-[#1C252E]";
  const circle = filled
    ? "bg-[#006A70] text-white"
    : `${tone} ${role === "middle" ? "" : "group-hover:bg-[#F3F3F3] group-active:bg-[#EDEDED]"} ${today ? "ring-2 ring-inset ring-[#006A70]" : ""}`;
  return {
    cell: `group flex h-9 items-center justify-center ${band}`,
    circle: `flex size-9 items-center justify-center rounded-full text-sm leading-5 ${circle}`,
  };
}

type Side = "from" | "to";

const part =
  "flex h-7 items-center gap-2 rounded-gms-md border border-transparent px-2 text-gms-body hover:bg-[#E3F0F0] data-[active]:border-[#1C252E] data-[active]:bg-[#E3F0F0]";
const select =
  "h-9 appearance-none rounded-gms-md border border-[#EDEDED] bg-[#FAFAFA] pr-7 pl-2.5 text-sm font-medium text-[#1C252E] outline-none focus-visible:border-[#1C252E]";

function Half({
  side,
  label,
  placeholder,
  value,
  active,
  invalid,
  onOpen,
  onChange,
}: {
  side: Side;
  label: string;
  placeholder: string;
  value: string;
  active: boolean;
  invalid?: boolean;
  onOpen: (side: Side) => void;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(() => formatDateText(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if ((parseDateText(text) ?? "") !== value) setText(formatDateText(value));
  }
  const shown = text || placeholder;
  return (
    <div className={part} data-active={active ? "" : undefined} data-side={side}>
      <button
        type="button"
        aria-label="Open calendar"
        aria-expanded={active}
        className="shrink-0 rounded text-gms-text focus-visible:outline-2 focus-visible:outline-gms-primary"
        onClick={() => onOpen(side)}
      >
        <CalendarIcon />
      </button>
      {/* Owner 2026-12-14: the box hugs its real text width — an invisible copy of the text sizes the grid cell the input
          fills (the per-character estimate clipped wide letters, e.g. "Due"). */}
      <span data-date-sizer className="inline-grid shrink-0">
        <span aria-hidden className="invisible col-start-1 row-start-1 pr-px text-gms-body whitespace-pre">
          {shown}
        </span>
        <input
          type="text"
          // size 1: the input adds no intrinsic width of its own; the sizer copy decides it.
          size={1}
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          aria-invalid={invalid ? true : undefined}
          placeholder={placeholder}
          value={text}
          // Owner 2026-12-14: an empty half acts like a button (pointer, no blinking caret before "Start" / "Due"); typing a
          // date still works and brings the caret back.
          className={`col-start-1 row-start-1 h-7 w-full min-w-0 bg-transparent text-gms-body text-gms-text outline-none placeholder:text-gms-text ${text ? "cursor-text" : "cursor-pointer caret-transparent"}`}
          onClick={() => onOpen(side)}
          onFocus={() => onOpen(side)}
          onChange={(event) => {
            const next = maskDateText(event.target.value);
            setText(next);
            onChange(parseDateText(next) ?? "");
          }}
          onBlur={() => {
            if (text !== "" && parseDateText(text) === null) setText(formatDateText(value));
          }}
        />
      </span>
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label}`}
          className="-mr-0.5 shrink-0 rounded text-[#9CCFCF] hover:text-[#006A70] focus-visible:outline-2 focus-visible:outline-gms-primary"
          onClick={() => onChange("")}
        >
          <X size={16} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function RangeCalendar({ from, to, side, onPick }: { from: string; to: string; side: Side; onPick: (iso: string) => void }) {
  const anchor = (side === "to" ? to || from : from || to) || todayIso();
  const [view, setView] = useState(() => ({
    year: Number(anchor.slice(0, 4)),
    month: Number(anchor.slice(5, 7)) - 1,
  }));
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 21 }, (_, index) => thisYear - 10 + index);
  if (!years.includes(view.year)) years.push(view.year);
  return (
    <div
      role="dialog"
      aria-label="Choose a date"
      className="absolute top-full left-0 z-50 mt-1 w-[350px] rounded-2xl border border-[#EDEDED] bg-white p-5 text-[#1C252E] shadow-[0_12px_32px_rgba(28,37,46,0.16)]"
    >
      <div className="mb-4 flex items-center gap-2">
        <span className="relative">
          <select
            aria-label="Month"
            value={view.month}
            onChange={(event) =>
              setView((current) => ({
                ...current,
                month: Number(event.target.value),
              }))
            }
            className={`${select} w-[115px]`}
          >
            {MONTHS.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2" />
        </span>
        <span className="relative">
          <select
            aria-label="Year"
            value={view.year}
            onChange={(event) =>
              setView((current) => ({
                ...current,
                year: Number(event.target.value),
              }))
            }
            className={`${select} w-[75px]`}
          >
            {years
              .sort((a, b) => a - b)
              .map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
          </select>
          <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2" />
        </span>
        <button
          type="button"
          className="ml-auto rounded px-1 text-sm text-[#2F80ED] hover:underline focus-visible:outline-2 focus-visible:outline-gms-primary"
          onClick={() => onPick(today)}
        >
          To day
        </button>
      </div>
      <div className="mb-6 grid grid-cols-7 text-center text-xs leading-5 font-medium text-[#637381]">
        {WEEKDAYS.map((day, index) => (
          <span key={index}>{day}</span>
        ))}
      </div>
      {/* 36 px days, 22 between weeks: a five-week month is 420 px high like the Figma frame. */}
      <div className="grid grid-cols-7 gap-y-[22px]">
        {mondayGrid(view.year, view.month).map((cell) => {
          const role = dayRole(cell.iso, from, to);
          const look = dayClasses(role, cell, cell.iso === today);
          return (
            <button
              key={cell.iso}
              type="button"
              aria-label={formatDateText(cell.iso)}
              aria-pressed={role !== null && role !== "middle"}
              className={look.cell}
              onClick={() => onPick(cell.iso)}
            >
              <span className={look.circle}>{cell.day}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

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
  const [side, setSide] = useState<Side | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!side) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) setSide(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [side]);
  // Picking the start moves on to the end; picking the end closes the calendar.
  const pick = (iso: string) => {
    if (side === "from") {
      onFrom(iso);
      setSide("to");
    } else {
      onTo(iso);
      setSide(null);
    }
  };
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      data-invalid={invalid ? "" : undefined}
      className={`relative flex h-9 w-fit items-center gap-2 rounded-gms-md border border-gms-border bg-gms-surface px-1 data-[invalid]:border-gms-danger ${className ?? ""}`}
    >
      <Half
        side="from"
        label={fromLabel}
        placeholder={fromPlaceholder}
        value={from}
        active={side === "from"}
        invalid={invalid}
        onOpen={setSide}
        onChange={onFrom}
      />
      <ArrowRight aria-hidden className="size-4 shrink-0 text-gms-text" />
      <Half side="to" label={toLabel} placeholder={toPlaceholder} value={to} active={side === "to"} invalid={invalid} onOpen={setSide} onChange={onTo} />
      {side && <RangeCalendar key={side} from={from} to={to} side={side} onPick={pick} />}
    </div>
  );
}
