/**
 * Account › Account Outstanding › O/S Payable (os-payable UI rev 1 + rev 2 delta / SA rev 2, ADR-0064 R2; mirror of O/S
 * Receivable with Sale → Purchase, customer → vendor, receivable → payable, received → paid): pure page logic. URL
 * state, the Due-date range (presets shared with O/S Receivable), sort keys, texts, the due caption and the money texts. The server computes `overdueDays`, `status`, every company
 * value and the totals; nothing here does date arithmetic or derives a balance (data-fetching "Client rules"). The print
 * total of the printed rows is the only sum, done on exact decimals.
 */
import { DEFAULT_PAGE_SIZE, formatDecimal, PAGE_SIZES, SEARCH_MAX, totalPages, type PageSize, type SortDir } from "@/features/memo-outstanding-vendor/model";
import { add, dec, toFixed } from "@/features/quotation/lib/decimal";
import { activePreset, ALL_IN_RANGE, appliedRange, bangkokToday, DUE_PRESETS, presetRange, RANGE_FROM_LABEL, RANGE_INCOMPLETE, RANGE_LABEL, RANGE_MAX_DAYS, RANGE_TO_LABEL, rangeHint, rangeProblem, type DuePresetId, type DueRange } from "@/features/os-receivable/model";
import type { OsPayableRow, VendorOption } from "./types";

export { DEFAULT_PAGE_SIZE, PAGE_SIZES, SEARCH_MAX, totalPages };
export type { PageSize, SortDir };
/** The Due range rules and presets are the same for both reports (SA-OP-18/25 = SA-OR-18/25). */
export { activePreset, ALL_IN_RANGE, appliedRange, bangkokToday, DUE_PRESETS, presetRange, RANGE_FROM_LABEL, RANGE_INCOMPLETE, RANGE_LABEL, RANGE_MAX_DAYS, RANGE_TO_LABEL, rangeHint, rangeProblem };
export type { DuePresetId, DueRange };

/** Navigation id (sidebar / Home) and the permission catalog leaf it maps to (Q-OP-17/20). */
export const OS_PAYABLE_NAV_ID = "os-payable";
export const OS_PAYABLE_MENU_KEY = "outstanding-payable";
export const OS_PAYABLE_HREF = "/account/account-outstanding/payable";
export const PURCHASE_MENU_KEY = "purchase";
export const PAYABLE_MENU_KEY = "payable";
export const purchaseHref = (id: string) => `/purchase-order/purchase/${encodeURIComponent(id)}`;
export const payableHref = (id: string) => `/account/payable/${encodeURIComponent(id)}`;

/**
 * Query-key root of the report (api-contract suggested keys, Q-OP-23/24). The data comes from master tRPC `osPayable.*`
 * through the typed client under these keys, so Refresh and the `payable` / `purchase` notifications
 * (features/notifications/api.ts) invalidate the whole report at once.
 */
export const OS_PAYABLE_QUERY_KEY = ["master", "os-payable"] as const;

export const PAGE_TITLE = "O/S Payable";
export const NO_ACCESS = "You don't have access to O/S Payable.";
export const SEARCH_PLACEHOLDER = "Search purchase no., vendor, stone code";
export const LIST_ERROR = "Couldn't load O/S Payable. Try again.";
export const BUSY_ERROR = "The report is busy. Try again in a moment.";
export const EMPTY_TEXT = "No purchases waiting for payment.";
export const EMPTY_FILTERED_TEXT = "No purchases match these filters.";
export const PAYABLES_EMPTY = "No payables yet for this purchase.";
export const PAYABLES_ERROR = "Couldn't load payables.";
export const VENDORS_ERROR = "Couldn't load vendors.";
export const NO_RATE = "No exchange rate";
export const EXPAND_TOOLTIP = "View payables for this purchase";

/** The server answers `page` above 200 with VALIDATION_ERROR (api-contract). */
export const PAGE_MAX = 200;
export const VENDOR_FILTER_MAX = 50;
/** `osPayable.payables` accepts at most 25 Purchases per call. */
export const PAYABLE_PURCHASES_MAX = 25;
export const PAYABLES_STALE_MS = 30_000;
// ---- URL state ----

/** Status filter (SA-OP-21 / UI delta 4): `all` is the default; `notSettled` / `settled` only while a Due range is applied. */
export const STATUS_FILTERS = ["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABEL: Record<StatusFilter, string> = { all: "Not settled", notSettled: "Not settled", overdue: "Overdue", open: "Upcoming", dueIn7Days: "Due in 7 days", settled: "Settled" };
export const DEFAULT_STATUS: StatusFilter = "all";
const RANGE_ONLY_STATUSES: readonly StatusFilter[] = ["notSettled", "settled"];
export const isRangeOnlyStatus = (status: StatusFilter) => RANGE_ONLY_STATUSES.includes(status);

/** Contract sort keys (api-contract `OsPayableSort`); there is no status key, so the Status column is not sortable. */
export const SORT_KEYS = ["dueDate", "docNo", "docDate", "vendor", "amount", "paid", "balance"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** Server default (Q-OP-13): Due date ascending, then Document, so the most overdue come first. */
export const DEFAULT_SORT: { key: SortKey; dir: SortDir } = { key: "dueDate", dir: "asc" };

export type ListState = {
  q: string;
  status: StatusFilter;
  vendorIds: string[];
  dueFrom: string;
  dueTo: string;
  sort: SortKey | null;
  dir: SortDir;
  page: number;
  pageSize: PageSize;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const emptyListState = (): ListState => ({ q: "", status: DEFAULT_STATUS, vendorIds: [], dueFrom: "", dueTo: "", sort: null, dir: "asc", page: 1, pageSize: DEFAULT_PAGE_SIZE });

type Params = Pick<URLSearchParams, "get">;

/** Reads the state from URL search params; anything malformed falls back to its default, never to an error. Revision 1 `from` / `to` are ignored. */
export function parseListState(params: Params): ListState {
  const state = emptyListState();
  state.q = (params.get("q") ?? "").slice(0, SEARCH_MAX);
  const status = params.get("status") ?? "";
  state.status = (STATUS_FILTERS as readonly string[]).includes(status) ? (status as StatusFilter) : DEFAULT_STATUS;
  state.vendorIds = [...new Set((params.get("vendorIds") ?? "").split(",").filter((id) => UUID.test(id)))].slice(0, VENDOR_FILTER_MAX);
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
  if (state.vendorIds.length) params.set("vendorIds", state.vendorIds.join(","));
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

type FilterPatch = Partial<Pick<ListState, "q" | "status" | "vendorIds" | "dueFrom" | "dueTo">>;

/** A filter change goes back to page 1; a range that loses an end resets `notSettled` / `settled` to the default (UI delta 4). */
export function withFilters(state: ListState, patch: FilterPatch): ListState {
  const next = { ...state, ...patch, page: 1 };
  if (isRangeOnlyStatus(next.status) && !(next.dueFrom && next.dueTo)) next.status = DEFAULT_STATUS;
  return next;
}

export const hasFilters = (state: ListState) => state.q.trim() !== "" || state.status !== DEFAULT_STATUS || state.vendorIds.length > 0 || state.dueFrom !== "" || state.dueTo !== "";

/** Clear filters: search, status, vendors and the Due range; the sort stays. */
export const clearFilters = (state: ListState): ListState => ({ ...state, q: "", status: DEFAULT_STATUS, vendorIds: [], dueFrom: "", dueTo: "", page: 1 });

export const activeSort = (state: ListState) => (state.sort ? { key: state.sort, dir: state.dir } : DEFAULT_SORT);

/** Header click: the same column flips direction, another column starts ascending; back to page 1. */
export function toggleSort(state: ListState, key: SortKey): ListState {
  const current = activeSort(state);
  const dir: SortDir = current.key === key && current.dir === "asc" ? "desc" : "asc";
  return { ...state, sort: key, dir, page: 1 };
}

/** The status the server gets: `notSettled` / `settled` only with an applied range. */
export const effectiveStatus = (state: ListState): StatusFilter => (isRangeOnlyStatus(state.status) && !appliedRange(state) ? DEFAULT_STATUS : state.status);

/** The page after a filter left fewer pages than the URL asks for: back to page 1; `null` when nothing changes. */
export function pageToClamp(page: number, total: number, pageSize: number): number | null {
  return page > 1 && total >= 0 && page > totalPages(total, pageSize) ? 1 : null;
}

/** Input of `osPayable.rows` (api-contract `OsPayableQuery`, strict; JSON arrays; empty and default values left out). */
export type OsPayableRowsInput = {
  q?: string;
  vendorIds?: string[];
  status?: StatusFilter;
  dueFrom?: string;
  dueTo?: string;
  sort?: SortKey;
  dir?: SortDir;
  page: number;
  pageSize: PageSize;
};

export function toInput(state: ListState): OsPayableRowsInput {
  const input: OsPayableRowsInput = { page: state.page, pageSize: state.pageSize };
  const q = state.q.trim();
  if (q) input.q = q.slice(0, SEARCH_MAX);
  if (state.vendorIds.length) input.vendorIds = state.vendorIds.slice(0, VENDOR_FILTER_MAX);
  const status = effectiveStatus(state);
  if (status !== DEFAULT_STATUS) input.status = status;
  const range = appliedRange(state);
  if (range) {
    input.dueFrom = range.dueFrom;
    input.dueTo = range.dueTo;
  }
  if (state.sort) {
    input.sort = state.sort;
    input.dir = state.dir;
  }
  return input;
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

/** Caption under the Due date from the server's `overdueDays` (> 0 overdue, 0 due today, < 0 days until due; Q-OP-08). */
export function dueCaption(overdueDays: number): { text: string; tone: DueTone } {
  if (overdueDays > 0) return { text: `${days(overdueDays)} overdue`, tone: "overdue" };
  if (overdueDays === 0) return { text: "Due today", tone: "soon" };
  const until = -overdueDays;
  return { text: `in ${days(until)}`, tone: until <= 7 ? "soon" : "later" };
}

/** "3 lines · RB-OV-1 +1" (Q-OP-21); the stone part is left out when the Purchase has none. */
export function lineSummary(row: Pick<OsPayableRow, "lineCount" | "firstStoneCode" | "extraStoneCodes">): string {
  const lines = `${row.lineCount} ${row.lineCount === 1 ? "line" : "lines"}`;
  const stone = row.firstStoneCode.trim();
  if (!stone) return lines;
  return `${lines} · ${stone}${row.extraStoneCodes > 0 ? ` +${row.extraStoneCodes}` : ""}`;
}

/** lineSummary split for display: the count ("3 lines", translated on screen) and the stone part (data, shown as given). */
export function lineSummaryParts(row: Pick<OsPayableRow, "lineCount" | "firstStoneCode" | "extraStoneCodes">): { count: string; stone: string } {
  const count = `${row.lineCount} ${row.lineCount === 1 ? "line" : "lines"}`;
  return { count, stone: lineSummary(row).slice(count.length) };
}

export const STATUS_LABEL: Readonly<Record<string, string>> = { OVERDUE: "Overdue", OPEN: "Upcoming", SETTLED: "Paid" };

/** A fully paid Purchase (rev 2, listed only with a Due range): Balance "-", no pending line, no due caption. */
export const isSettled = (row: Pick<OsPayableRow, "status">) => row.status === "SETTLED";
export const PAYABLE_STATUS_LABEL: Readonly<Record<string, string>> = { APPROVED: "Approved", PENDING_APPROVAL: "Pending approval", REVISION_REQUESTED: "Revision requested" };
/** Unknown values render as their own text (data-fetching "Client rules"). */
export const labelOf = (labels: Readonly<Record<string, string>>, value: string) => (Object.hasOwn(labels, value) ? labels[value] : value);

export const isZero = (value: string) => /^-?0*(\.0*)?$/.test(value.trim());

/** Rate text: at least 2 decimals, trailing zeros beyond them dropped ("35.000000" → "35.00", "35.125000" → "35.125"). */
export const rateText = (rate: string) => formatDecimal(rate, 2);

/** The row has company values (Purchase currency is the company's, or it has a rate; Q-OP-09). */
export const hasRate = (row: Pick<OsPayableRow, "rate" | "amount">) => row.rate !== null && row.amount !== null;

/** The Purchase is in another currency than the company's: the Amount cell gets "{x} {CUR} @ {rate}". */
export function isForeign(row: Pick<OsPayableRow, "currency" | "rate">, companyCurrency: string | null): boolean {
  if (companyCurrency) return row.currency !== companyCurrency;
  return row.rate !== null && dec(row.rate) !== dec("1");
}

export type Money = (value: string) => string;

/** Amount line 2 for a foreign Purchase: "1,000.00 USD @ 35.00"; "" otherwise. */
export function foreignCaption(row: OsPayableRow, companyCurrency: string | null, money: Money): string {
  if (!hasRate(row) || !isForeign(row, companyCurrency) || row.rate === null) return "";
  return `${money(row.amountDoc)} ${row.currency} @ ${rateText(row.rate)}`;
}

/** Paid cell: "-" when nothing approved yet (D). */
export const paidText = (value: string, money: Money) => (isZero(value) ? "-" : money(value));

/** "+ 3,500.00 pending" under Paid when pending / revision-requested payables hold an amount (Q-OP-06). */
export const pendingCaption = (value: string | null, money: Money) => (value === null || isZero(value) ? "" : `+ ${money(value)} pending`);

/** Values of a row in the company currency, or in the Purchase currency (with its code) when it has no rate (Q-OP-09). */
export function rowValues(row: OsPayableRow, money: Money) {
  const values = currencyValues(row, money);
  return isSettled(row) ? { ...values, pending: "", balance: "-" } : values;
}

function currencyValues(row: OsPayableRow, money: Money) {
  if (hasRate(row)) {
    return { amount: money(row.amount ?? "0"), paid: paidText(row.paid ?? "0", money), pending: pendingCaption(row.pending, money), balance: money(row.balance ?? "0"), noRate: false };
  }
  const cur = (value: string) => `${money(value)} ${row.currency}`;
  return {
    amount: cur(row.amountDoc),
    paid: isZero(row.paidDoc) ? "-" : cur(row.paidDoc),
    pending: isZero(row.pendingDoc) ? "" : `+ ${cur(row.pendingDoc)} pending`,
    balance: cur(row.balanceDoc),
    noRate: true,
  };
}

/** Muted child row when the server capped a Purchase's payables (api-contract `truncated`, ≤ 100 per Purchase). */
export const truncatedNote = (shown: number) => `Showing the first ${shown} payables. Open the purchase to see all.`;

export const excludedCaption = (n: number) => (n > 0 ? `Excludes ${n} ${n === 1 ? "purchase" : "purchases"} without an exchange rate` : "");

/** Vendor filter label (Q-OP-02): "All vendors", the one name, or "{n} vendors". */
export function vendorFilterLabel(selected: readonly string[], vendors: readonly VendorOption[] | undefined): string {
  if (selected.length === 0) return "All vendors";
  if (selected.length === 1) return vendors?.find((entry) => entry.id === selected[0])?.name || "1 vendor";
  return `${selected.length} vendors`;
}

/**
 * Vendors the filter lists: the options of the current range plus every selected vendor the new list lacks (its last
 * known entry, else its id), so a selection made before a range change can still be seen and cleared (FE-OP-015).
 */
export function withSelectedVendors(vendors: readonly VendorOption[] | undefined, selected: readonly string[], known: ReadonlyMap<string, VendorOption>): VendorOption[] | undefined {
  if (!vendors) return undefined;
  const listed = new Set(vendors.map((entry) => entry.id));
  const missing = selected.filter((id) => !listed.has(id)).map((id) => known.get(id) ?? { id, code: "", name: id });
  return missing.length ? [...vendors, ...missing] : [...vendors];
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
export function printFilters(state: ListState, vendors: readonly VendorOption[] | undefined): string[] {
  const lines: string[] = [];
  if (state.q.trim()) lines.push(`Search: ${state.q.trim()}`);
  const range = appliedRange(state);
  const status = effectiveStatus(state);
  if (status !== DEFAULT_STATUS) lines.push(`Status: ${statusLabel(status, range !== null)}`);
  if (state.vendorIds.length) {
    const names = state.vendorIds.map((id) => vendors?.find((entry) => entry.id === id)?.name || id);
    lines.push(`Vendors: ${names.join(", ")}`);
  }
  if (range) lines.push(`Due: ${formatShortDate(range.dueFrom)} – ${formatShortDate(range.dueTo)}`);
  return lines;
}

/** Total of the printed rows (T-10): company values only; rows without a rate are counted as excluded. */
export function printTotals(rows: readonly OsPayableRow[]) {
  const priced = rows.filter(hasRate);
  const sum = (pick: (row: OsPayableRow) => string | null) => toFixed(add(...priced.map((row) => dec(pick(row) ?? "0"))), 2);
  return { amount: sum((row) => row.amount), paid: sum((row) => row.paid), pending: sum((row) => row.pending), balance: sum((row) => row.balance), excluded: rows.length - priced.length };
}
