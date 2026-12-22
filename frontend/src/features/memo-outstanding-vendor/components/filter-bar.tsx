"use client";

import { Check, ChevronDown, Columns3, Printer, RotateCw, Search } from "lucide-react";
import { Fragment, useCallback, useRef, useState, type ReactNode, type RefObject } from "react";
import { cx, focusRing, IconButton } from "@/components/ui/button";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { ExcelIcon, PartyIcon, SubtasksIcon } from "@/components/ui/report-icons";
import { dateRangeProblem, SEARCH_MAX, VENDOR_FILTER_MAX, type SubtaskMode, type VendorOption } from "../model";
import { useReportSpec } from "./report-context";
import { useDocText } from "@/i18n/doc-text";
import { trapTab, useDismiss } from "./parts";

/** export-print FE-EP-010 (S-08, S-11): Excel shows with the leaf's EXCEL grant and downloads the .xlsx directly. */
export type ExcelAction = { onExcel: () => void; busy?: boolean; disabled?: boolean };

type VendorFilterProps = { vendors: readonly VendorOption[] | undefined; loading: boolean; selected: readonly string[]; onChange: (ids: string[]) => void };

/** Vendor multi-select popover (D 02): checkboxes by name and a "Clear" link. */
export function VendorFilter({ vendors, loading, selected, onChange }: VendorFilterProps) {
  const party = useReportSpec().party;
  const tx = useDocText();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, box, trigger, close);
  const toggle = (id: string, checked: boolean) => {
    const next = checked ? [...selected, id] : selected.filter((entry) => entry !== id);
    onChange(next.slice(0, VENDOR_FILTER_MAX));
  };
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={tx(`Select a ${party.toLowerCase()} to filter the results.`)}
        onClick={() => setOpen((current) => !current)}
        // Owner Figma 2026-12-03: people icon; with a selection the button is tinted and reads "Vendor 2" (no chevron).
        className={cx("inline-flex h-9 items-center gap-2 rounded-gms-md border px-2 text-gms-body", selected.length ? "border-transparent bg-[#E3F0F0] font-medium text-gms-primary" : open ? "border-[#1C252E] bg-gms-surface text-gms-text" : "border-gms-border bg-gms-surface text-gms-text", focusRing)}
      >
        <PartyIcon />
        {selected.length ? `${tx(party)} ${selected.length}` : tx(party)}
        {!selected.length && <ChevronDown size={16} aria-hidden />}
      </button>
      {open && (
        <div
          ref={box}
          role="dialog"
          aria-label={tx(`Filter by ${party.toLowerCase()}`)}
          onKeyDown={(event) => trapTab(event, box.current)}
          className="absolute top-full left-0 z-40 mt-1 w-[240px] rounded-gms-md border border-gms-border bg-gms-surface py-2 shadow-lg"
        >
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-gms-label text-gms-text-secondary">{tx(party)}</span>
            <button type="button" className={cx("rounded px-1 text-gms-label font-medium text-gms-primary disabled:opacity-40", focusRing)} disabled={selected.length === 0} onClick={() => onChange([])}>
              {tx("Clear")}
            </button>
          </div>
          <ul className="max-h-[260px] overflow-y-auto">
            {loading && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">{tx("Loading…")}</li>}
            {!loading && (vendors?.length ?? 0) === 0 && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">{tx(`No ${party.toLowerCase()}s`)}</li>}
            {vendors?.map((vendor) => {
              const checked = selected.includes(vendor.id);
              return (
                <li key={vendor.id}>
                  <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-gms-body hover:bg-gms-surface-sunken">
                    <span className="min-w-0 truncate" title={vendor.name}>{vendor.name}</span>
                    <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        // The first box takes focus when the popover opens.
                        autoFocus={vendor.id === vendors[0]?.id}
                        onChange={(event) => toggle(vendor.id, event.target.checked)}
                        className={cx("h-4 w-4 appearance-none rounded-gms-sm border", checked ? "border-gms-primary bg-gms-primary" : "border-gms-border bg-gms-surface", focusRing)}
                      />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

type FiltersProps = {
  query: string;
  onQuery: (value: string) => void;
  vendors: VendorFilterProps;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
};

/** Search "Search Doc No. / Vendor", Vendor popover, Doc Date range Start → Due (Q-MOV-03). */
export function Filters({ query, onQuery, vendors, from, to, onFrom, onTo }: FiltersProps) {
  const tx = useDocText();
  const searchLabel = tx(`Search Doc No. / ${useReportSpec().party}`);
  const problem = dateRangeProblem(from, to);
  return (
    <div className="flex flex-wrap items-start gap-2">
      <label className="relative block w-full sm:w-[260px]">
        <span className="sr-only">{searchLabel}</span>
        <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gms-text-secondary" aria-hidden />
        <input
          type="search"
          value={query}
          maxLength={SEARCH_MAX}
          placeholder={searchLabel}
          onChange={(event) => onQuery(event.target.value)}
          className={cx("h-9 w-full rounded-gms-md border border-gms-border bg-gms-surface pr-3 pl-9 text-gms-body", focusRing)}
        />
      </label>
      <VendorFilter {...vendors} />
      <div>
        <ReportDateRange label="Doc date range" fromLabel="Doc date from" toLabel="Doc date to" from={from} to={to} onFrom={onFrom} onTo={onTo} invalid={Boolean(problem)} />
        {problem && <p role="alert" className="mt-1 text-gms-label text-gms-danger">{tx(problem)}</p>}
      </div>
    </div>
  );
}

type SubtasksMenuProps = { mode: SubtaskMode; onMode: (mode: SubtaskMode) => void };

/** Show subtasks (D 03): Collapsed (default) / Expanded, kept per browser. */
export function SubtasksMenu({ mode, onMode }: SubtasksMenuProps) {
  const [open, setOpen] = useState(false);
  const tx = useDocText();
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, box, trigger, close);
  const choose = (next: SubtaskMode) => {
    onMode(next);
    setOpen(false);
    trigger.current?.focus();
  };
  const item = (value: SubtaskMode, label: string, hint?: string) => (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={mode === value}
      autoFocus={mode === value}
      onClick={() => choose(value)}
      className={cx("flex w-full items-center justify-between gap-6 rounded-gms-sm px-3 py-2 text-left text-gms-body", mode === value ? "bg-gms-surface-sunken" : "hover:bg-gms-surface-sunken", focusRing)}
    >
      <span>
        {tx(label)} {hint && <span className="text-gms-label text-gms-text-secondary">{tx(hint)}</span>}
      </span>
      {mode === value && <Check size={16} className="text-gms-primary" aria-hidden />}
    </button>
  );
  return (
    <div className="relative">
      <IconButton ref={trigger} label="Show subtasks" aria-haspopup="menu" aria-expanded={open} title={tx("Display subtasks under each task.")} onClick={() => setOpen((current) => !current)}>
        <SubtasksIcon />
      </IconButton>
      {open && (
        <div
          ref={box}
          role="menu"
          aria-label={tx("Show subtasks")}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const items = Array.from(box.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? []);
              const index = items.indexOf(document.activeElement as HTMLElement);
              items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
            }
            if (event.key === "Tab") close();
          }}
          className="absolute top-full right-0 z-40 mt-1 w-[200px] rounded-gms-md border border-gms-border bg-gms-surface p-1.5 shadow-lg"
        >
          <p className="px-3 py-1 text-gms-label text-gms-text-secondary">{tx("Show subtasks")}</p>
          {item("collapsed", "Collapsed", "(default)")}
          {item("expanded", "Expanded")}
        </div>
      )}
    </div>
  );
}

type ToolbarProps = {
  mode: SubtaskMode;
  onMode: (mode: SubtaskMode) => void;
  customizeRef: RefObject<HTMLButtonElement | null>;
  customizeOpen: boolean;
  onCustomize: () => void;
  canPrint: boolean;
  printDisabled: boolean;
  onPrint: () => void;
  /** Present with the EXCEL grant. */
  excel?: ExcelAction;
  refreshing: boolean;
  onRefresh: () => void;
};

/**
 * Owner 2026-12-15: report actions sit in groups — Show subtasks + Customize view | Print + Excel | Refresh — with a 1 px
 * divider between every group present (a group missing for lack of a grant takes its divider with it).
 */
export function ToolGroups({ groups }: { groups: readonly ReactNode[] }) {
  const shown = groups.filter(Boolean);
  return (
    <div className="flex items-center gap-1">
      {shown.map((group, index) => (
        <Fragment key={index}>
          {index > 0 && <span aria-hidden data-tool-divider="" className="mx-1 h-5 w-px bg-gms-border" />}
          {group}
        </Fragment>
      ))}
    </div>
  );
}

/** Right-side toolbar: Show subtasks + Customize view | Print (PRINT only) + Excel (EXCEL only) | Refresh. */
export function Toolbar({ mode, onMode, customizeRef, customizeOpen, onCustomize, canPrint, printDisabled, onPrint, excel, refreshing, onRefresh }: ToolbarProps) {
  return (
    <ToolGroups
      groups={[
        // Owner design 2026-12-15: Show subtasks and Customize view are one group (no divider between them).
        <div key="view" className="flex items-center gap-1">
          <SubtasksMenu mode={mode} onMode={onMode} />
          <IconButton ref={customizeRef} label="Customize view" aria-expanded={customizeOpen} onClick={onCustomize}>
            <Columns3 size={18} strokeWidth={1} absoluteStrokeWidth aria-hidden />
          </IconButton>
        </div>,
        (canPrint || excel) && <div key="output" className="flex items-center gap-1"><PrintExcel canPrint={canPrint} printDisabled={printDisabled} onPrint={onPrint} printLabel="Print current page" excel={excel} /></div>,
        <IconButton key="refresh" label="Refresh" onClick={onRefresh} aria-busy={refreshing || undefined}>
          <RotateCw size={18} strokeWidth={1} absoluteStrokeWidth className={cx(refreshing && "animate-spin")} aria-hidden />
        </IconButton>,
      ]}
    />
  );
}

/** Print is hidden without PRINT and Excel without EXCEL (ui-spec S-08); Print opens Export / Print (S-01). */
export function PrintExcel({ canPrint, printDisabled, onPrint, printLabel, excel }: { canPrint: boolean; printDisabled: boolean; onPrint: () => void; printLabel: string; excel?: ExcelAction }) {
  return (
    <>
      {canPrint && (
        <IconButton label={printLabel} onClick={onPrint} disabled={printDisabled}>
          <Printer size={18} strokeWidth={1} absoluteStrokeWidth aria-hidden />
        </IconButton>
      )}
      {excel && (
        <IconButton label="Export to Excel" onClick={excel.onExcel} disabled={excel.disabled || excel.busy} aria-busy={excel.busy || undefined}>
          <ExcelIcon />
        </IconButton>
      )}
    </>
  );
}
