"use client";

import { MessageSquare, Search, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { SortIcon } from "@/components/ui/sort-icon";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { Button, cx, IconButton } from "@/features/quotation/components/ui";
import { useDocText } from "@/i18n/doc-text";
import { headCase } from "./table-row";
import { ItemSelectionBar } from "./item-selection-bar";
import { useHeadBand } from "./use-head-band";
import type { PickerFilterSlot } from "./picker-filters";

/**
 * Shared look of every item-picker dialog (owner 2026-11-20, designs 135–148 on the table design system 136): the
 * 1632 × 1000 dialog with its title and ✕, the toolbar (search, Start → Due), the bordered table area that fills the
 * dialog, the grey two-line header with sort glyphs, 56 px top-aligned rows with Default / Hover / Checked states,
 * column-group tints, the lot chip, the note line and the Cancel / OK footer. Pure presentation: each picker keeps its
 * own data, filters and selection.
 */

// ---- classes ----

/** Cell padding: 8 px top / bottom, so a 2-line cell is 56 px and a 3-line cell about 77 px (design 136 §4). */
export const pickerCell = "px-3 py-2 align-middle";
export const pickerSub = "mt-1 text-xs leading-4 text-gms-text-secondary";
export const pickerCheckCell = "w-14 px-4 py-2 align-middle leading-none";
export const pickerIndexCell = "w-8 py-2 align-middle text-gms-text-muted";
export const pickerCheckbox = "size-5 accent-gms-primary-strong";

/** Row states (design 136 §1): white, hover #F6FAFA, ticked #E5F3F2 — a teal layer (.gms-tint) over every cell's colour. */
export function pickerRowClass(checked: boolean) {
  return cx("gms-tint cursor-pointer border-b border-gms-border bg-white", checked && "gms-tint-on");
}

/** Sold rows: 3 px red left accent (DV-10). */
export const pickerMarkedCell = "shadow-[inset_3px_0_0_#DF1016]";

export type PickerGroupTone = "orange" | "green" | "red" | "purple" | "blue";
/** Column-group tints (design 136 §2): group header 30 %, sub-header 18 %, cells 8 %. */
export const pickerGroupTone: Record<PickerGroupTone, { head: string; sub: string; cell: string }> = {
  orange: { head: "bg-gms-group-orange-head", sub: "bg-gms-group-orange-sub", cell: "bg-gms-group-orange-cell" },
  green: { head: "bg-gms-group-green-head", sub: "bg-gms-group-green-sub", cell: "bg-gms-group-green-cell" },
  red: { head: "bg-gms-group-red-head", sub: "bg-gms-group-red-sub", cell: "bg-gms-group-red-cell" },
  // stock-card FE-SC-001: the BALANCE group.
  purple: { head: "bg-gms-group-purple-head", sub: "bg-gms-group-purple-sub", cell: "bg-gms-group-purple-cell" },
  // stock-value FE-SV-001: the "Current value" group.
  blue: { head: "bg-gms-group-blue-head", sub: "bg-gms-group-blue-sub", cell: "bg-gms-group-blue-cell" },
};

/**
 * Owner 2026-12-18: group cells no longer swap to a darker hover colour; the row's .gms-tint layer covers them, so every
 * column changes by the same amount. Kept empty for the tables that still spread it into their cells.
 */
export const pickerGroupHover: Partial<Record<PickerGroupTone, string>> = {};

/** Purple BALANCE cell of a ticked list row: the plain group tint, the row's ticked layer lies over it. */
export const pickerPurpleTicked = "bg-gms-group-purple-cell";

// ---- dialog ----

export function PickerDialog({
  titleId,
  title,
  onClose,
  onBackdrop = onClose,
  dialogRef,
  onKeyDown,
  children,
}: {
  titleId: string;
  title: string;
  onClose: () => void;
  /** Backdrop click; undefined leaves the dialog open (e.g. while a nested dialog owns the screen). */
  onBackdrop?: (() => void) | undefined;
  dialogRef?: Ref<HTMLDivElement>;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  children?: ReactNode;
}) {
  const tx = useDocText();
  return (
    <div className="gms-scrim-in fixed inset-0 z-40 flex items-center justify-center bg-gms-scrim" onClick={onBackdrop}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="gms-modal-in flex h-[min(1000px,calc(var(--app-vh)_-_48px))] w-[min(1632px,calc(var(--app-vw)_-_48px))] flex-col rounded-gms-lg bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex h-[63px] shrink-0 items-center justify-between border-b border-gms-border px-5">
          <h2 id={titleId} className="text-lg font-medium text-[#1C252E]">
            {tx(title)}
          </h2>
          <IconButton label={tx("Close")} onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </header>
        <div className="flex min-h-0 flex-1 flex-col px-6 pt-6 pb-6 lg:px-14">{children}</div>
      </div>
    </div>
  );
}

export type PickerSelection = { count: number; total: number; allSelected: boolean; onSelectAll: () => void; onClear: () => void };

/** Something the Clear All button would clear: search text, a date, a filter or a ticked row. */
export function pickerToolbarDirty(state: { search?: string; from?: string; to?: string; filters?: number; selected?: number }) {
  return Boolean(state.search?.trim() || state.from || state.to || (state.filters ?? 0) > 0 || (state.selected ?? 0) > 0);
}

/**
 * Toolbar: optional leading controls (tabs), search, Start → Due and the filter icon button on the right; active filter
 * chips on their own row under the search (owner 2026-12-16).
 * Owner 2026-12-16: while rows are ticked the leading controls become the selection bar (n selected · Select all ⇄ Clear
 * selection · ✕), as on the item tables and reports; search and dates stay so the user can keep looking.
 */
export function PickerToolbar({
  lead,
  search,
  dates,
  selection,
  filter,
}: {
  selection?: PickerSelection;
  lead?: ReactNode;
  /** Filter icon button + active chips (usePickerFilters). */
  filter?: PickerFilterSlot;
  search: { value: string; onChange: (text: string) => void; placeholder: string; label: string; maxLength?: number };
  dates?: { from: string; to: string; onFrom: (date: string) => void; onTo: (date: string) => void; fromLabel: string; toLabel: string };
}) {
  const tx = useDocText();
  const dirty = pickerToolbarDirty({ search: search.value, from: dates?.from, to: dates?.to, filters: filter?.active, selected: selection?.count });
  const clearAll = () => {
    search.onChange("");
    dates?.onFrom("");
    dates?.onTo("");
    filter?.clear();
    selection?.onClear();
  };
  return (
    <div className="mb-5">
    <div className="flex flex-wrap items-center gap-3">
      {selection && selection.count > 0 ? (
        <div className="min-w-[280px] flex-1">
          <ItemSelectionBar
            inline
            count={selection.count}
            total={selection.total}
            allSelected={selection.allSelected}
            onSelectAll={selection.onSelectAll}
            onClear={selection.onClear}
          />
        </div>
      ) : (
        lead
      )}
      <label className="flex h-9 min-w-[200px] max-w-[360px] flex-1 items-center gap-2 rounded-gms-md border border-gms-border bg-white px-3 text-sm">
        <Search aria-hidden className="size-4 shrink-0 text-[#1C252E]" />
        <input
          autoFocus
          value={search.value}
          maxLength={search.maxLength}
          onChange={(event) => search.onChange(event.target.value)}
          placeholder={tx(search.placeholder)}
          aria-label={tx(search.label)}
          className="w-full bg-transparent outline-none placeholder:text-gms-text-subtle"
        />
      </label>
      {dates && (
        // Owner 2026-12-15: the same Start → Due box and calendar as the reports.
        <ReportDateRange label="Date range" fromLabel={tx(dates.fromLabel)} toLabel={tx(dates.toLabel)} from={dates.from} to={dates.to} onFrom={dates.onFrom} onTo={dates.onTo} className="ml-auto bg-white" />
      )}
      {filter && <div className={dates ? undefined : "ml-auto"}>{filter.button}</div>}
      {/* Owner 2026-12-16: one click clears the search, dates, filters and ticked rows; always there (no layout jump),
          disabled while there is nothing to clear. */}
      <button
        type="button"
        disabled={!dirty}
        onClick={clearAll}
        className={cx("h-9 shrink-0 rounded-gms-md px-2 text-sm font-medium text-gms-primary hover:underline disabled:cursor-not-allowed disabled:text-gms-text-subtle disabled:no-underline", !dates && !filter && "ml-auto")}
      >
        {tx("Clear All")}
      </button>
    </div>
    {filter?.chips && <div className="mt-3">{filter.chips}</div>}
    </div>
  );
}

/** The bordered table area that fills the dialog, scrolling under a sticky header, with the footer at its bottom. */
export function PickerFrame({ children, footer, minWidth = "min-w-[1200px]" }: { children: ReactNode; footer: ReactNode; minWidth?: string }) {
  // Owner 2026-12-16: no white strip beside the grey header — the scrollbar gutter is pulled under the frame and painted.
  const scroll = useRef<HTMLDivElement>(null);
  useHeadBand(scroll);
  useSteadyColumns(scroll);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-gms-md border border-gms-border">
      <div ref={scroll} className="gms-head-band min-h-0 flex-1 overflow-auto">
        {/* Owner 2026-11-30: one line per cell; the modal table scrolls sideways. */}
        <table className={cx("w-full border-collapse whitespace-nowrap text-sm text-[#1C252E]", minWidth)}>{children}</table>
      </div>
      {footer}
    </div>
  );
}

/**
 * Owner 2026-12-16: filtering or searching the picker must not make the columns jump (e.g. Cer type moved as rows came and
 * went). When the first rows show, each header cell's width becomes its minimum while the dialog is open (offsetWidth,
 * so the opening scale animation does not skew it). Columns may still grow for wider content.
 */
function useSteadyColumns(ref: { current: HTMLElement | null }) {
  const frozen = useRef(false);
  useLayoutEffect(() => {
    const box = ref.current;
    if (frozen.current || !box || !box.querySelector("tbody input[type=checkbox]")) return;
    frozen.current = true;
    for (const cell of box.querySelectorAll<HTMLElement>("thead th")) cell.style.minWidth = `${cell.offsetWidth}px`;
  });
}

/** The grey sticky header (#E9EDED). */
export const pickerHead = "sticky top-0 z-10 bg-gms-table-head text-left";

/** Cancel / OK (OK disabled until something is ticked); "N selected" on the left for screen readers and sighted users. */
export function PickerFooter({ count, onCancel, onOk }: { count: number; onCancel: () => void; onOk: () => void }) {
  const tx = useDocText();
  return (
    <footer className="flex h-[60px] shrink-0 items-center justify-end gap-2 border-t border-gms-border px-6">
      <span aria-live="polite" className="mr-auto text-sm font-medium text-[#1C252E]">
        {count > 0 ? tx(`${count} selected`) : ""}
      </span>
      <Button className="min-w-24" onClick={onCancel}>
        {tx("Cancel")}
      </Button>
      <Button
        variant={count > 0 ? "primary" : "ghost"}
        className="min-w-24 disabled:bg-gms-surface-sunken disabled:text-gms-text-placeholder"
        disabled={count === 0}
        onClick={onOk}
      >
        {tx("OK")}
      </Button>
    </footer>
  );
}

/** Loading / error / empty text across the table. */
export function PickerMessage({ span, children, error = false }: { span: number; children: ReactNode; error?: boolean }) {
  const tx = useDocText();
  return (
    <tr>
      <td colSpan={span} className={cx("py-16 text-center", error ? "text-[#E5484D]" : "text-gms-text-muted")}>
        {typeof children === "string" ? tx(children) : children}
      </td>
    </tr>
  );
}

export function PickerLoadMore({ span, loading, onMore }: { span: number; loading: boolean; onMore: () => void }) {
  const tx = useDocText();
  return (
    <tr>
      <td colSpan={span} className="py-4 text-center">
        <Button size="sm" disabled={loading} onClick={onMore}>
          {tx(loading ? "Loading…" : "Load more")}
        </Button>
      </td>
    </tr>
  );
}

// ---- header ----

export type PickerHeaderCell = {
  title: string;
  sub?: string;
  right?: boolean;
  className?: string;
  /** Title in capitals (design: attribute columns such as LOCATION, STONE, CER TYPE, PCS, PRICE). */
  upper?: boolean;
  /** Sub-label as written (design: "Doc Date", "Lot"); otherwise in capitals (STOCK ID · LOT, SHAPE · SIZE). */
  plainSub?: boolean;
  /** Rows the cell spans (2 when the header has a column-group row). */
  rowSpan?: number;
  /** Owner 2026-12-07: every picker column sorts (`usePickerSort`); without it the glyph is decoration only. */
  sort?: PickerSortProps;
};

// ---- sorting (owner 2026-12-07: "every sort in the modals must work") ----

export type PickerSortDir = "asc" | "desc";
export type PickerSortValue = string | number | null | undefined;
export type PickerSortProps = { direction?: PickerSortDir; onSort: () => void };
export type PickerSortState = { key: string; dir: PickerSortDir } | null;

const sortCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const isBlank = (value: PickerSortValue) => value === null || value === undefined || value === "" || (typeof value === "number" && Number.isNaN(value));

/** Ascending order of two cell values: numbers by value, text naturally ("LOT-2" before "LOT-10"), blanks last. */
export function comparePickerValues(a: PickerSortValue, b: PickerSortValue): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return sortCollator.compare(String(a), String(b));
}

/**
 * The rows in the chosen column order (stable; blanks stay last both ways). Picker lists load 50 a page with Load more,
 * so a sort orders the rows loaded so far.
 */
export function sortPickerRows<T>(rows: readonly T[], sort: PickerSortState, accessors: Readonly<Record<string, (row: T) => PickerSortValue>>): T[] {
  const read = sort ? accessors[sort.key] : undefined;
  if (!sort || !read) return [...rows];
  const sign = sort.dir === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: read(row) }))
    .sort((x, y) => {
      const blankX = isBlank(x.value);
      const blankY = isBlank(y.value);
      if (blankX || blankY) return blankX === blankY ? x.index - y.index : blankX ? 1 : -1;
      return sign * comparePickerValues(x.value, y.value) || x.index - y.index;
    })
    .map(({ row }) => row);
}

/** A click cycles a column: ascending → descending → back to the list's own order. */
export function nextPickerSort(current: PickerSortState, key: string): PickerSortState {
  if (current?.key !== key) return { key, dir: "asc" };
  return current.dir === "asc" ? { key, dir: "desc" } : null;
}

/** Column sorting for a picker table: `rows` in the chosen order and `sortProps(key)` for each `PickerTh`. */
export function usePickerSort<T>(rows: readonly T[], accessors: Readonly<Record<string, (row: T) => PickerSortValue>>) {
  const [sort, setSort] = useState<PickerSortState>(null);
  return {
    rows: sortPickerRows(rows, sort, accessors),
    sortProps: (key: string): PickerSortProps => ({ direction: sort?.key === key ? sort.dir : undefined, onSort: () => setSort((current) => nextPickerSort(current, key)) }),
  };
}

const ariaSort = (sort: PickerSortProps | undefined) => (!sort ? undefined : sort.direction === "asc" ? "ascending" : sort.direction === "desc" ? "descending" : "none");

/** Two-line header: main label (14 px medium) with the small sub-label under it and the sort glyph; a button when sortable. */
export function PickerTh({ title, sub, right, className, rowSpan, sort }: PickerHeaderCell) {
  const tx = useDocText();
  const content = (
    <>
      <span className="leading-tight">
        {/* Owner 2026-11-30 (QA TC-26): sentence case, no capitals (upper / plainSub are now no-ops). */}
        <span className="block text-sm">{tx(headCase(title))}</span>
        {sub && <span className="mt-0.5 block text-xs font-normal text-gms-text-muted">{tx(headCase(sub))}</span>}
      </span>
      <SortIcon direction={sort?.direction} className="shrink-0" />
    </>
  );
  return (
    <th scope="col" rowSpan={rowSpan} aria-sort={ariaSort(sort)} className={cx("px-3 py-2 align-middle font-medium whitespace-nowrap", right && "text-right", className)}>
      {sort ? (
        <button
          type="button"
          aria-label={tx(`Sort by ${headCase(title)}`)}
          onClick={sort.onSort}
          className={cx("inline-flex cursor-pointer items-center gap-1.5 rounded text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary", right && "flex-row-reverse text-right")}
        >
          {content}
        </button>
      ) : (
        <span className={cx("inline-flex items-center gap-1.5", right && "flex-row-reverse")}>{content}</span>
      )}
    </th>
  );
}

/** A column group's title over its sub-columns (design: PENDING orange, OUTSTANDING green). */
export function PickerGroupTh({ title, span, tone }: { title: string; span: number; tone: PickerGroupTone }) {
  const tx = useDocText();
  return (
    <th scope="colgroup" colSpan={span} className={cx("h-9 px-3 text-center text-sm font-medium", pickerGroupTone[tone].head)}>
      {tx(headCase(title))}
    </th>
  );
}

export function PickerGroupSubTh({ title, tone, className, sort }: { title: string; tone: PickerGroupTone; className?: string; sort?: PickerSortProps }) {
  const tx = useDocText();
  const shown = tx(headCase(title));
  return (
    <th scope="col" aria-sort={ariaSort(sort)} className={cx("h-8 px-3 text-right text-sm font-medium", pickerGroupTone[tone].sub, className)}>
      {sort ? (
        <button
          type="button"
          aria-label={tx(`Sort by ${headCase(title)}`)}
          onClick={sort.onSort}
          className="inline-flex cursor-pointer flex-row-reverse items-center gap-1.5 rounded font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary"
        >
          <span>{shown}</span>
          <SortIcon direction={sort.direction} className="shrink-0" />
        </button>
      ) : (
        shown
      )}
    </th>
  );
}

// ---- cell pieces ----

/** Lot chip (design: yellow); the warning tokens keep AA contrast for 12 px text. */
export function PickerLot({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-gms-sm bg-gms-warning-subtle px-1.5 py-px font-mono text-xs leading-4 text-gms-warning-text">{children}</span>;
}

/**
 * Lot as the first line of an identity cell (owner 2026-12-08, Label/14Medium-Medium): plain text, IBM Plex Sans Thai
 * 14 px / 20 px, weight 500, no badge. `PickerLot` (the chip) stays where the lot is a secondary detail.
 */
export function PickerLotText({ children }: { children: ReactNode }) {
  return <span className="font-sans text-sm leading-5 font-medium text-[#1C252E]">{children}</span>;
}

/** Cer Type chip (design: light grey). */
export function PickerChip({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-gms-sm bg-[#EEF0F2] px-1.5 py-0.5 text-sm leading-4 font-medium text-[#1C252E]">{children}</span>;
}

/** Item note under the identity: speech-bubble icon + text. */
export function PickerNote({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div className={cx(pickerSub, "flex items-center gap-1.5")}>
      <MessageSquare className="size-4 shrink-0" aria-hidden /> {text}
    </div>
  );
}

/**
 * lot-based-stock FE-LOT-001 (UI notes § Lot cell): the identity cell of a lot row. Line 1 the Lot chip then the Stone
 * Code in bold; without a lot "—" and the Stone Code. `detail` (a second line, e.g. the vendor) and the item note
 * follow. No Stock ID is ever shown (owner Q-LOT-10).
 */
export function LotCell({ lot, stoneCode, note, detail }: { lot: string | null | undefined; stoneCode: string | null | undefined; note?: string | null; detail?: ReactNode }) {
  return (
    <td className={pickerCell}>
      <div>{lot ? <PickerLotText>{lot}</PickerLotText> : <span className="text-gms-text-muted">—</span>}</div>
      <div className={pickerSub}>{stoneCode || "—"}</div>
      {detail && <div className={pickerSub}>{detail}</div>}
      <PickerNote text={note} />
    </td>
  );
}

/** Checkbox label of a lot row (UI notes § Lot cell). */
export const lotSelectLabel = (lot: string | null | undefined, stoneCode: string | null | undefined, refDocNo: string) =>
  lot ? `Select lot ${lot} ${stoneCode ?? ""}`.trim() : `Select ${stoneCode || "item"} from ${refDocNo}`.trim();
