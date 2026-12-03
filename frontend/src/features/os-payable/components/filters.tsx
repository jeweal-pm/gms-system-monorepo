"use client";

import { Check, ChevronDown } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button, cx, focusRing } from "@/components/ui/button";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { PartyIcon } from "@/components/ui/report-icons";
import { trapTab, useDismiss } from "@/features/memo-outstanding-vendor/components/parts";
import { VENDOR_FILTER_MAX, VENDORS_ERROR, vendorFilterLabel, rangeProblem, STATUS_FILTERS, statusOptionLabel, type StatusFilter } from "../model";
import type { VendorOption, OsPayableSummary } from "../types";

/** os-payable FE-OP-003 (Figma report toolbar: people icon, ReportDateRange): Status select with counts, Vendor multi-select popover, Start → Due (Doc date). */

const control = "h-9 rounded-gms-md border bg-white px-3 text-sm";

/** Status (Q-OP-07): Not settled (all) · Overdue · Open · Due in 7 days, each with its count from `rows.summary.counts`. */
export function StatusSelect({ value, counts, onChange }: { value: StatusFilter; counts: OsPayableSummary["counts"] | undefined; onChange: (status: StatusFilter) => void }) {
  return (
    <select aria-label="Status" value={value} onChange={(event) => onChange(event.target.value as StatusFilter)} className={cx(control, "border-gms-border", value !== "notSettled" ? "text-gms-primary" : "text-gms-text", focusRing)}>
      {STATUS_FILTERS.map((status) => (
        <option key={status} value={status}>
          {statusOptionLabel(status, counts)}
        </option>
      ))}
    </select>
  );
}

type VendorFilterProps = {
  vendors: readonly VendorOption[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  selected: readonly string[];
  onChange: (ids: string[]) => void;
};

/** Vendor multi-select popover (Memo Outstanding pattern, Q-OP-02): checkbox list by name, Clear, ≤ 50 selected. */
export function VendorFilter({ vendors, loading, failed, onRetry, selected, onChange }: VendorFilterProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, box, trigger, close);
  const toggle = (id: string, checked: boolean) => {
    const next = checked ? [...selected, id] : selected.filter((entry) => entry !== id);
    onChange(next.slice(0, VENDOR_FILTER_MAX));
  };
  const full = selected.length >= VENDOR_FILTER_MAX;
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cx("inline-flex max-w-[240px] items-center gap-2", control, selected.length ? "border-gms-primary text-gms-primary" : "border-gms-border text-gms-text", focusRing)}
      >
        <PartyIcon className="shrink-0" />
        <span className="truncate">{vendorFilterLabel(selected, vendors)}</span>
        <ChevronDown size={16} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <div
          ref={box}
          role="dialog"
          aria-label="Filter by vendor"
          onKeyDown={(event) => trapTab(event, box.current)}
          className="absolute top-full left-0 z-40 mt-1 w-[260px] rounded-gms-md border border-gms-border bg-gms-surface py-2 shadow-lg"
        >
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-gms-label text-gms-text-secondary">Vendors</span>
            <button type="button" className={cx("rounded px-1 text-gms-label font-medium text-gms-primary disabled:opacity-40", focusRing)} disabled={selected.length === 0} onClick={() => onChange([])}>
              Clear
            </button>
          </div>
          {failed ? (
            <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-gms-body">
              <span>{VENDORS_ERROR}</span>
              <Button onClick={onRetry}>Retry</Button>
            </div>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto">
              {loading && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">Loading…</li>}
              {!loading && (vendors?.length ?? 0) === 0 && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">No vendors</li>}
              {vendors?.map((vendor, index) => {
                const checked = selected.includes(vendor.id);
                return (
                  <li key={vendor.id}>
                    <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-gms-body hover:bg-gms-surface-sunken">
                      <span className="min-w-0 truncate" title={vendor.code ? `${vendor.code} · ${vendor.name}` : vendor.name}>
                        {vendor.name || vendor.code}
                      </span>
                      <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && full}
                          autoFocus={index === 0}
                          onChange={(event) => toggle(vendor.id, event.target.checked)}
                          className={cx("h-4 w-4 appearance-none rounded-gms-sm border", checked ? "border-gms-primary bg-gms-primary" : "border-gms-border bg-gms-surface", focusRing)}
                        />
                        {checked && <Check size={12} strokeWidth={3} className="pointer-events-none absolute text-gms-on-primary" aria-hidden />}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Start → Due on the Purchase Doc date (Q-OP-11); the problem text shows under it and the list is not requested meanwhile. */
export function DocDateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (date: string) => void; onTo: (date: string) => void }) {
  const problem = rangeProblem(from, to);
  return (
    <div>
      <ReportDateRange label="Doc date" from={from} to={to} onFrom={onFrom} onTo={onTo} invalid={Boolean(problem)} />
      {problem && (
        <p role="alert" className="mt-1 text-gms-label text-gms-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
