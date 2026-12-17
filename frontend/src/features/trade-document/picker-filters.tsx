"use client";

import { Barcode, Check, ChevronDown, ChevronRight, Gem, Hash, ListFilter, MapPin, Palette, Sparkles, X, type LucideIcon } from "lucide-react";
import { createElement, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { focusRing } from "@/components/ui/button";
import { cx } from "@/features/quotation/components/ui";

/** One filter of a picker modal: the label and how to read the value from a row. */
export type PickerFilterDef<T> = { key: string; label: string; value: (row: T) => string | null | undefined };

type StoneFields = { stoneCode: string | null | undefined; location: string | null | undefined; stone: string | null | undefined; color: string | null | undefined; clarity: string | null | undefined };

/**
 * Owner 2026-12-16: picker modals filter by Stone code · Location · Stone · Color · Clarity.
 * `read` maps a row to those fields (rows keep them in different places).
 */
export function stoneFilterDefs<T>(read: (row: T) => StoneFields): PickerFilterDef<T>[] {
  return [
    { key: "stoneCode", label: "Stone code", value: (row) => read(row).stoneCode },
    { key: "location", label: "Location", value: (row) => read(row).location },
    { key: "stone", label: "Stone", value: (row) => read(row).stone },
    { key: "color", label: "Color", value: (row) => read(row).color },
    { key: "clarity", label: "Clarity", value: (row) => read(row).clarity },
  ];
}

/** Field icons of the Add Filter menu and the filter chips. */
const ICONS: Record<string, LucideIcon> = { stoneCode: Barcode, location: MapPin, stone: Gem, color: Palette, clarity: Sparkles, stockId: Hash };
function FieldIcon({ field }: { field: string }) {
  const props = { "aria-hidden": true, className: "size-4 shrink-0 text-gms-text-muted" } as const;
  const icon = ICONS[field] ?? ListFilter;
  return createElement(icon, props);
}

const clean = (value: string | null | undefined) => (value ?? "").trim();

/** Rows matching every filter that has values picked (values of one filter are OR-ed). */
export function filterPickerRows<T>(rows: readonly T[], defs: readonly PickerFilterDef<T>[], picked: Readonly<Record<string, readonly string[]>>): T[] {
  return rows.filter((row) => defs.every((def) => !picked[def.key]?.length || picked[def.key]!.includes(clean(def.value(row)))));
}

/** The distinct non-empty values of one filter, sorted. */
export function pickerFilterOptions<T>(rows: readonly T[], def: PickerFilterDef<T>): string[] {
  return [...new Set(rows.map((row) => clean(def.value(row))).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Text of a chip's value part: the value itself when one is picked, else "n selected". */
export function chipValueText(selected: readonly string[]) {
  return selected.length === 1 ? selected[0]! : `${selected.length} selected`;
}

/** The toolbar's filter parts: the icon button (right end of the toolbar) and the active chips (row under the search). */
export type PickerFilterSlot = { button: ReactNode; chips: ReactNode; /** Filters with values picked. */ active: number; /** Removes every filter. */ clear: () => void };

/** Filter state over the loaded rows: the filtered rows and the toolbar's filter button + chips. */
export function usePickerFilters<T>(rows: readonly T[], defs: readonly PickerFilterDef<T>[]): { rows: T[]; filter: PickerFilterSlot } {
  const [picked, setPicked] = useState<Record<string, readonly string[]>>({});
  const filtered = useMemo(() => filterPickerRows(rows, defs, picked), [rows, defs, picked]);
  const fields = defs.map((def) => ({ key: def.key, label: def.label, options: pickerFilterOptions(rows, def) }));
  const onChange = (key: string, values: string[]) => setPicked((current) => ({ ...current, [key]: values }));
  const anyActive = fields.some((field) => picked[field.key]?.length);
  return {
    rows: filtered,
    filter: {
      button: <AddFilterMenu fields={fields} picked={picked} onChange={onChange} />,
      chips: anyActive ? <PickerFilterChips fields={fields} picked={picked} onChange={onChange} /> : null,
      active: activeFilterCount(fields, picked),
      clear: () => setPicked({}),
    },
  };
}

export type PickerFilterField = { key: string; label: string; options: readonly string[] };

/** Closes a popover on an outside press; Escape is handled by the popover itself so the modal stays open. */
function useOutside(open: boolean, close: () => void) {
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) closeRef.current();
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);
  return box;
}

const escape = (open: boolean, close: () => void) => (event: KeyboardEvent) => {
  if (event.key === "Escape" && open) {
    event.stopPropagation();
    close();
  }
};

const popover = "rounded-gms-md border border-gms-border bg-white p-1 text-sm text-[#1C252E] shadow-[0_12px_32px_rgba(28,37,46,0.16)]";
const menuRow = cx("flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-[#F3F4F5]", focusRing);

type FilterProps = { fields: readonly PickerFilterField[]; picked: Readonly<Record<string, readonly string[]>>; onChange: (key: string, values: string[]) => void };

/** Number of filters with values picked (the icon button's badge). */
export function activeFilterCount(fields: readonly { key: string }[], picked: Readonly<Record<string, readonly string[]>>) {
  return fields.filter((field) => picked[field.key]?.length).length;
}

/**
 * Owner 2026-12-16 (reui filters reference): each active filter is a chip — field · "is any of" · values · ✕ — whose value
 * part reopens the values. The chips sit on their own row under the search box.
 */
export function PickerFilterChips({ fields, picked, onChange }: FilterProps) {
  const active = fields.filter((field) => picked[field.key]?.length);
  return (
    <div className="flex flex-wrap items-center gap-2" data-picker-filters="">
      {active.map((field) => (
        <FilterChip key={field.key} field={field} selected={picked[field.key] ?? []} onChange={(values) => onChange(field.key, values)} />
      ))}
    </div>
  );
}

/**
 * Owner 2026-12-16: an icon-only filter button at the right end of the toolbar. It opens the field list ("Filter…" narrows
 * it); a field opens its values beside it. While filters are on, the button turns primary with a count badge.
 */
export function AddFilterMenu({ fields, picked, onChange }: FilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [field, setField] = useState<string | null>(null);
  const [flip, setFlip] = useState(false);
  const close = () => {
    setOpen(false);
    setField(null);
    setQuery("");
  };
  const box = useOutside(open, close);
  const menu = useRef<HTMLDivElement>(null);
  const shown = fields.filter((entry) => entry.label.toLowerCase().includes(query.trim().toLowerCase()));
  const current = fields.find((entry) => entry.key === field);
  const count = activeFilterCount(fields, picked);
  // The values open on the right, or on the left when the modal has no room there.
  const openField = (key: string) => {
    const rect = menu.current?.getBoundingClientRect();
    const edge = menu.current?.closest("[role=dialog]")?.getBoundingClientRect().right ?? window.innerWidth;
    setFlip(!!rect && rect.right + 232 > edge);
    setField(key);
  };
  return (
    <div ref={box} className="relative" onKeyDown={escape(open, close)}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={count ? `Filter, ${count} active` : "Add filter"}
        title={count ? `Filter (${count} active)` : "Add filter"}
        data-active={count ? "" : undefined}
        onClick={() => (open ? close() : setOpen(true))}
        className={cx(
          "relative inline-flex size-9 items-center justify-center rounded-gms-md border bg-white",
          count ? "border-gms-primary bg-[#E3F0F0] text-gms-primary" : "border-gms-border text-[#1C252E] hover:bg-[#F9FAFA]",
          focusRing,
        )}
      >
        <ListFilter aria-hidden className="size-4" />
        {count > 0 && (
          <span aria-hidden className="absolute -top-2.5 -right-2.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gms-primary px-1.5 text-xs leading-none font-semibold text-white tabular-nums ring-2 ring-white [text-box:trim-both_cap_alphabetic]">
            {count}
          </span>
        )}
      </button>
      {open && (
        <div ref={menu} role="menu" aria-label="Add filter" className={cx("absolute top-full right-0 z-30 mt-1 w-56", popover)}>
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter..."
            aria-label="Find a filter"
            className="mb-1 h-8 w-full border-b border-gms-border px-2 outline-none placeholder:text-gms-text-subtle"
          />
          {shown.length === 0 && <p className="px-2 py-1.5 text-gms-text-muted">No filters</p>}
          {shown.map((entry) => {
            const count = picked[entry.key]?.length ?? 0;
            return (
              <div key={entry.key} className="relative" onMouseEnter={() => openField(entry.key)}>
                <button
                  type="button"
                  role="menuitem"
                  aria-haspopup="listbox"
                  aria-expanded={field === entry.key}
                  onClick={() => openField(entry.key)}
                  onKeyDown={(event) => event.key === "ArrowRight" && openField(entry.key)}
                  className={cx(menuRow, field === entry.key && "bg-[#F3F4F5]")}
                >
                  <FieldIcon field={entry.key} />
                  <span className="flex-1 truncate">{entry.label}</span>
                  {count > 0 && <span className="text-xs text-gms-primary">{count}</span>}
                  <ChevronRight aria-hidden className="size-4 shrink-0 text-gms-text-muted" />
                </button>
                {current && field === entry.key && (
                  <div className={cx("absolute -top-1 z-40 w-56", flip ? "right-full mr-2" : "left-full ml-2")}>
                    <ValueList field={current} selected={picked[current.key] ?? []} onChange={(values) => onChange(current.key, values)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Values of one field with a tick on each picked one; Clear empties the filter. */
function ValueList({ field, selected, onChange }: { field: PickerFilterField; selected: readonly string[]; onChange: (values: string[]) => void }) {
  const toggle = (value: string) => onChange(selected.includes(value) ? selected.filter((entry) => entry !== value) : [...selected, value]);
  return (
    <div role="listbox" aria-multiselectable="true" aria-label={field.label} className={popover}>
      <div className="flex items-center justify-between px-2 py-1 text-xs text-gms-text-muted">
        <span>{field.label}</span>
        <button type="button" disabled={!selected.length} onClick={() => onChange([])} className="font-medium text-gms-primary disabled:opacity-40">
          Clear
        </button>
      </div>
      <div className="max-h-64 overflow-auto">
        {field.options.length === 0 ? (
          <p className="px-2 py-1.5 text-gms-text-muted">No values</p>
        ) : (
          field.options.map((value) => {
            const on = selected.includes(value);
            return (
              <button key={value} type="button" role="option" aria-selected={on} onClick={() => toggle(value)} className={menuRow}>
                <span className={cx("flex size-4 shrink-0 items-center justify-center rounded border", on ? "border-gms-primary bg-gms-primary text-white" : "border-[#C3CCCC]")}>
                  {on && <Check aria-hidden className="size-3" strokeWidth={3} />}
                </span>
                <span className="truncate">{value}</span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

/** An active filter: [icon Field | is any of | values ▾ | ✕]. */
export function FilterChip({ field, selected, onChange }: { field: PickerFilterField; selected: readonly string[]; onChange: (values: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useOutside(open, () => setOpen(false));
  const part = "flex h-full items-center gap-1.5 px-2.5";
  return (
    <div ref={box} className="relative" onKeyDown={escape(open, () => setOpen(false))}>
      <div className="flex h-9 items-center divide-x divide-gms-border rounded-gms-md border border-gms-border bg-white text-sm">
        <span className={cx(part, "font-medium text-[#1C252E]")}>
          <FieldIcon field={field.key} />
          {field.label}
        </span>
        <span className={cx(part, "text-gms-text-muted")}>{selected.length === 1 ? "is" : "is any of"}</span>
        <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={cx(part, "max-w-[180px] font-medium text-gms-primary hover:bg-[#F9FAFA]", focusRing)}>
          <span className="truncate">{chipValueText(selected)}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0" />
        </button>
        <button type="button" aria-label={`Remove ${field.label} filter`} onClick={() => onChange([])} className={cx("flex h-full items-center rounded-r-gms-md px-2 text-gms-text-muted hover:bg-[#F9FAFA] hover:text-[#1C252E]", focusRing)}>
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {open && (
        <div className="absolute top-full right-0 z-30 mt-1 w-56">
          <ValueList field={field} selected={selected} onChange={onChange} />
        </div>
      )}
    </div>
  );
}
