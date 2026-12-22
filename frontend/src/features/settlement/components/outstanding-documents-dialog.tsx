"use client";

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { shortDate } from "@/features/approve-center/model";
import { cx } from "@/features/quotation/components/ui";
import {
  pickerCell,
  pickerCheckbox,
  pickerCheckCell,
  pickerHead,
  pickerIndexCell,
  pickerRowClass,
  pickerSub,
  PickerDialog,
  PickerFooter,
  PickerFrame,
  PickerLoadMore,
  PickerMessage,
  PickerToolbar,
} from "@/features/trade-document/picker-ui";
import { useDocText } from "@/i18n/doc-text";
import {
  DEFAULT_FILTERS,
  money,
  nextSort,
  originalCurrencyText,
  rangeError,
  SEARCH_MAX,
  visibleRows,
  type OutstandingFilters,
  type OutstandingSort,
  type SettlementLabels,
  type SettlementOutstandingRow,
} from "../form";

/**
 * P-01 Outstanding Payable / Receivable (payable FE-PA-004, shared by receivable FE-RC-005): the party's approved
 * documents still open, any currency, amounts in the company currency (the original amount and rate under them when the
 * document currency differs). Server search, Doc Date range ≤ 366 days, one sort column at a time (default Doc Date,
 * newest first), 50 a page with Load more. Rows already on the form are hidden. The domain hook (`useRows`) runs the
 * query only while the dialog is open and the input is valid (`toInput` → null otherwise).
 */

type Labels = Pick<SettlementLabels, "dialogTitle" | "searchPlaceholder" | "documentNo" | "loadError" | "emptyText" | "filteredEmptyText">;

/** What the dialog reads of the domain's infinite query. */
export type OutstandingList<R> = {
  data?: { pages: readonly { items: readonly R[] }[] };
  isPending: boolean;
  isError: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  refetch: () => unknown;
  fetchNextPage: () => unknown;
};

const columns = (documentNo: string): { key: OutstandingSort; title: string; right?: boolean }[] => [
  { key: "docNo", title: documentNo },
  { key: "docDate", title: "Date" },
  { key: "dueDate", title: "Due Date" },
  { key: "grandTotal", title: "Amount", right: true },
  { key: "outstanding", title: "Outstanding", right: true },
];

export function OutstandingDocumentsDialog<R extends SettlementOutstandingRow, I>({
  labels,
  rowId,
  toInput,
  useRows,
  excluded,
  companyCurrency,
  onCancel,
  onConfirm,
}: {
  labels: Labels;
  rowId: (row: R) => string;
  /** Filters → the domain's query input; null while the range is invalid (no query). */
  toInput: (filters: OutstandingFilters) => I | null;
  /** The domain's infinite-query hook (a stable module-level hook). */
  useRows: (input: I | null) => OutstandingList<R>;
  excluded: ReadonlySet<string>;
  companyCurrency: string;
  onCancel: () => void;
  onConfirm: (rows: R[]) => void;
}) {
  const titleId = useId();
  const tx = useDocText();
  const [filters, setFilters] = useState<OutstandingFilters>(DEFAULT_FILTERS);
  const [query, setQuery] = useState(filters);
  const [selected, setSelected] = useState<Map<string, R>>(new Map());
  // Search waits 300 ms after typing (one request per pause).
  useEffect(() => {
    const timer = setTimeout(() => setQuery(filters), filters.q === query.q ? 0 : 300);
    return () => clearTimeout(timer);
  }, [filters, query.q]);
  const input = toInput(query);
  const list = useRows(input);
  const rows = useMemo(() => visibleRows(list.data?.pages, excluded, rowId), [list.data, excluded, rowId]);
  const invalidRange = rangeError(filters.from, filters.to);
  const filtered = Boolean(query.q.trim() || query.from || query.to);
  const allTicked = rows.length > 0 && rows.every((row) => selected.has(rowId(row)));

  const toggle = (row: R) =>
    setSelected((current) => {
      const next = new Map(current);
      const id = rowId(row);
      if (next.has(id)) next.delete(id);
      else next.set(id, row);
      return next;
    });
  const toggleAll = () => setSelected(allTicked ? new Map() : new Map(rows.map((row) => [rowId(row), row])));

  return (
    <PickerDialog
      titleId={titleId}
      title={labels.dialogTitle}
      onClose={onCancel}
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel();
      }}
    >
      <PickerToolbar
        selection={{ count: selected.size, total: rows.length, allSelected: allTicked, onSelectAll: () => setSelected((prev) => new Map([...prev, ...rows.map((row) => [rowId(row), row] as const)])), onClear: () => setSelected(new Map()) }}
        search={{ value: filters.q, onChange: (q) => setFilters((current) => ({ ...current, q })), placeholder: labels.searchPlaceholder, label: labels.searchPlaceholder, maxLength: SEARCH_MAX }}
        dates={{
          from: filters.from,
          to: filters.to,
          onFrom: (from) => setFilters((current) => ({ ...current, from })),
          onTo: (to) => setFilters((current) => ({ ...current, to })),
          fromLabel: "Doc Date from",
          toLabel: "Doc Date to",
        }}
      />
      {invalidRange && (
        <p role="alert" className="-mt-3 mb-3 text-right text-xs text-[#DF1016]">
          {tx(invalidRange)}
        </p>
      )}
      <PickerFrame footer={<PickerFooter count={selected.size} onCancel={onCancel} onOk={() => onConfirm([...selected.values()])} />} minWidth="min-w-[960px]">
        <thead className={pickerHead}>
          <tr>
            <th scope="col" className={pickerCheckCell}>
              <input type="checkbox" className={pickerCheckbox} aria-label="Select all" checked={allTicked} disabled={rows.length === 0} onChange={toggleAll} />
            </th>
            <th scope="col" className="w-8 py-2 text-left font-medium">#</th>
            {columns(labels.documentNo).map((column) => {
              const active = query.sort === column.key;
              const Icon = !active ? ChevronsUpDown : query.dir === "asc" ? ArrowUp : ArrowDown;
              return (
                <th key={column.key} scope="col" aria-sort={active ? (query.dir === "asc" ? "ascending" : "descending") : "none"} className={cx("px-3 py-2 font-medium", column.right && "text-right")}>
                  <button type="button" onClick={() => setFilters((current) => nextSort(current, column.key))} className={cx("inline-flex items-center gap-1.5", column.right && "flex-row-reverse")}>
                    {tx(column.title)}
                    <Icon aria-hidden className="size-3 text-gms-text-subtle" />
                  </button>
                </th>
              );
            })}
            <th scope="col" className="w-0" />
          </tr>
        </thead>
        <OutstandingBody
          labels={labels}
          rowId={rowId}
          state={{ loading: list.isPending && input !== null, error: list.isError, hasMore: list.hasNextPage, loadingMore: list.isFetchingNextPage }}
          rows={rows}
          filtered={filtered}
          selected={selected}
          companyCurrency={companyCurrency}
          onToggle={toggle}
          onRetry={() => void list.refetch()}
          onMore={() => void list.fetchNextPage()}
        />
      </PickerFrame>
    </PickerDialog>
  );
}

export type OutstandingState = { loading: boolean; error: boolean; hasMore: boolean; loadingMore: boolean };
const span = 8;

/** The dialog's rows: skeleton, error + Retry, empty / filtered empty, rows with converted amounts, Load more. */
export function OutstandingBody<R extends SettlementOutstandingRow>({
  labels,
  rowId,
  state,
  rows,
  filtered,
  selected,
  companyCurrency,
  onToggle: toggle,
  onRetry,
  onMore,
}: {
  labels: Pick<SettlementLabels, "loadError" | "emptyText" | "filteredEmptyText">;
  rowId: (row: R) => string;
  state: OutstandingState;
  rows: readonly R[];
  filtered: boolean;
  selected: ReadonlyMap<string, R>;
  companyCurrency: string;
  onToggle: (row: R) => void;
  onRetry: () => void;
  onMore: () => void;
}) {
  const tx = useDocText();
  return (
    <tbody>
      {state.loading ? (
        Array.from({ length: 5 }, (_, index) => (
          <tr key={index} aria-hidden>
            <td colSpan={span} className="px-4 py-3">
              <div className="h-8 animate-pulse rounded bg-gms-surface-sunken" />
            </td>
          </tr>
        ))
      ) : state.error ? (
        <PickerMessage span={span} error>
          {tx(labels.loadError)}{" "}
          <button type="button" onClick={onRetry} className="ml-2 font-medium text-[#0E5E63] underline">
            {tx("Retry")}
          </button>
        </PickerMessage>
      ) : rows.length === 0 ? (
        <PickerMessage span={span}>{filtered ? labels.filteredEmptyText : labels.emptyText}</PickerMessage>
      ) : (
        rows.map((row, index) => {
          const id = rowId(row);
          const checked = selected.has(id);
          const amountLine = originalCurrencyText(row.grandTotalDoc, row.currency, row.rate, companyCurrency);
          const outstandingLine = originalCurrencyText(row.outstandingDoc, row.currency, row.rate, companyCurrency);
          return (
            <tr key={id} className={pickerRowClass(checked)} onClick={() => toggle(row)}>
              <td className={pickerCheckCell} onClick={(event) => event.stopPropagation()}>
                <input type="checkbox" className={pickerCheckbox} aria-label={tx(`Select ${row.docNo}`)} checked={checked} onChange={() => toggle(row)} />
              </td>
              <td className={pickerIndexCell}>{index + 1}</td>
              <td className={cx(pickerCell, "font-medium")}>
                {row.docNo}
                {row.ref && <div className={pickerSub}>{row.ref}</div>}
              </td>
              <td className={pickerCell}>{shortDate(row.docDate)}</td>
              <td className={pickerCell}>{shortDate(row.dueDate)}</td>
              <td className={cx(pickerCell, "text-right tabular-nums")}>
                {money(row.grandTotal)}
                {amountLine && <div className={pickerSub}>{amountLine}</div>}
              </td>
              <td className={cx(pickerCell, "text-right font-semibold tabular-nums")}>
                {money(row.outstanding)}
                {outstandingLine && <div className={cx(pickerSub, "font-normal")}>{outstandingLine}</div>}
              </td>
              <td />
            </tr>
          );
        })
      )}
      {state.hasMore && !state.error && <PickerLoadMore span={span} loading={state.loadingMore} onMore={onMore} />}
    </tbody>
  );
}
