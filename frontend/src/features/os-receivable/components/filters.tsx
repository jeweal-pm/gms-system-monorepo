"use client";

import { ChevronDown } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Button, cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { ReportSelect } from "@/components/ui/report-select";
import { PartyIcon } from "@/components/ui/report-icons";
import { trapTab, useDismiss } from "@/features/memo-outstanding-vendor/components/parts";
import {
  CUSTOMER_FILTER_MAX,
  CUSTOMERS_ERROR,
  customerFilterLabel,
  DEFAULT_STATUS,
  RANGE_FROM_LABEL,
  RANGE_LABEL,
  RANGE_TO_LABEL,
  rangeHint,
  rangeProblem,
  statusOptionLabel,
  statusOptions,
  type DueRange,
  type StatusFilter,
} from "../model";
import type { CustomerOption, OsReceivableSummary } from "../types";

/** os-receivable FE-OR-003 / FE-OR-015: Status select with counts, Customer multi-select popover, Due from → Due to (presets removed 2026-12-07). */

const control = "h-9 rounded-gms-md border bg-white px-3 text-sm";

/**
 * Status (Q-OR-07, rev 2 UI delta 4): `all` ("Not settled" without a range, "All in range" with one) · Overdue · Open · Due in
 * 7 days, plus Not settled / Settled while a range is applied; each with its count from `rows.summary.counts`.
 */
export function StatusSelect({ value, counts, ranged, onChange }: { value: StatusFilter; counts: OsReceivableSummary["counts"] | undefined; ranged: boolean; onChange: (status: StatusFilter) => void }) {
  const tx = useDocText();
  return (
    <ReportSelect aria-label={tx("Status")} value={value} onChange={(event) => onChange(event.target.value as StatusFilter)} active={value !== DEFAULT_STATUS}>
      {statusOptions(ranged).map((status) => (
        <option key={status} value={status}>
          {tx(statusOptionLabel(status, counts, ranged))}
        </option>
      ))}
    </ReportSelect>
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
  const tx = useDocText();
  return (
    <div className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cx("inline-flex max-w-[240px] items-center gap-2", control.replace("px-3", "px-2"), selected.length ? "border-gms-primary text-gms-primary" : "border-gms-border text-gms-text", focusRing)}
      >
        <PartyIcon className="shrink-0" />
        <span className="truncate">{selected.length === 1 ? customerFilterLabel(selected, customers) : tx(customerFilterLabel(selected, customers))}</span>
        <ChevronDown size={16} aria-hidden className="shrink-0" />
      </button>
      {open && (
        <div
          ref={box}
          role="dialog"
          aria-label={tx("Filter by customer")}
          onKeyDown={(event) => trapTab(event, box.current)}
          className="absolute top-full left-0 z-40 mt-1 w-[260px] rounded-gms-md border border-gms-border bg-gms-surface py-2 shadow-lg"
        >
          <div className="flex items-center justify-between px-3 pb-1">
            <span className="text-gms-label text-gms-text-secondary">{tx("Customers")}</span>
            <button type="button" className={cx("rounded px-1 text-gms-label font-medium text-gms-primary disabled:opacity-40", focusRing)} disabled={selected.length === 0} onClick={() => onChange([])}>
              {tx("Clear")}
            </button>
          </div>
          {failed ? (
            <div role="alert" className="flex items-center justify-between gap-2 px-3 py-2 text-gms-body">
              <span>{tx(CUSTOMERS_ERROR)}</span>
              <Button onClick={onRetry}>Retry</Button>
            </div>
          ) : (
            <ul className="max-h-[260px] overflow-y-auto">
              {loading && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">{tx("Loading…")}</li>}
              {!loading && (customers?.length ?? 0) === 0 && <li className="px-3 py-2 text-gms-body text-gms-text-secondary">{tx("No customers")}</li>}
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

/** Same toolbar control as O/S Payable and the other outstanding reports (owner 2026-12-07: icons / calendar / customer must match). */
function RangeBox({ dueFrom, dueTo, invalid, onChange }: { dueFrom: string; dueTo: string; invalid: boolean; onChange: (patch: Partial<DueRange>) => void }) {
  return (
    <ReportDateRange
      label={RANGE_LABEL}
      fromLabel={RANGE_FROM_LABEL}
      toLabel={RANGE_TO_LABEL}
      fromPlaceholder={RANGE_FROM_LABEL}
      toPlaceholder={RANGE_TO_LABEL}
      from={dueFrom}
      to={dueTo}
      onFrom={(value) => onChange({ dueFrom: value })}
      onTo={(value) => onChange({ dueTo: value })}
      invalid={invalid}
    />
  );
}

/**
 * Due from → Due to on the document Due date (rev 2 UI delta 1; presets removed by the owner 2026-12-07 — "Settled" covers the need):
 * "Choose both dates." while one end is empty (the list loads without the
 * range), and the range problem — or the server's `dueFrom` / `dueTo` field error — under it (no request meanwhile).
 */
export function DueDateRange({
  dueFrom,
  dueTo,
  serverProblem,
  onChange,
}: {
  dueFrom: string;
  dueTo: string;
  /** Kept for callers; unused since the presets were removed (owner 2026-12-07). */
  today?: string;
  serverProblem?: string | null;
  onChange: (patch: Partial<DueRange>) => void;
}) {
  const problem = rangeProblem(dueFrom, dueTo) ?? serverProblem ?? null;
  const hint = rangeHint(dueFrom, dueTo);
  const tx = useDocText();
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <RangeBox dueFrom={dueFrom} dueTo={dueTo} invalid={Boolean(problem)} onChange={onChange} />
      </div>
      {problem ? (
        <p role="alert" className="mt-1 text-gms-label text-gms-danger">
          {tx(problem)}
        </p>
      ) : (
        hint && (
          <p role="status" className="mt-1 text-gms-label text-gms-text-secondary">
            {tx(hint)}
          </p>
        )
      )}
    </div>
  );
}
