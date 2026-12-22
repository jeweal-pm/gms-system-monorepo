/**
 * Account › Account Outstanding › O/S Receivable (os-receivable UI rev 1 + rev 2 delta / SA rev 2, ADR-0063 R2): pure page
 * logic. URL state, the Due-date range and its presets, sort keys, texts, the due caption and the money texts. The server computes `overdueDays`, `status`, every company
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
export const EXPAND_TOOLTIP = "View receivables for this sale";

/** The server answers `page` above 200 with VALIDATION_ERROR (api-contract). */
export const PAGE_MAX = 200;
export const CUSTOMER_FILTER_MAX = 50;
/** `GET /os-receivable/receivables` accepts at most 25 Sales per call. */
export const RECEIVABLE_SALES_MAX = 25;
export const RECEIVABLES_STALE_MS = 30_000;
/** Due-date range limit (api-contract `range_too_long`). */
export const RANGE_MAX_DAYS = 366;
/** One end of the Due range alone: hint, the range is not applied (UI delta 1). */
export const RANGE_INCOMPLETE = "Choose both dates.";
export const RANGE_LABEL = "Due date";
export const RANGE_FROM_LABEL = "Due from";
export const RANGE_TO_LABEL = "Due to";

// ---- URL state ----

/** Status filter (SA-OR-21 / UI delta 4): `all` is the default; `notSettled` / `settled` only while a Due range is applied. */
export const STATUS_FILTERS = ["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABEL: Record<StatusFilter, string> = { all: "Not settled", notSettled: "Not settled", overdue: "Overdue", open: "Upcoming", dueIn7Days: "Due in 7 days", settled: "Settled" };
/** Label of `all` while a Due range is applied. */
export const ALL_IN_RANGE = "All in range";
export const DEFAULT_STATUS: StatusFilter = "all";
const RANGE_ONLY_STATUSES: readonly StatusFilter[] = ["notSettled", "settled"];
export const isRangeOnlyStatus = (status: StatusFilter) => RANGE_ONLY_STATUSES.includes(status);

/** Contract sort keys (api-contract `OsReceivableSort`); there is no status key, so the Status column is not sortable. */
export const SORT_KEYS = ["dueDate", "docNo", "docDate", "customer", "amount", "received", "balance"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** Server default (Q-OR-13): Due date ascending, then Document, so the most overdue come first. */
export const DEFAULT_SORT: { key: SortKey; dir: SortDir } = { key: "dueDate", dir: "asc" };

export type ListState = {
  q: string;
  status: StatusFilter;
  customerIds: string[];
  dueFrom: string;
  dueTo: string;
  sort: SortKey | null;
  dir: SortDir;
  page: number;
  pageSize: PageSize;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyListState = (): ListState => ({ q: "", status: DEFAULT_STATUS, customerIds: [], dueFrom: "", dueTo: "", sort: null, dir: "asc", page: 1, pageSize: DEFAULT_PAGE_SIZE });

type Params = Pick<URLSearchParams, "get">;

/** Reads the state from URL search params; anything malformed falls back to its default, never to an error. Revision 1 `from` / `to` are ignored. */
export function parseListState(params: Params): ListState {
  const state = emptyListState();
  state.q = (params.get("q") ?? "").slice(0, SEARCH_MAX);
  const status = params.get("status") ?? "";
  state.status = (STATUS_FILTERS as readonly string[]).includes(status) ? (status as StatusFilter) : DEFAULT_STATUS;
  state.customerIds = [...new Set((params.get("customerIds") ?? "").split(",").filter((id) => UUID.test(id)))].slice(0, CUSTOMER_FILTER_MAX);
  const dueFrom = params.get("dueFrom") ?? "";
  const dueTo = params.get("dueTo") ?? "";
  state.dueFrom = ISO_DATE.test(dueFrom) ? dueFrom : "";
  state.dueTo = ISO_DATE.test(dueTo) ? dueTo : "";
  if (isRangeOnlyStatus(state.status) && !(state.dueFrom && state.dueTo)) state.status = DEFAULT_STATUS;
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
  if (state.dueFrom) params.set("dueFrom", state.dueFrom);
  if (state.dueTo) params.set("dueTo", state.dueTo);
  if (state.sort) {
    params.set("sort", state.sort);
    if (state.dir === "desc") params.set("dir", "desc");
  }
  if (state.page > 1) params.set("page", String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) params.set("size", String(state.pageSize));
  return params.toString();
}

type FilterPatch = Partial<Pick<ListState, "q" | "status" | "customerIds" | "dueFrom" | "dueTo">>;

/** A filter change goes back to page 1; a range that loses an end resets `notSettled` / `settled` to the default (UI delta 4). */
export function withFilters(state: ListState, patch: FilterPatch): ListState {
  const next = { ...state, ...patch, page: 1 };
  if (isRangeOnlyStatus(next.status) && !(next.dueFrom && next.dueTo)) next.status = DEFAULT_STATUS;
  return next;
}

export const hasFilters = (state: ListState) => state.q.trim() !== "" || state.status !== DEFAULT_STATUS || state.customerIds.length > 0 || state.dueFrom !== "" || state.dueTo !== "";

/** Clear filters: search, status, customers and the Due range; the sort stays. */
export const clearFilters = (state: ListState): ListState => ({ ...state, q: "", status: DEFAULT_STATUS, customerIds: [], dueFrom: "", dueTo: "", page: 1 });

export const activeSort = (state: ListState) => (state.sort ? { key: state.sort, dir: state.dir } : DEFAULT_SORT);

/** Header click: the same column flips direction, another column starts ascending; back to page 1. */
export function toggleSort(state: ListState, key: SortKey): ListState {
  const current = activeSort(state);
  const dir: SortDir = current.key === key && current.dir === "asc" ? "desc" : "asc";
  return { ...state, sort: key, dir, page: 1 };
}

/** Due-range problem shown under Due from → Due to (error-handling); while one is shown no request is sent. */
export function rangeProblem(from: string, to: string): string | null {
  if (!from || !to) return null;
  if (to < from) return "Due from must be on or before Due to.";
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  return days > RANGE_MAX_DAYS ? `Choose a range of ${RANGE_MAX_DAYS} days or less.` : null;
}

/** "Choose both dates." while exactly one end is set; the list still loads without the range. */
export const rangeHint = (from: string, to: string): string | null => (Boolean(from) !== Boolean(to) ? RANGE_INCOMPLETE : null);

export type DueRange = { dueFrom: string; dueTo: string };

/** The range sent to the server: both ends set and valid, else `null` (no range). */
export const appliedRange = (state: Pick<ListState, "dueFrom" | "dueTo">): DueRange | null =>
  state.dueFrom && state.dueTo && !rangeProblem(state.dueFrom, state.dueTo) ? { dueFrom: state.dueFrom, dueTo: state.dueTo } : null;

/** The status the server gets: `notSettled` / `settled` only with an applied range. */
export const effectiveStatus = (state: ListState): StatusFilter => (isRangeOnlyStatus(state.status) && !appliedRange(state) ? DEFAULT_STATUS : state.status);

// ---- Due presets (UI delta 2; Asia/Bangkok calendar, Monday week start) ----

export const DUE_PRESETS = [
  { id: "thisWeek", label: "This week" },
  { id: "next7Days", label: "Next 7 days" },
  { id: "thisMonth", label: "This month" },
  { id: "nextMonth", label: "Next month" },
] as const;
export type DuePresetId = (typeof DUE_PRESETS)[number]["id"];

const bangkokDate = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's Asia/Bangkok calendar date as YYYY-MM-DD. */
export function bangkokToday(now: Date = new Date()): string {
  const parts = Object.fromEntries(bangkokDate.formatToParts(now).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const isoOf = (time: number) => new Date(time).toISOString().slice(0, 10);
const utcParts = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate(), dow: date.getUTCDay() };
};

/** The range of a preset for the given "today" (YYYY-MM-DD; injectable for tests). */
export function presetRange(id: DuePresetId, today: string): DueRange {
  const { y, m, d, dow } = utcParts(today);
  switch (id) {
    case "thisWeek": {
      const monday = d - ((dow + 6) % 7);
      return { dueFrom: isoOf(Date.UTC(y, m, monday)), dueTo: isoOf(Date.UTC(y, m, monday + 6)) };
    }
    case "next7Days":
      return { dueFrom: today, dueTo: isoOf(Date.UTC(y, m, d + 7)) };
    case "thisMonth":
      return { dueFrom: isoOf(Date.UTC(y, m, 1)), dueTo: isoOf(Date.UTC(y, m + 1, 0)) };
    case "nextMonth":
      return { dueFrom: isoOf(Date.UTC(y, m + 1, 1)), dueTo: isoOf(Date.UTC(y, m + 2, 0)) };
  }
}

/** The preset whose range equals the current one (shown pressed); `null` without "today" (server render) or a match. */
export function activePreset(state: Pick<ListState, "dueFrom" | "dueTo">, today: string): DuePresetId | null {
  if (!today || !state.dueFrom || !state.dueTo) return null;
  return DUE_PRESETS.find(({ id }) => {
    const range = presetRange(id, today);
    return range.dueFrom === state.dueFrom && range.dueTo === state.dueTo;
  })?.id ?? null;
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
  const status = effectiveStatus(state);
  if (status !== DEFAULT_STATUS) query.status = status;
  const range = appliedRange(state);
  if (range) {
    query.dueFrom = range.dueFrom;
    query.dueTo = range.dueTo;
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

/** lineSummary split for display: the count ("3 lines", translated on screen) and the stone part (data, shown as given). */
export function lineSummaryParts(row: Pick<OsReceivableRow, "lineCount" | "firstStoneCode" | "extraStoneCodes">): { count: string; stone: string } {
  const count = `${row.lineCount} ${row.lineCount === 1 ? "line" : "lines"}`;
  return { count, stone: lineSummary(row).slice(count.length) };
}

export const STATUS_LABEL: Readonly<Record<string, string>> = { OVERDUE: "Overdue", OPEN: "Upcoming", SETTLED: "Received" };

/** A fully received Sale (rev 2, listed only with a Due range): Balance "-", no pending line, no due caption. */
export const isSettled = (row: Pick<OsReceivableRow, "status">) => row.status === "SETTLED";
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
  const values = currencyValues(row, money);
  return isSettled(row) ? { ...values, pending: "", balance: "-" } : values;
}

function currencyValues(row: OsReceivableRow, money: Money) {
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

/**
 * Customers the filter lists: the options of the current range plus every selected customer the new list lacks (its last
 * known entry, else its id), so a selection made before a range change can still be seen and cleared (FE-OR-014).
 */
export function withSelectedCustomers(customers: readonly CustomerOption[] | undefined, selected: readonly string[], known: ReadonlyMap<string, CustomerOption>): CustomerOption[] | undefined {
  if (!customers) return undefined;
  const listed = new Set(customers.map((entry) => entry.id));
  const missing = selected.filter((id) => !listed.has(id)).map((id) => known.get(id) ?? { id, code: "", name: id });
  return missing.length ? [...customers, ...missing] : [...customers];
}

/** Status options: Overdue / Open / Due in 7 days always; Not settled and Settled only with an applied range. */
export const statusOptions = (ranged: boolean): StatusFilter[] => STATUS_FILTERS.filter((status) => ranged || !isRangeOnlyStatus(status));

/** Status text: `all` reads "Not settled" without a range and "All in range" with one. */
export const statusLabel = (status: StatusFilter, ranged: boolean) => (status === "all" && ranged ? ALL_IN_RANGE : STATUS_FILTER_LABEL[status]);

/** Status option text with its count: "Overdue (3)"; no count until the summary arrives. */
export const statusOptionLabel = (status: StatusFilter, counts: Record<StatusFilter, number> | undefined, ranged = false) =>
  counts ? `${statusLabel(status, ranged)} (${counts[status]})` : statusLabel(status, ranged);

// ---- print ----

/** Print header lines (filters as applied). */
export function printFilters(state: ListState, customers: readonly CustomerOption[] | undefined): string[] {
  const lines: string[] = [];
  if (state.q.trim()) lines.push(`Search: ${state.q.trim()}`);
  const range = appliedRange(state);
  const status = effectiveStatus(state);
  if (status !== DEFAULT_STATUS) lines.push(`Status: ${statusLabel(status, range !== null)}`);
  if (state.customerIds.length) {
    const names = state.customerIds.map((id) => customers?.find((entry) => entry.id === id)?.name || id);
    lines.push(`Customers: ${names.join(", ")}`);
  }
  if (range) lines.push(`Due: ${formatShortDate(range.dueFrom)} – ${formatShortDate(range.dueTo)}`);
  return lines;
}

/** Total of the printed rows (T-10): company values only; rows without a rate are counted as excluded. */
export function printTotals(rows: readonly OsReceivableRow[]) {
  const priced = rows.filter(hasRate);
  const sum = (pick: (row: OsReceivableRow) => string | null) => toFixed(add(...priced.map((row) => dec(pick(row) ?? "0"))), 2);
  return { amount: sum((row) => row.amount), received: sum((row) => row.received), pending: sum((row) => row.pending), balance: sum((row) => row.balance), excluded: rows.length - priced.length };
}
