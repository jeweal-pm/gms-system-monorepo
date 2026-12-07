"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  ALL_PARTIES_LABEL,
  CHIP_DOT,
  CHIP_LABEL,
  chipCount,
  PERIOD_OPTIONS,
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

/** Period · Party (per document, hidden without one) · Sort (S-01…S-03). Changes apply at once. */
export function DaybookFilterRow({ daybook, partyOptions }: { daybook: DaybookController; partyOptions: readonly PartyOption[] }) {
  const { filters, setFilters, config } = daybook;
  const kind = config.partyKind;
  return (
    <div className="flex items-center gap-2 px-5 pb-3">
      <FilterDropdown label="Period" value={filters.period} options={PERIOD_OPTIONS} onChange={(period) => setFilters({ period })} className="w-[112px] shrink-0" />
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
