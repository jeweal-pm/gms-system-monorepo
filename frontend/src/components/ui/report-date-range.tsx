"use client";

import { useTranslations } from "next-intl";
import { ArrowRight, X } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import { formatDateText, maskDateText, parseDateText } from "./date-input";
import { MonthCalendar } from "./month-calendar";
import { CalendarIcon } from "./report-icons";
import { useDocText } from "@/i18n/doc-text";

/*
 * Report date range (owner Figma 2026-12-03, sizes/states 2026-12-14): one 36 px box "[cal] Start → [cal] Due" that hugs
 * its content (padding 4, 8 between the parts). Each half types dd/mm/yyyy or opens one shared range calendar
 * (350 px, padding 20; Month / Year selects and "To day" with 16 below; Sunday first). The half being edited is tinted
 * #E3F0F0 with a dark outline; a filled half shows a clear ×. The caller validates the range and shows its own message;
 * `invalid` turns the box red. `fromPlaceholder` / `toPlaceholder` rename the halves (O/S reports: "Due from" / "Due to").
 */

export { dayClasses, dayRole, weekGrid, type DayRole } from "./month-calendar";

type Side = "from" | "to";

const part =
  "group relative flex h-7 items-center gap-2 rounded-gms-md border border-transparent px-2 text-gms-body hover:bg-[#E3F0F0] data-[active]:border-[#1C252E] data-[active]:bg-[#E3F0F0]";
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
  const t = useTranslations("calendar");
  const tx = useDocText();
  return (
    <div className={part} data-active={active ? "" : undefined} data-side={side}>
      <button
        type="button"
        aria-label={t("open")}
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
      {/* Owner 2026-12-15: the clear × shows only on hover / while the half is edited, over the end of the text (the
          box keeps its width), on a tinted circle. */}
      {value && (
        <button
          type="button"
          aria-label={`${tx("Clear")} ${label}`}
          data-clear
          className="absolute top-1/2 right-1 flex size-5 -translate-y-1/2 items-center justify-center rounded-full bg-[#C7E2E2] text-[#006A70] opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 group-data-[active]:opacity-100 hover:bg-[#9CCFCF] focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-gms-primary"
          onClick={() => onChange("")}
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

export function RangeCalendar({
  from,
  to,
  side,
  onPick,
  anchorRef,
}: {
  from: string;
  to: string;
  side: Side;
  onPick: (iso: string) => void;
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  return <MonthCalendar from={from} to={to} anchor={side === "to" ? to || from : from || to} onPick={onPick} anchorRef={anchorRef} />;
}

export function ReportDateRange({
  label,
  from,
  to,
  onFrom,
  onTo,
  fromLabel = `${label} from`,
  toLabel = `${label} to`,
  fromPlaceholder: fromPlaceholderProp,
  toPlaceholder: toPlaceholderProp,
  invalid,
  className,
  defaultSide = null,
  onClose,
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
  /** Opens the calendar on this half at mount (Daybook: the box replaces its button). */
  defaultSide?: Side | null;
  /** Called when the calendar closes (outside click, Esc, end picked). */
  onClose?: () => void;
}) {
  const [side, setSideState] = useState<Side | null>(defaultSide);
  const t = useTranslations("calendar");
  // i18n FE-I18N-004: callers pass English labels (report filters); they are shown in the chosen language.
  const tx = useDocText();
  const fromPlaceholder = fromPlaceholderProp === undefined ? t("start") : tx(fromPlaceholderProp);
  const toPlaceholder = toPlaceholderProp === undefined ? t("due") : tx(toPlaceholderProp);
  const setSide = (next: Side | null) => {
    setSideState(next);
    if (next === null) onClose?.();
  };
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!side) return;
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !box.current?.contains(event.target as Node)) {
        setSideState(null);
        closeRef.current?.();
      }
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
      aria-label={tx(label)}
      data-invalid={invalid ? "" : undefined}
      className={`relative flex h-9 w-fit items-center gap-2 rounded-gms-md border border-gms-border bg-gms-surface px-1 data-[invalid]:border-gms-danger ${className ?? ""}`}
    >
      <Half
        side="from"
        label={tx(fromLabel)}
        placeholder={fromPlaceholder}
        value={from}
        active={side === "from"}
        invalid={invalid}
        onOpen={setSide}
        onChange={onFrom}
      />
      <ArrowRight aria-hidden className="size-4 shrink-0 text-gms-text" />
      <Half side="to" label={tx(toLabel)} placeholder={toPlaceholder} value={to} active={side === "to"} invalid={invalid} onOpen={setSide} onChange={onTo} />
      {side && <RangeCalendar key={side} from={from} to={to} side={side} onPick={pick} anchorRef={box} />}
    </div>
  );
}
