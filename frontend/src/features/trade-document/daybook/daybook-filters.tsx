"use client";

import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { DateInput } from "@/components/ui/date-input";
import {
  ALL_PARTIES_LABEL,
  CHIP_DOT,
  CHIP_LABEL,
  chipCount,
  rangeError,
  rangeShortLabel,
  SORT_OPTIONS,
  visibleChips,
  type ChipKey,
  type DaybookCounts,
  type PartyOption,
} from "./model";
import type { DaybookController } from "./use-daybook";

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

/**
 * A filter dropdown of the Daybook (ui-spec "Filter row"): a 32 px button and a listbox. Arrow keys move, Enter picks,
 * Esc closes the list only (the panel's Esc does not fire). `searchable` adds a type-to-filter box (Party).
 */
export function FilterDropdown<T extends string>({
  label,
  value,
  options,
  onChange,
  searchable,
  className,
}: {
  /** Accessible name ("Period", "Party", "Sort"). */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  searchable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const needle = query.trim().toLowerCase();
  const shown = needle ? options.filter((option, index) => index === 0 || option.label.toLowerCase().includes(needle)) : options;
  const selected = options.find((option) => option.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    if (searchable) searchRef.current?.focus();
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, searchable]);

  const openList = () => {
    setQuery("");
    setActive(Math.max(0, options.findIndex((option) => option.value === value)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const choose = (option: { value: T } | undefined) => {
    if (option) onChange(option.value);
    close();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return openList();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) => (index + step + shown.length) % Math.max(1, shown.length));
      return;
    }
    if (event.key === "Enter" && open) {
      event.preventDefault();
      choose(shown[active]);
    }
  };

  return (
    <div ref={rootRef} className={cx("relative min-w-0", className)} onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${label}: ${selected?.label ?? ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? setOpen(false) : openList())}
        className="flex h-8 w-full items-center justify-between gap-1 rounded-lg border border-[#E3E6EA] bg-white px-3 text-sm text-[#1C252E] hover:bg-[#F6F7F8]"
      >
        <span className="truncate">{selected?.label}</span>
        <ChevronDown aria-hidden className={cx("size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-40 mt-1 min-w-full rounded-lg border border-[#E3E6EA] bg-white py-1 shadow-lg">
          {searchable && (
            <input
              ref={searchRef}
              type="search"
              aria-label={`Search ${label.toLowerCase()}`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              placeholder="Search"
              className="mx-2 mb-1 h-8 w-[calc(100%-1rem)] rounded-md border border-[#E3E6EA] px-2 text-sm outline-none focus:border-[#0E5E63]"
            />
          )}
          <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto">
            {shown.map((option, index) => (
              <li
                key={option.value}
                role="option"
                aria-selected={option.value === value}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
                className={cx(
                  "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm whitespace-nowrap text-[#1C252E]",
                  index === active && "bg-[#F6F7F8]",
                  option.value === value && "font-medium",
                )}
              >
                <span className="truncate">{option.label}</span>
                {option.value === value && <Check aria-hidden className="size-4 shrink-0 text-[#0E5E63]" />}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const ALL = "__all__";

const dateField =
  "flex h-9 items-center rounded-lg border border-[#E3E6EA] bg-white pl-3 focus-within:border-[#1C252E] has-[[aria-invalid=true]]:border-[#DF1016]";

/**
 * Doc date range (owner 2026-12-07): a small button in the old "This month" place, as wide as a dropdown; it opens a
 * popover with Start and End (calendar on each, dd/mm/yyyy typing) and Clear. Empty = all dates. A range the backend
 * would refuse (start after end, over 366 days) stays in the boxes, turns red with a message and is not sent.
 */
export function DateRangeFilter({ from, to, onChange, className }: { from: string; to: string; onChange: (range: { from: string; to: string }) => void; className?: string }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ from, to });
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const errorId = useId();
  const error = rangeError(draft.from, draft.to);
  const label = rangeShortLabel(from, to);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const change = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (!rangeError(next.from, next.to)) onChange(next);
  };
  const toggle = () => {
    if (!open) setDraft({ from, to });
    setOpen(!open);
  };

  return (
    <div
      ref={rootRef}
      className={cx("relative min-w-0", className)}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Doc date: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggle}
        className="flex h-8 w-full items-center justify-between gap-1 rounded-lg border border-[#E3E6EA] bg-white px-3 text-sm text-[#1C252E] hover:bg-[#F6F7F8]"
      >
        <span className="truncate">{label}</span>
        <ChevronDown aria-hidden className={cx("size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div id={panelId} role="dialog" aria-label="Doc date range" className="absolute top-full left-0 z-40 mt-1 w-[248px] rounded-lg border border-[#E3E6EA] bg-white p-3 shadow-lg">
          <div className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
            <label className="text-xs leading-4 font-medium text-[#1C252E]">
              Start
              <DateInput aria-label="Doc date from" value={draft.from} onChange={(value) => change({ from: value })} wrapperClassName={cx(dateField, "mt-1")} className="h-9 w-full bg-transparent text-sm text-[#1C252E] outline-none" aria-invalid={error ? true : undefined} icon={<CalendarDays aria-hidden className="size-4" />} />
            </label>
            <label className="text-xs leading-4 font-medium text-[#1C252E]">
              End
              <DateInput aria-label="Doc date to" value={draft.to} onChange={(value) => change({ to: value })} wrapperClassName={cx(dateField, "mt-1")} className="h-9 w-full bg-transparent text-sm text-[#1C252E] outline-none" aria-invalid={error ? true : undefined} icon={<CalendarDays aria-hidden className="size-4" />} />
            </label>
            {error && (
              <p id={errorId} role="alert" className="text-xs leading-4 text-[#DF1016]">
                {error}
              </p>
            )}
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              disabled={!draft.from && !draft.to}
              onClick={() => change({ from: "", to: "" })}
              className="h-8 rounded-lg px-2 text-sm text-[#1C252E] hover:bg-[#F6F7F8] disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Doc date range (compact, owner 2026-12-07) · Party (per document, hidden without one) · Sort (S-01…S-03). Changes apply at once. */
export function DaybookFilterRow({ daybook, partyOptions }: { daybook: DaybookController; partyOptions: readonly PartyOption[] }) {
  const { filters, setFilters, config } = daybook;
  const kind = config.partyKind;
  return (
    <div className="px-5 pb-3">
      <div className="flex items-center gap-2">
        <DateRangeFilter from={filters.from} to={filters.to} onChange={(range) => setFilters(range)} className="w-[124px] shrink-0" />
      {kind && (
        <FilterDropdown
          label="Party"
          searchable
          value={filters.partyId ?? ALL}
          options={[{ value: ALL, label: ALL_PARTIES_LABEL[kind] }, ...partyOptions]}
          onChange={(value) => setFilters({ partyId: value === ALL ? null : value })}
          className="flex-1"
        />
      )}
      <FilterDropdown label="Sort" value={filters.sort} options={SORT_OPTIONS} onChange={(sort) => setFilters({ sort })} className="w-[96px] shrink-0" />
      </div>
    </div>
  );
}

/** Status toggle chips with backend counts (S-04); off = grey dot, grey struck-through text. */
export function StatusChips({ daybook, counts }: { daybook: DaybookController; counts: DaybookCounts | undefined }) {
  const { filters, setFilters, requireApproval } = daybook;
  const toggle = (chip: ChipKey) =>
    setFilters({ off: filters.off.includes(chip) ? filters.off.filter((key) => key !== chip) : [...filters.off, chip] });
  return (
    <div role="group" aria-label="Status filter" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[#E3E6EA] px-5 pb-3">
      {visibleChips(counts, requireApproval).map((chip) => {
        const on = !filters.off.includes(chip);
        const n = chipCount(chip, counts, requireApproval);
        return (
          <button
            key={chip}
            type="button"
            aria-pressed={on}
            aria-label={`${CHIP_LABEL[chip]}, ${n === 1 ? "1 document" : `${n} documents`}`}
            onClick={() => toggle(chip)}
            className={cx("inline-flex items-center gap-1.5 rounded text-[13px]", on ? "text-[#1C252E]" : "text-[#A9B1B9] line-through")}
          >
            <span aria-hidden className={cx("size-2 shrink-0 rounded-full", on ? CHIP_DOT[chip] : "bg-[#A9B1B9]")} />
            {CHIP_LABEL[chip]}
            {n > 0 && ` ${n}`}
          </button>
        );
      })}
    </div>
  );
}
