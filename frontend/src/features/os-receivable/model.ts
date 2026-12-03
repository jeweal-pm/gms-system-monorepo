/**
 * Account › Account Outstanding › O/S Receivable (os-receivable UI rev 1 / SA rev 1, ADR-0063): pure page logic. URL
 * state, sort keys, texts, the due caption and the money texts. The server computes `overdueDays`, `status`, every company
 * value and the totals; nothing here does date arithmetic or derives a balance (data-fetching "Client rules"). The print
 * total of the printed rows is the only sum, done on exact decimals.
 */
import { DEFAULT_PAGE_SIZE, formatDecimal, PAGE_SIZES, SEARCH_MAX, totalPages, type PageSize, type SortDir } from "@/features/memo-outstanding-vendor/model";
import { add, dec, toFixed } from "@/features/quotation/lib/decimal";
import type { CustomerOption, OsReceivableRow } from "./types";

export { DEFAULT_PAGE_SIZE, PAGE_SIZES, SEARCH_MAX, totalPages };
export type { PageSize, SortDir };

/** Navigation id (sidebar / Home) and the permission catalog leaf it maps to (Q-OR-17/20). */
export const OS_RECEIVABLE_NAV_ID = "os-receivable";
export const OS_RECEIVABLE_MENU_KEY = "outstanding-receivable";
export const OS_RECEIVABLE_HREF = "/account/account-outstanding/receivable";
export const SALE_MENU_KEY = "sale";
export const RECEIVABLE_MENU_KEY = "receivable";
export const saleHref = (id: string) => `/sale/sale/${encodeURIComponent(id)}`;
export const receivableHref = (id: string) => `/account/receivable/${encodeURIComponent(id)}`;

export const PAGE_TITLE = "O/S Receivable";
export const NO_ACCESS = "You don't have access to O/S Receivable.";
export const SEARCH_PLACEHOLDER = "Search sale no., customer, stone code";
export const LIST_ERROR = "Couldn't load O/S Receivable. Try again.";
export const BUSY_ERROR = "The report is busy. Try again in a moment.";
export const EMPTY_TEXT = "No sales waiting for payment.";
export const EMPTY_FILTERED_TEXT = "No sales match these filters.";
export const RECEIVABLES_EMPTY = "No receivables yet for this sale.";
export const RECEIVABLES_ERROR = "Couldn't load receivables.";
export const CUSTOMERS_ERROR = "Couldn't load customers.";
export const NO_RATE = "No exchange rate";
export const EXCEL_UNAVAILABLE = "Excel export isn't available yet";
export const EXPAND_TOOLTIP = "View receivables for this sale";

/** The server answers `page` above 200 with VALIDATION_ERROR (api-contract). */
export const PAGE_MAX = 200;
export const CUSTOMER_FILTER_MAX = 50;
/** `GET /os-receivable/receivables` accepts at most 25 Sales per call. */
export const RECEIVABLE_SALES_MAX = 25;
export const RECEIVABLES_STALE_MS = 30_000;
/** Doc-date range limit (api-contract `range_too_long`). */
export const RANGE_MAX_DAYS = 366;

// ---- URL state ----

export const STATUS_FILTERS = ["notSettled", "overdue", "open", "dueIn7Days"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABEL: Record<StatusFilter, string> = { notSettled: "Not settled", overdue: "Overdue", open: "Open", dueIn7Days: "Due in 7 days" };
export const DEFAULT_STATUS: StatusFilter = "notSettled";

/** Contract sort keys (api-contract `OsReceivableSort`); there is no status key, so the Status column is not sortable. */
export const SORT_KEYS = ["dueDate", "docNo", "docDate", "customer", "amount", "received", "balance"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** Server default (Q-OR-13): Due date ascending, then Document, so the most overdue come first. */
export const DEFAULT_SORT: { key: SortKey; dir: SortDir } = { key: "dueDate", dir: "asc" };

export type ListState = {
  q: string;
  status: StatusFilter;
  customerIds: string[];
  from: string;
  to: string;
  sort: SortKey | null;
  dir: SortDir;
  page: number;
  pageSize: PageSize;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyListState = (): ListState => ({ q: "", status: DEFAULT_STATUS, customerIds: [], from: "", to: "", sort: null, dir: "asc", page: 1, pageSize: DEFAULT_PAGE_SIZE });

type Params = Pick<URLSearchParams, "get">;

/** Reads the state from URL search params; anything malformed falls back to its default, never to an error. */
export function parseListState(params: Params): ListState {
  const state = emptyListState();
  state.q = (params.get("q") ?? "").slice(0, SEARCH_MAX);
  const status = params.get("status") ?? "";
  state.status = (STATUS_FILTERS as readonly string[]).includes(status) ? (status as StatusFilter) : DEFAULT_STATUS;
  state.customerIds = [...new Set((params.get("customerIds") ?? "").split(",").filter((id) => UUID.test(id)))].slice(0, CUSTOMER_FILTER_MAX);
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  state.from = ISO_DATE.test(from) ? from : "";
  state.to = ISO_DATE.test(to) ? to : "";
  const sort = params.get("sort") ?? "";
  state.sort = (SORT_KEYS as readonly string[]).includes(sort) ? (sort as SortKey) : null;
  state.dir = params.get("dir") === "desc" ? "desc" : "asc";
  const page = Number(params.get("page"));
  state.page = Number.isInteger(page) && page >= 1 && page <= PAGE_MAX ? page : 1;
  const size = Number(params.get("size"));
  state.pageSize = (PAGE_SIZES as readonly number[]).includes(size) ? (size as PageSize) : DEFAULT_PAGE_SIZE;
  return state;
}

/** State → URL search string (defaults omitted, so a plain visit keeps a clean URL). */
export function stateToSearch(state: ListState): string {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set("q", state.q.trim());
  if (state.status !== DEFAULT_STATUS) params.set("status", state.status);
  if (state.customerIds.length) params.set("customerIds", state.customerIds.join(","));
  if (state.from) params.set("from", state.from);
  if (state.to) params.set("to", state.to);
  if (state.sort) {
    params.set("sort", state.sort);
    if (state.dir === "desc") params.set("dir", "desc");
  }
  if (state.page > 1) params.set("page", String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) params.set("size", String(state.pageSize));
  return params.toString();
}

type FilterPatch = Partial<Pick<ListState, "q" | "status" | "customerIds" | "from" | "to">>;

/** A filter change goes back to page 1. */
export const withFilters = (state: ListState, patch: FilterPatch): ListState => ({ ...state, ...patch, page: 1 });

export const hasFilters = (state: ListState) => state.q.trim() !== "" || state.status !== DEFAULT_STATUS || state.customerIds.length > 0 || state.from !== "" || state.to !== "";

/** Clear filters: search, status, customers and dates; the sort stays. */
export const clearFilters = (state: ListState): ListState => ({ ...state, q: "", status: DEFAULT_STATUS, customerIds: [], from: "", to: "", page: 1 });

export const activeSort = (state: ListState) => (state.sort ? { key: state.sort, dir: state.dir } : DEFAULT_SORT);

/** Header click: the same column flips direction, another column starts ascending; back to page 1. */
export function toggleSort(state: ListState, key: SortKey): ListState {
  const current = activeSort(state);
  const dir: SortDir = current.key === key && current.dir === "asc" ? "desc" : "asc";
  return { ...state, sort: key, dir, page: 1 };
}

/** Date-range problem shown under Start → Due (error-handling); while one is shown no request is sent. */
export function rangeProblem(from: string, to: string): string | null {
  if (!from || !to) return null;
  if (to < from) return "Start must be on or before Due.";
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  return days > RANGE_MAX_DAYS ? `Choose a range of ${RANGE_MAX_DAYS} days or less.` : null;
}

/** The page after a filter left fewer pages than the URL asks for: back to page 1; `null` when nothing changes. */
export function pageToClamp(page: number, total: number, pageSize: number): number | null {
  return page > 1 && total >= 0 && page > totalPages(total, pageSize) ? 1 : null;
}

/** Query of `GET /os-receivable/rows` (api-contract `OsReceivableQuery`; empty and default values left out). */
export function toQuery(state: ListState): Record<string, string | number> {
  const query: Record<string, string | number> = {};
  const q = state.q.trim();
  if (q) query.q = q.slice(0, SEARCH_MAX);
  if (state.customerIds.length) query.customerIds = state.customerIds.slice(0, CUSTOMER_FILTER_MAX).join(",");
  if (state.status !== DEFAULT_STATUS) query.status = state.status;
  if (!rangeProblem(state.from, state.to)) {
    if (state.from) query.from = state.from;
    if (state.to) query.to = state.to;
  }
  if (state.sort) {
    query.sort = state.sort;
    query.dir = state.dir;
  }
  query.page = state.page;
  query.pageSize = state.pageSize;
  return query;
}

/** Row number across pages. */
export const rowNumber = (page: number, pageSize: number, index: number) => (page - 1) * pageSize + index + 1;

// ---- display ----

/** "2026-12-01" → "01/12/26" (table, D). */
export function formatShortDate(iso: string): string {
  const match = /^\d{2}(\d{2})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

/** "2026-12-01" → "01/12/2026" (print). */
export function formatLongDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : iso;
}

export type DueTone = "overdue" | "soon" | "later";
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** Caption under the Due date from the server's `overdueDays` (> 0 overdue, 0 due today, < 0 days until due; Q-OR-08). */
export function dueCaption(overdueDays: number): { text: string; tone: DueTone } {
  if (overdueDays > 0) return { text: `${days(overdueDays)} overdue`, tone: "overdue" };
  if (overdueDays === 0) return { text: "Due today", tone: "soon" };
  const until = -overdueDays;
  return { text: `in ${days(until)}`, tone: until <= 7 ? "soon" : "later" };
}

/** "3 lines · RB-OV-1 +1" (Q-OR-21); the stone part is left out when the Sale has none. */
export function lineSummary(row: Pick<OsReceivableRow, "lineCount" | "firstStoneCode" | "extraStoneCodes">): string {
  const lines = `${row.lineCount} ${row.lineCount === 1 ? "line" : "lines"}`;
  const stone = row.firstStoneCode.trim();
  if (!stone) return lines;
  return `${lines} · ${stone}${row.extraStoneCodes > 0 ? ` +${row.extraStoneCodes}` : ""}`;
}

export const STATUS_LABEL: Readonly<Record<string, string>> = { OVERDUE: "Overdue", OPEN: "Open" };
export const RECEIVABLE_STATUS_LABEL: Readonly<Record<string, string>> = { APPROVED: "Approved", PENDING_APPROVAL: "Pending approval", REVISION_REQUESTED: "Revision requested" };
/** Unknown values render as their own text (data-fetching "Client rules"). */
export const labelOf = (labels: Readonly<Record<string, string>>, value: string) => (Object.hasOwn(labels, value) ? labels[value] : value);

export const isZero = (value: string) => /^-?0*(\.0*)?$/.test(value.trim());

/** Rate text: at least 2 decimals, trailing zeros beyond them dropped ("35.000000" → "35.00", "35.125000" → "35.125"). */
export const rateText = (rate: string) => formatDecimal(rate, 2);

/** The row has company values (Sale currency is the company's, or it has a rate; Q-OR-09). */
export const hasRate = (row: Pick<OsReceivableRow, "rate" | "amount">) => row.rate !== null && row.amount !== null;

/** The Sale is in another currency than the company's: the Amount cell gets "{x} {CUR} @ {rate}". */
export function isForeign(row: Pick<OsReceivableRow, "currency" | "rate">, companyCurrency: string | null): boolean {
  if (companyCurrency) return row.currency !== companyCurrency;
  return row.rate !== null && dec(row.rate) !== dec("1");
}

export type Money = (value: string) => string;

/** Amount line 2 for a foreign Sale: "1,000.00 USD @ 35.00"; "" otherwise. */
export function foreignCaption(row: OsReceivableRow, companyCurrency: string | null, money: Money): string {
  if (!hasRate(row) || !isForeign(row, companyCurrency) || row.rate === null) return "";
  return `${money(row.amountDoc)} ${row.currency} @ ${rateText(row.rate)}`;
}

/** Received cell: "-" when nothing approved yet (D). */
export const receivedText = (value: string, money: Money) => (isZero(value) ? "-" : money(value));

/** "+ 3,500.00 pending" under Received when pending / revision-requested receivables hold an amount (Q-OR-06). */
export const pendingCaption = (value: string | null, money: Money) => (value === null || isZero(value) ? "" : `+ ${money(value)} pending`);

/** Values of a row in the company currency, or in the Sale currency (with its code) when it has no rate (Q-OR-09). */
export function rowValues(row: OsReceivableRow, money: Money) {
  if (hasRate(row)) {
    return { amount: money(row.amount ?? "0"), received: receivedText(row.received ?? "0", money), pending: pendingCaption(row.pending, money), balance: money(row.balance ?? "0"), noRate: false };
  }
  const cur = (value: string) => `${money(value)} ${row.currency}`;
  return {
    amount: cur(row.amountDoc),
    received: isZero(row.receivedDoc) ? "-" : cur(row.receivedDoc),
    pending: isZero(row.pendingDoc) ? "" : `+ ${cur(row.pendingDoc)} pending`,
    balance: cur(row.balanceDoc),
    noRate: true,
  };
}

/** Muted child row when the server capped a Sale's receivables (api-contract `truncated`, ≤ 100 per Sale). */
export const truncatedNote = (shown: number) => `Showing the first ${shown} receivables. Open the sale to see all.`;

export const excludedCaption = (n: number) => (n > 0 ? `Excludes ${n} ${n === 1 ? "sale" : "sales"} without an exchange rate` : "");

/** Customer filter label (Q-OR-02): "All customers", the one name, or "{n} customers". */
export function customerFilterLabel(selected: readonly string[], customers: readonly CustomerOption[] | undefined): string {
  if (selected.length === 0) return "All customers";
  if (selected.length === 1) return customers?.find((entry) => entry.id === selected[0])?.name || "1 customer";
  return `${selected.length} customers`;
}

/** Status option text with its count: "Overdue (3)"; no count until the summary arrives. */
export const statusOptionLabel = (status: StatusFilter, counts: Record<StatusFilter, number> | undefined) => (counts ? `${STATUS_FILTER_LABEL[status]} (${counts[status]})` : STATUS_FILTER_LABEL[status]);

// ---- print ----

/** Print header lines (filters as applied). */
export function printFilters(state: ListState, customers: readonly CustomerOption[] | undefined): string[] {
  const lines: string[] = [];
  if (state.q.trim()) lines.push(`Search: ${state.q.trim()}`);
  if (state.status !== DEFAULT_STATUS) lines.push(`Status: ${STATUS_FILTER_LABEL[state.status]}`);
  if (state.customerIds.length) {
    const names = state.customerIds.map((id) => customers?.find((entry) => entry.id === id)?.name || id);
    lines.push(`Customers: ${names.join(", ")}`);
  }
  if (state.from || state.to) lines.push(`Doc date: ${state.from ? formatLongDate(state.from) : "…"} – ${state.to ? formatLongDate(state.to) : "…"}`);
  return lines;
}

/** Total of the printed rows (T-10): company values only; rows without a rate are counted as excluded. */
export function printTotals(rows: readonly OsReceivableRow[]) {
  const priced = rows.filter(hasRate);
  const sum = (pick: (row: OsReceivableRow) => string | null) => toFixed(add(...priced.map((row) => dec(pick(row) ?? "0"))), 2);
  return { amount: sum((row) => row.amount), received: sum((row) => row.received), pending: sum((row) => row.pending), balance: sum((row) => row.balance), excluded: rows.length - priced.length };
}
