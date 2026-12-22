"use client";

import { useTranslations } from "next-intl";
import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { cssRect, pageZoom, viewportHeight } from "@/lib/viewport";
import { SelectPopup } from "./select-popup";

/*
 * The one calendar card of the app (owner Figma "date-range-picker" 2026-12-03, made the standard for every date field
 * 2026-12-15): 350 px wide, padding 20; Month and Year are two separate selects (owner 2026-12-17: they open the
 * website's own list, SelectPopup, not the OS dropdown) with "To day" on the right, 16 below; Sunday first (owner 2026-12-15: Sun–Sat); 36 px day circles per Figma
 * "Date range days". Report ranges (ReportDateRange), single date fields (DateInput) and pickers in modals all use it.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const pad = (n: number) => String(n).padStart(2, "0");
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** The weeks (Sunday first, owner 2026-12-15) that hold a month — 4 to 6 rows, as in the Figma calendar (`month` 0-based). */
export function weekGrid(year: number, month: number): { iso: string; day: number; inMonth: boolean; weekend: boolean }[] {
  const start = new Date(Date.UTC(year, month, 1));
  const lead = start.getUTCDay();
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

/** Day cell classes per Figma "date-range-picker" (2026-12-15): 36 px rounded square (radius 10), today filled red, the
 * chosen day filled teal; start / end carry a half #E3F0F0 band toward the middle. */
export function dayClasses(role: DayRole, cell: { inMonth: boolean; weekend: boolean }, today: boolean, disabled = false) {
  const band =
    role === "start"
      ? "bg-[linear-gradient(to_right,transparent_50%,#E3F0F0_50%)]"
      : role === "end"
        ? "bg-[linear-gradient(to_left,transparent_50%,#E3F0F0_50%)]"
        : role === "middle"
          ? "bg-[#E3F0F0]"
          : "";
  const filled = role === "single" || role === "start" || role === "end";
  // Design 2026-12-15: weekends read like weekdays; only other-month days are grey.
  const tone = !cell.inMonth ? "text-[#A9A9A9]" : "text-[#1C252E]";
  const circle = filled
    ? "bg-[#006A70] text-white"
    : disabled
      ? "text-[#A9A9A9] opacity-50"
      : today
        ? "bg-[#DF1016] text-white group-hover:bg-[#C40E13]"
        : `${tone} ${role === "middle" ? "" : "group-hover:bg-[#F3F3F3] group-active:bg-[#EDEDED]"}`;
  return {
    cell: `group flex h-9 items-center justify-center disabled:cursor-not-allowed ${band}`,
    circle: `flex size-9 items-center justify-center rounded-[10px] text-base leading-6 ${circle}`,
  };
}

/**
 * Owner 2026-12-16: left edge of the calendar card. It starts under the anchor's left edge; when that would run past the
 * right bound it lines up with the anchor's right edge instead; either way it stays 8 px inside the bounds.
 * `endAt` (a range calendar in a modal) lines the card's right edge up with the open half (Start or Due) instead.
 */
export function calendarLeft(anchor: { left: number; right: number }, cardWidth: number, area: { left: number; right: number }, endAt?: number) {
  const min = area.left + 8;
  const max = area.right - 8 - cardWidth;
  const left = endAt !== undefined ? endAt - cardWidth : anchor.left > max ? anchor.right - cardWidth : anchor.left;
  return Math.max(min, Math.min(left, max));
}

/** The horizontal area the card must stay in: the open modal around the anchor, else the window. */
function bounds(anchorEl: Element, zoom: number, width: number) {
  const dialog = anchorEl.closest("[role=dialog]");
  if (!dialog) return { left: 0, right: width };
  const rect = cssRect(dialog.getBoundingClientRect(), zoom);
  return { left: Math.max(0, rect.left), right: Math.min(width, rect.right) };
}

const select =
  "h-9 appearance-none rounded-gms-md border border-[#EDEDED] bg-[#FAFAFA] pr-7 pl-2.5 text-sm font-medium text-[#1C252E] outline-none focus-visible:border-[#1C252E]";

export function MonthCalendar({
  from,
  to = from,
  anchor,
  min,
  onPick,
  className = "absolute top-full left-0 z-50 mt-1",
  anchorRef,
}: {
  /** The chosen day (single field) or range start. */
  from: string;
  /** Range end; defaults to `from` for a single date. */
  to?: string;
  /** The month shown first (ISO); defaults to the chosen day, else today. */
  anchor?: string;
  /** Earliest day offered (ISO); earlier days are greyed out and cannot be picked. */
  min?: string;
  onPick: (iso: string) => void;
  /** Positioning classes of the card (ignored with `anchorRef`). */
  className?: string;
  /**
   * Owner 2026-12-15: float the card in the top layer under this element, so a panel that scrolls or clips (Daybook,
   * modals) never cuts it off. It follows the element on scroll / resize and opens upward when there is no room below.
   */
  anchorRef?: RefObject<HTMLElement | null>;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!anchorRef || !card || typeof card.showPopover !== "function") return undefined;
    const place = () => {
      // At mount the parent box ref is not attached yet; the card is rendered inside that box.
      const anchorEl = anchorRef.current ?? card.parentElement;
      if (!anchorEl) return;
      const zoom = pageZoom(card);
      const rect = cssRect(anchorEl.getBoundingClientRect(), zoom);
      const width = window.innerWidth / zoom;
      const below = rect.bottom + 4;
      const top = below + card.offsetHeight > viewportHeight(zoom) - 8 && rect.top - 4 - card.offsetHeight > 8 ? rect.top - 4 - card.offsetHeight : below;
      card.style.top = `${top}px`;
      const open = anchorEl.closest("[role=dialog]") ? anchorEl.querySelector("[data-active]") : null;
      const endAt = open ? cssRect(open.getBoundingClientRect(), zoom).right : undefined;
      card.style.left = `${calendarLeft(rect, card.offsetWidth, bounds(anchorEl, zoom, width), endAt)}px`;
    };
    try {
      if (!card.matches(":popover-open")) card.showPopover();
    } catch {
      return undefined;
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      try {
        if (card.matches(":popover-open")) card.hidePopover();
      } catch {
        // Already gone.
      }
    };
  }, [anchorRef]);
  const start = [anchor, from, to].find((iso) => iso && ISO.test(iso)) ?? todayIso();
  const [view, setView] = useState(() => ({ year: Number(start.slice(0, 4)), month: Number(start.slice(5, 7)) - 1 }));
  const today = todayIso();
  const t = useTranslations("calendar");
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: 21 }, (_, index) => thisYear - 10 + index);
  if (!years.includes(view.year)) years.push(view.year);
  const tooEarly = (iso: string) => Boolean(min && ISO.test(min) && iso < min);
  return (
    <div
      role="dialog"
      aria-label={t("choose")}
      data-calendar
      ref={cardRef}
      popover={anchorRef ? "manual" : undefined}
      className={`${anchorRef ? "fixed inset-auto z-50 m-0 overflow-visible" : className} w-[350px] rounded-2xl border border-[#EDEDED] bg-white p-5 text-[#1C252E] shadow-[0_12px_32px_rgba(28,37,46,0.16)]`}
      // Inside a Field <label>: keep clicks here from re-targeting the text input.
      onClick={(event) => {
        if ((event.target as HTMLElement).tagName !== "SELECT" && (event.target as HTMLElement).tagName !== "OPTION") event.preventDefault();
      }}
    >
      <div className="mb-4 flex items-center gap-2">
        <span className="relative">
          <select
            aria-label={t("month")}
            data-native-picker
            value={view.month}
            onChange={(event) => setView((current) => ({ ...current, month: Number(event.target.value) }))}
            className={`${select} w-[115px]`}
          >
            {MONTHS.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
          <SelectPopup />
          <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2" />
        </span>
        <span className="relative">
          <select
            aria-label={t("year")}
            data-native-picker
            value={view.year}
            onChange={(event) => setView((current) => ({ ...current, year: Number(event.target.value) }))}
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
          <SelectPopup />
          <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2" />
        </span>
        <button
          type="button"
          disabled={tooEarly(today)}
          className="ml-auto rounded px-1 text-sm text-[#2F80ED] hover:underline focus-visible:outline-2 focus-visible:outline-gms-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:no-underline"
          onClick={() => onPick(today)}
        >
          {t("today")}
        </button>
      </div>
      <div className="mb-6 grid grid-cols-7 text-center text-xs leading-5 font-medium text-[#637381]">
        {WEEKDAYS.map((day, index) => (
          <span key={index}>{day}</span>
        ))}
      </div>
      {/* 36 px days, 22 between weeks: a five-week month is 420 px high like the Figma frame. */}
      <div className="grid grid-cols-7 gap-y-[22px]">
        {weekGrid(view.year, view.month).map((cell) => {
          const role = dayRole(cell.iso, from, to);
          const disabled = tooEarly(cell.iso);
          const look = dayClasses(role, cell, cell.iso === today, disabled);
          return (
            <button
              key={cell.iso}
              type="button"
              aria-label={dmy(cell.iso)}
              aria-pressed={role !== null && role !== "middle"}
              disabled={disabled}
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
