"use client";

import { Printer, X } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { StockCardPrintView } from "@/features/stock-card/components/print-view";
import { printDateFormatter } from "@/features/partner/components/partner-page-parts";
import { Toast } from "@/features/quotation/components/ui";
import type { DaybookDot } from "../flow-status";
import { DaybookFilterRow, StatusChips } from "./daybook-filters";
import { DaybookPrintContent } from "./daybook-print";
import { DaybookEmptyIcon } from "./empty-icon";
import {
  CAP_TEXT,
  documentsText,
  documentTotal,
  partyOptionsOf,
  printRows,
  printScope,
  SELECTION_CAP,
  selectAllState,
  shortDate,
  visibleChips,
  type CheckState,
  type DaybookCounts,
  type PrintRow,
  type PrintSource,
} from "./model";
import type { DaybookController } from "./use-daybook";

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

/**
 * What the page around the Daybook gives it (rail layout, FE-DB-003): the close action (rail toggles off, focus
 * returns to the rail button) and the page's own options payload, whose `customers` / `vendors` fill the Party filter.
 */
export type DaybookHost = { onClose?: () => void; partySource?: unknown };
export const DaybookHostContext = createContext<DaybookHost>({});

/** A list row of the Daybook; `note` is the Revise / Reject reason (ADR-0050 D6, Q-DB-08). */
export type DaybookItem = PrintSource & { note?: string };

export type DaybookState = {
  isPending: boolean;
  isError: boolean;
  errorMessage?: string;
  items: DaybookItem[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
};

export const DAYBOOK_EMPTY_TEXT = "No results found.";
export const LOAD_MORE_ERROR = "Couldn't load more. Try again.";

/** Select all / row checkbox: the project's global checkbox look at 16 px; `indeterminate` through the DOM property. */
function DaybookCheckbox({ state, label, disabled, title, onChange }: { state: CheckState; label: string; disabled?: boolean; title?: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "indeterminate";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      aria-checked={state === "indeterminate" ? "mixed" : state === "checked"}
      checked={state === "checked"}
      disabled={disabled}
      title={title}
      onChange={onChange}
      className="size-4 shrink-0"
    />
  );
}

type PrintJob = { rows: PrintRow[]; scope: string[]; printedAt: string };

/**
 * daybook-filters FE-DB-004/005/006: the Daybook panel — header (no subtitle), Period / Party / Sort, status chips with
 * backend counts, Select all + "{n} documents", rows with a checkbox, dot, doc no., party and dd/mm/yy, Load more, the
 * selection footer and Print report. Without a `daybook` controller it is the plain list (older callers / tests).
 */
export function DaybookPanel({
  state,
  href,
  dot,
  emptyText = DAYBOOK_EMPTY_TEXT,
  daybook,
  counts,
  partyOptions,
}: {
  state: DaybookState;
  href: (id: string) => string;
  dot: (status: string) => DaybookDot;
  emptyText?: string;
  daybook?: DaybookController;
  counts?: { data?: DaybookCounts; isError?: boolean };
  /** Party filter options; default from the host's options payload. */
  partyOptions?: readonly { value: string; label: string }[];
}) {
  const host = useContext(DaybookHostContext);
  const titleId = useId();
  const nf = useNumberFormat();
  const [toast, setToast] = useState<string | null>(null);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);

  const parties = partyOptions ?? partyOptionsOf(host.partySource, daybook?.config.partyKind ?? null);
  const countData = counts?.isError ? undefined : counts?.data;
  const listOff = daybook ? !daybook.enabled : false;
  const items = listOff ? [] : state.items;
  const pending = !listOff && state.isPending;
  const failed = !listOff && state.isError && items.length === 0;
  const canSelect = Boolean(daybook?.canPrint);
  const selected = daybook?.selected ?? [];
  const loadedIds = items.map((item) => item.id);
  const idsKey = loadedIds.join(",");
  const total = daybook ? documentTotal(countData, daybook.fields.statuses) : undefined;

  // S-12: ids no longer in the list drop out of the selection silently.
  const dispatch = daybook?.dispatch;
  useEffect(() => {
    if (!dispatch || pending) return;
    dispatch({ type: "retain", ids: idsKey ? idsKey.split(",") : [] });
  }, [dispatch, pending, idsKey]);

  useEffect(() => {
    if (!printJob) return undefined;
    const done = () => setPrintJob(null);
    window.addEventListener("afterprint", done, { once: true });
    window.print();
    return () => window.removeEventListener("afterprint", done);
  }, [printJob]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented && host.onClose) {
      event.preventDefault();
      host.onClose();
    }
  };

  const selectAll = () => {
    if (!daybook) return;
    if (selectAllState(selected, loadedIds) === "unchecked" && loadedIds.length > SELECTION_CAP) setToast(CAP_TEXT);
    daybook.dispatch({ type: "selectAll", ids: loadedIds });
  };

  const print = () => {
    if (!daybook || selected.length === 0) return;
    const rows = printRows(items, selected, { hasGrandTotal: daybook.config.hasGrandTotal, pricePlaces: nf.pricePlaces, requireApproval: daybook.requireApproval });
    if (rows.length === 0) return;
    const partyLabel = daybook.filters.partyId ? (parties.find((option) => option.value === daybook.filters.partyId)?.label ?? null) : null;
    const scope = printScope({ from: daybook.filters.from, to: daybook.filters.to, partyLabel, chips: visibleChips(countData, daybook.requireApproval), off: daybook.filters.off, count: rows.length });
    setPrintJob({ rows, scope, printedAt: printDateFormatter.format(new Date()) });
  };

  const atCap = selected.length >= SELECTION_CAP;

  return (
    <section
      aria-labelledby={titleId}
      onKeyDown={onKeyDown}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#E3E6EA] bg-white shadow-xl xl:shadow-none"
    >
      <header className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
        <h2 id={titleId} className="text-lg font-semibold text-[#1C252E]">
          Daybook
        </h2>
        {host.onClose && (
          <button
            type="button"
            aria-label="Close"
            onClick={host.onClose}
            className="inline-flex size-8 items-center justify-center rounded-full bg-[#F6F7F8] text-[#1C252E] hover:bg-[#EEF0F2]"
          >
            <X aria-hidden className="size-4" />
          </button>
        )}
      </header>

      {daybook && <DaybookFilterRow daybook={daybook} partyOptions={parties} />}
      {daybook && <StatusChips daybook={daybook} counts={countData} />}

      {canSelect && items.length > 0 && (
        <div className="flex items-center gap-3 border-b border-[#E3E6EA] px-5 py-3 text-[13px] text-[#6B7480]">
          <DaybookCheckbox label="Select all" state={selectAllState(selected, loadedIds)} onChange={selectAll} />
          <span aria-hidden className="flex-1">
            Select all
          </span>
          <span aria-live="polite">{total !== undefined ? documentsText(total) : ""}</span>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {pending ? (
          <p className="py-16 text-center text-sm text-[#6B7480]">Loading…</p>
        ) : failed ? (
          <p className="py-16 text-center text-sm text-[#E5484D]">{state.errorMessage}</p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-4 py-20 text-sm text-[#6B7480]">
            <DaybookEmptyIcon className="size-12 text-[#1C252E]" />
            {emptyText}
          </div>
        ) : (
          <ul aria-label="Documents">
            {items.map((item) => {
              const mark = dot(item.status);
              const isSelected = selected.includes(item.id);
              const blocked = !isSelected && atCap;
              return (
                <li key={item.id} className={cx("flex items-center gap-3 px-5", isSelected ? "bg-[#E6F1F1]" : "hover:bg-[#F6F7F8]")}>
                  {canSelect && (
                    <DaybookCheckbox
                      label={`Select ${item.docNo}`}
                      state={isSelected ? "checked" : "unchecked"}
                      disabled={blocked}
                      title={blocked ? CAP_TEXT : undefined}
                      onChange={() => daybook?.dispatch({ type: "toggle", id: item.id })}
                    />
                  )}
                  <Link href={href(item.id)} className="flex min-w-0 flex-1 items-start gap-3 py-2.5 text-left">
                    <span role="img" aria-label={mark.label} title={mark.label} className={`mt-1.5 size-2 shrink-0 rounded-full ${mark.className}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm text-[#1C252E]">{item.docNo}</span>
                      <span className="block truncate text-xs text-[#6B7480]">{item.name}</span>
                      {item.note && (
                        <span className={`block text-xs break-words ${item.status === "REJECTED" ? "text-[#B42318]" : "text-[#B45309]"}`}>{item.note}</span>
                      )}
                    </span>
                    <span className="mt-0.5 shrink-0 text-xs text-[#6B7480]">{shortDate(item.docDate)}</span>
                  </Link>
                </li>
              );
            })}
            {state.isError && (
              <li role="alert" className="px-5 pt-2 text-center text-xs text-[#E5484D]">
                {LOAD_MORE_ERROR}
              </li>
            )}
            {state.hasMore && (
              <li className="py-3 text-center">
                <button
                  type="button"
                  onClick={state.onLoadMore}
                  disabled={state.loadingMore}
                  className="h-9 rounded-lg border border-[#E3E6EA] px-4 text-sm text-[#1C252E] hover:bg-[#F6F7F8] disabled:opacity-50"
                >
                  {state.loadingMore ? "Loading…" : "Load more"}
                </button>
              </li>
            )}
          </ul>
        )}
      </div>

      {canSelect && selected.length > 0 && (
        <footer className="flex items-center gap-3 border-t border-[#E3E6EA] px-5 py-3">
          <span aria-live="polite" className="flex-1 text-sm font-semibold text-[#1C252E]">
            {selected.length} selected
          </span>
          <button
            type="button"
            onClick={() => daybook?.dispatch({ type: "clear" })}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-[#1C252E] hover:bg-[#F6F7F8]"
          >
            <X aria-hidden className="size-4" /> Clear
          </button>
          <button
            type="button"
            onClick={print}
            disabled={printJob !== null}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0E5E63] px-4 text-sm font-medium text-white hover:bg-[#0B4B4F] disabled:opacity-50"
          >
            <Printer aria-hidden className="size-[18px]" /> Print report
          </button>
        </footer>
      )}

      {printJob && daybook && (
        <StockCardPrintView>
          <DaybookPrintContent config={daybook.config} rows={printJob.rows} scope={printJob.scope} printedAt={printJob.printedAt} />
        </StockCardPrintView>
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </section>
  );
}
