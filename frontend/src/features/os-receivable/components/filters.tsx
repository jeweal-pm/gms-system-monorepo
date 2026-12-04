"use client";

import { ArrowRight, Check, ChevronDown, UserRound } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button, cx, focusRing } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { trapTab, useDismiss } from "@/features/memo-outstanding-vendor/components/parts";
import { CUSTOMER_FILTER_MAX, CUSTOMERS_ERROR, customerFilterLabel, rangeProblem, STATUS_FILTERS, statusOptionLabel, type StatusFilter } from "../model";
import type { CustomerOption, OsReceivableSummary } from "../types";

/** os-receivable FE-OR-003: Status select with counts, Customer multi-select popover, Start → Due (Doc date). */

const control = "h-9 rounded-gms-md border bg-white px-3 text-sm";

/** Status (Q-OR-07): Not settled (all) · Overdue · Open · Due in 7 days, each with its count from `rows.summary.counts`. */
export function StatusSelect({ value, counts, onChange }: { value: StatusFilter; counts: OsReceivableSummary["counts"] | undefined; onChange: (status: StatusFilter) => void }) {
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

type CustomerFilterProps = {
  customers: readonly CustomerOption[] | undefined;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  selected: readonly string[];
  onChange: (ids: string[]) => void;
};

/** Customer multi-select popover (Memo Outstanding pattern, Q-OR-02): checkbox list by name, Clear, ≤ 50 selected. */
export function CustomerFilter({ customers, loading, failed, onRetry, selected, onChange }: CustomerFilterProps) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, box, trigger, close);
  const toggle = (id: string, checked: boolean) => {
    const next = checked ? [...selected, id] : selected.filter((entry) => entry !== id);
    onChange(next.slice(0, CUSTOMER_FILTER_MAX));
  };
  const full = selected.length >= CUSTOMER_FILTER_MAX;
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
        <UserRound size={16} aria-hidden className="shrink-0" />
        <span className="truncate">{customerFilterLabel(selected, customers)}</span>
        <ChevronDown size={16} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <div
          ref={box}
          role="dialog"
          aria-label="Filter by customer"
          onKeyDown={(event) => trapTab(event, box.current)}
          className="absolute top-full left-0 z-40 mt-1 w-[260px] rounded-gms-md border border-gms-border bg-gms-surface py-2 shadow-lg"
        >
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-gms-label text-gms-text-secondary">Customers</span>
            <button type="button" className={cx("rounded px-1 text-gms-label font-medium text-gms-primary disabled:opacity-40", focusRing)} disabled={selected.length === 0} onClick={() => onChange([])}>
              Clear
            </button>
          </div>
          {failed ? (
            <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-gms-body">
              <span>{CUSTOMERS_ERROR}</span>
              <Button onClick={onRetry}>Retry</Button>
            </div>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto">
              {loading && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">Loading…</li>}
              {!loading && (customers?.length ?? 0) === 0 && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">No customers</li>}
              {customers?.map((customer, index) => {
                const checked = selected.includes(customer.id);
                return (
                  <li key={customer.id}>
                    <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-gms-body hover:bg-gms-surface-sunken">
                      <span className="min-w-0 truncate" title={customer.code ? `${customer.code} · ${customer.name}` : customer.name}>
                        {customer.name || customer.code}
                      </span>
                      <span className="relative inline-flex h-4 w-4 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!checked && full}
                          autoFocus={index === 0}
                          onChange={(event) => toggle(customer.id, event.target.checked)}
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

/** INV-20261204-001 P-8: 132px fits "dd/mm/yyyy" beside the 40px calendar button (110px cut the year). */
export const dateBox = "h-9 w-[132px] bg-transparent text-gms-body placeholder:text-gms-text-secondary";

/** Start → Due on the Sale Doc date (Q-OR-11); the problem text shows under it and the list is not requested meanwhile. */
export function DocDateRange({ from, to, onFrom, onTo }: { from: string; to: string; onFrom: (date: string) => void; onTo: (date: string) => void }) {
  const problem = rangeProblem(from, to);
  return (
    <div>
      <div role="group" aria-label="Doc date" className="flex h-9 items-center gap-2 rounded-gms-md border border-gms-border bg-white px-3 text-sm text-gms-text-heading">
        <DateInput aria-label="Doc date from" placeholder="Start" value={from} onChange={onFrom} className={dateBox} aria-invalid={problem ? true : undefined} />
        <ArrowRight aria-hidden className="size-4 text-gms-text-muted" />
        <DateInput aria-label="Doc date to" placeholder="Due" value={to} onChange={onTo} className={dateBox} aria-invalid={problem ? true : undefined} />
      </div>
      {problem && (
        <p role="alert" className="mt-1 text-gms-label text-gms-danger">
          {problem}
        </p>
      )}
    </div>
  );
}
