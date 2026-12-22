"use client";

import { Columns3, RotateCw, Search } from "lucide-react";
import { type ReactNode, type RefObject } from "react";
import { Button, cx, focusRing, IconButton } from "@/components/ui/button";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { ReportSelect } from "@/components/ui/report-select";
import { SortIcon } from "@/components/ui/sort-icon";
import { pickerGroupTone, type PickerGroupTone } from "@/features/trade-document/picker-ui";
import { PrintExcel, ToolGroups, type ExcelAction } from "@/features/memo-outstanding-vendor/components/filter-bar";
import { rangeProblem, SEARCH_MAX, type SortDir } from "../model";
import { ColumnResizer } from "@/components/ui/column-resizer";
import { useDocText } from "@/i18n/doc-text";

/** Sortable column header: a button with the shared sort glyph; the `th` carries `aria-sort`. */
export function SortTh<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  rowSpan,
  className,
  align = "left",
  iconEnd,
  resizable,
  title,
}: {
  label: string;
  /** Omit for a column the server cannot sort. */
  sortKey?: K;
  sort: { key: K; dir: SortDir };
  onSort: (key: K) => void;
  rowSpan?: number;
  className?: string;
  align?: "left" | "right";
  /** Keep the sort icon right of the label even in a right-aligned column (Aging Stock, owner 2026-12-01). */
  iconEnd?: boolean;
  /** Owner 2026-12-14: a drag handle on the right edge resizes the column (outstanding reports). */
  resizable?: boolean;
  /** Optional hover explanation of the column (stock-value rev 3 P/L). */
  title?: string;
}) {
  const active = sortKey !== undefined && sort.key === sortKey;
  // i18n FE-I18N-004: the English label stays the data (sort keys, tests); the header shows it in the chosen language.
  const tx = useDocText();
  const shown = tx(label);
  return (
    <th
      scope="col"
      rowSpan={rowSpan}
      title={title === undefined ? undefined : tx(title)}
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
      className={cx("px-3 py-2 align-middle text-sm font-medium whitespace-nowrap", align === "right" ? "text-right" : "text-left", resizable && "relative", className)}
    >
      {sortKey === undefined ? (
        shown
      ) : (
        <button type="button" onClick={() => onSort(sortKey)} aria-label={tx(`Sort by ${label}`)} className={cx("inline-flex items-center gap-1.5 rounded", align === "right" && !iconEnd && "flex-row-reverse", focusRing)}>
          <span>{shown}</span>
          <SortIcon direction={active ? sort.dir : undefined} className="shrink-0" />
        </button>
      )}
      {resizable && <ColumnResizer label={shown} />}
    </th>
  );
}

/** Sub-header of a column group (18 % tint, h-8): sortable, right-aligned; `resizable` adds the column drag handle. */
export function GroupSortTh<K extends string>({ label, tone, sortKey, sort, onSort, title, resizable }: { label: string; tone: PickerGroupTone; sortKey?: K; sort: { key: K; dir: SortDir }; onSort: (key: K) => void; title?: string; resizable?: boolean }) {
  const active = sortKey !== undefined && sort.key === sortKey;
  const tx = useDocText();
  const shown = tx(label);
  return (
    <th scope="col" title={title === undefined ? undefined : tx(title)} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined} className={cx("h-8 px-3 text-right text-sm font-medium", resizable && "relative", pickerGroupTone[tone].sub)}>
      {sortKey === undefined ? (
        shown
      ) : (
        <button type="button" onClick={() => onSort(sortKey)} aria-label={tx(`Sort by ${label}`)} className={cx("inline-flex flex-row-reverse items-center gap-1.5 rounded", focusRing)}>
          <span>{shown}</span>
          <SortIcon direction={active ? sort.dir : undefined} className="shrink-0" />
        </button>
      )}
      {resizable && <ColumnResizer label={shown} />}
    </th>
  );
}

/** Non-sortable header cell with the grey chevrons removed (the `#` and checkbox columns). */
export const PlainTh = ({ children, rowSpan, className }: { children?: ReactNode; rowSpan?: number; className?: string }) => (
  <th scope="col" rowSpan={rowSpan} className={cx("px-3 py-2 align-middle text-sm font-medium", className)}>
    {children}
  </th>
);

/** Search box (300 ms debounce lives in the page). */
export function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (text: string) => void; placeholder: string; label: string }) {
  const tx = useDocText();
  return (
    <label className="flex h-9 w-full items-center gap-2 rounded-gms-md border border-gms-border bg-white px-3 text-sm sm:w-[360px]">
      <Search aria-hidden className="size-4 shrink-0 text-gms-text-heading" />
      <input
        type="search"
        value={value}
        maxLength={SEARCH_MAX}
        onChange={(event) => onChange(event.target.value)}
        placeholder={tx(placeholder)}
        aria-label={tx(label)}
        className="w-full bg-transparent outline-none placeholder:text-gms-text-subtle"
      />
    </label>
  );
}

/** "All locations" or one location name (Q-SC-05); a location not in the options (still loading, or gone) stays selectable. */
export function LocationSelect({ value, locations, loading, onChange }: { value: string; locations: readonly string[] | undefined; loading: boolean; onChange: (location: string) => void }) {
  const names = locations ?? [];
  const options = value && !names.includes(value) ? [value, ...names] : names;
  const tx = useDocText();
  return (
    <ReportSelect aria-label={tx("Location")} value={value} onChange={(event) => onChange(event.target.value)} active={Boolean(value)}>
      <option value="">{tx(loading ? "Loading…" : "All locations")}</option>
      {options.map((name) => (
        <option key={name} value={name}>
          {name}
        </option>
      ))}
    </ReportSelect>
  );
}

/** Start → Due; Due before Start shows the inline problem and the query is not sent. */
export function DateRange({ from, to, onFrom, onTo, label }: { from: string; to: string; onFrom: (date: string) => void; onTo: (date: string) => void; label: string }) {
  const problem = rangeProblem(from, to);
  const tx = useDocText();
  return (
    <div>
      <ReportDateRange label={label} from={from} to={to} onFrom={onFrom} onTo={onTo} invalid={Boolean(problem)} />
      {problem && (
        <p role="alert" className="mt-1 text-gms-label text-gms-danger">
          {tx(problem)}
        </p>
      )}
    </div>
  );
}

type ToolIconsProps = {
  /** List page only: the Customize view button (shown when `onCustomize` is given). */
  customizeRef?: RefObject<HTMLButtonElement | null>;
  customizeOpen?: boolean;
  onCustomize?: () => void;
  canPrint: boolean;
  printDisabled: boolean;
  printLabel: string;
  onPrint: () => void;
  /** export-print FE-EP-010: present with the EXCEL grant. */
  excel?: ExcelAction;
  /** List page only; the detail page has no refresh in the design (S6). */
  refreshing?: boolean;
  onRefresh?: () => void;
};

/** Right-side icons, grouped with dividers (owner 2026-12-15): columns | print (PRINT grant) + Excel (EXCEL grant) | refresh. */
export function ToolIcons({ customizeRef, customizeOpen, onCustomize, canPrint, printDisabled, printLabel, onPrint, excel, refreshing, onRefresh }: ToolIconsProps) {
  return (
    <ToolGroups
      groups={[
        onCustomize && (
          <IconButton key="customize" ref={customizeRef} label="Customize view" aria-expanded={customizeOpen} onClick={onCustomize}>
            <Columns3 size={18} strokeWidth={1} absoluteStrokeWidth aria-hidden />
          </IconButton>
        ),
        (canPrint || excel) && (
          <div key="output" className="flex items-center gap-1">
            <PrintExcel canPrint={canPrint} printDisabled={printDisabled} onPrint={onPrint} printLabel={printLabel} excel={excel} />
          </div>
        ),
        onRefresh && (
          <IconButton key="refresh" label="Refresh" onClick={onRefresh} aria-busy={refreshing || undefined}>
            <RotateCw size={18} strokeWidth={1} absoluteStrokeWidth className={cx(refreshing && "animate-spin")} aria-hidden />
          </IconButton>
        ),
      ]}
    />
  );
}

/** Error banner with Retry (the filters stay). */
export function ErrorBanner({ message, onRetry }: { message: string; onRetry: () => void }) {
  const tx = useDocText();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-gms-md border border-gms-danger bg-gms-danger-subtle px-4 py-3 text-gms-body">
      <span>{tx(message)}</span>
      <Button onClick={onRetry}>Retry</Button>
    </div>
  );
}

/** Empty card; with filters on it offers Clear filters. */
export function EmptyCard({ message, onClear }: { message: string; onClear?: () => void }) {
  const tx = useDocText();
  return (
    <div className="rounded-gms-md border border-gms-border bg-gms-surface px-6 py-12 text-center">
      <p className="text-gms-body text-gms-text-secondary">{tx(message)}</p>
      {onClear && (
        <Button className="mt-3" onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}

/** First-load skeleton: eight rows under the visible header (ui-spec States). */
export function TableSkeleton({ label }: { label: string }) {
  const tx = useDocText();
  return (
    <div className="space-y-2" aria-busy="true" aria-label={tx(label)}>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="h-14 animate-pulse rounded-gms-md bg-gms-surface-sunken" />
      ))}
    </div>
  );
}
