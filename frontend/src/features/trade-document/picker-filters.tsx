"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cx } from "@/features/quotation/components/ui";

/** One filter dropdown of a picker modal: the label and how to read the value from a row. */
export type PickerFilterDef<T> = { key: string; label: string; value: (row: T) => string | null | undefined };

type StoneFields = { stoneCode: string | null | undefined; location: string | null | undefined; stone: string | null | undefined; color: string | null | undefined; clarity: string | null | undefined };

/**
 * Owner 2026-12-16: picker modals have Stone code · Location · Stone · Color · Clarity dropdowns on the left of the toolbar.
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

const clean = (value: string | null | undefined) => (value ?? "").trim();

/** Rows matching every filter that has values picked (values of one filter are OR-ed). */
export function filterPickerRows<T>(rows: readonly T[], defs: readonly PickerFilterDef<T>[], picked: Readonly<Record<string, readonly string[]>>): T[] {
  return rows.filter((row) => defs.every((def) => !picked[def.key]?.length || picked[def.key]!.includes(clean(def.value(row)))));
}

/** The distinct non-empty values of one filter, sorted. */
export function pickerFilterOptions<T>(rows: readonly T[], def: PickerFilterDef<T>): string[] {
  return [...new Set(rows.map((row) => clean(def.value(row))).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Filter state over the loaded rows: the filtered rows and the dropdowns for the toolbar's leading slot. */
export function usePickerFilters<T>(rows: readonly T[], defs: readonly PickerFilterDef<T>[]): { rows: T[]; lead: ReactNode } {
  const [picked, setPicked] = useState<Record<string, readonly string[]>>({});
  const filtered = useMemo(() => filterPickerRows(rows, defs, picked), [rows, defs, picked]);
  const lead = (
    <div className="flex flex-wrap items-center gap-2" data-picker-filters="">
      {defs.map((def) => (
        <PickerFilterMenu
          key={def.key}
          label={def.label}
          options={pickerFilterOptions(rows, def)}
          selected={picked[def.key] ?? []}
          onChange={(values) => setPicked((current) => ({ ...current, [def.key]: values }))}
        />
      ))}
    </div>
  );
  return { rows: filtered, lead };
}

/** A multi-select dropdown: label + chevron; ticked values show as "Label · n". */
export function PickerFilterMenu({ label, options, selected, onChange }: { label: string; options: readonly string[]; selected: readonly string[]; onChange: (values: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);
  const toggle = (value: string) => onChange(selected.includes(value) ? selected.filter((entry) => entry !== value) : [...selected, value]);
  const active = selected.length > 0;
  return (
    <div
      ref={box}
      className="relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "inline-flex h-9 items-center gap-2 rounded-gms-md border bg-white px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary",
          active ? "border-gms-primary text-gms-primary" : "border-gms-border text-[#1C252E]",
        )}
      >
        {active ? `${label} · ${selected.length}` : label}
        <ChevronDown aria-hidden className="size-4" />
      </button>
      {open && (
        <div role="listbox" aria-multiselectable="true" aria-label={label} className="absolute left-0 top-full z-30 mt-1 w-56 rounded-gms-md border border-gms-border bg-white py-1 shadow-lg">
          <div className="flex items-center justify-between px-3 py-1.5 text-xs text-gms-text-muted">
            <span>{label}</span>
            <button type="button" disabled={!active} onClick={() => onChange([])} className="font-medium text-gms-primary disabled:opacity-40">
              Clear
            </button>
          </div>
          <div className="max-h-64 overflow-auto">
            {options.length === 0 ? (
              <p className="px-3 py-2 text-sm text-gms-text-muted">No values</p>
            ) : (
              options.map((value) => (
                <label key={value} role="option" aria-selected={selected.includes(value)} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-[#F3F4F5]">
                  <input type="checkbox" checked={selected.includes(value)} onChange={() => toggle(value)} className="size-4 accent-gms-primary" />
                  <span className="truncate">{value}</span>
                </label>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
