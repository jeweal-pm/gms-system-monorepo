/**
 * Report › Aging Stock (aging-stock UI rev 1 / SA rev 1, ADR-0061): pure page logic. URL state, paging, filters and the
 * print summary are Stock Card's (imported, not copied); this file adds the routes, sort keys, texts and the aging display
 * rules. The server computes `agingDays`, `amount` and `asOf`; nothing here does date or money arithmetic (FE-AG-001/003).
 */
import {
  clearFilters,
  EXCEL_UNAVAILABLE,
  filterSummary,
  formatDate,
  formatPcs,
  formatWeight,
  hasFilters,
  pageToClamp,
  parseState,
  rangeProblem,
  rowNumber,
  SEARCH_MAX,
  specLine,
  stateToSearch,
  toggleSort,
  toQuery as reportQuery,
  withFilters,
  type ReportState,
  type SortDir,
} from "@/features/stock-card/model";

export { clearFilters, EXCEL_UNAVAILABLE, filterSummary, formatDate, formatPcs, formatWeight, hasFilters, pageToClamp, rangeProblem, rowNumber, SEARCH_MAX, specLine, stateToSearch, toggleSort, withFilters };
export type { ReportState, SortDir };

export const AGING_STOCK_MENU_KEY = "aging-stock";
export const AGING_STOCK_HREF = "/report/aging-stock";
export const LOAD_TO_STOCK_MENU_KEY = "load-to-stock";
/** Q-AG-10 (owner 2026-12-01): Load no. opens the Load to Stock document. */
export const loadToStockHref = (loadId: string) => `/inventory/load-to-stock/${encodeURIComponent(loadId)}`;

export const NO_ACCESS = "You don't have access to Aging Stock";
export const SEARCH_PLACEHOLDER = "Search stock ID, stone code, load no. or account";
export const LIST_ERROR = "Couldn't load Aging Stock.";

// ---- URL state ----

/**
 * Sort keys of the URL. `agingStart` is the Load date column (it shows the aging start date, Q-AG-03): it is sent as the
 * contract's `aging` key with the direction reversed (an older start is a longer aging). The contract's `loadDate` key
 * (original Load date) has no column, so it is not offered.
 */
export const LIST_SORT_KEYS = ["aging", "agingStart", "stockId", "loadNo", "account", "stoneCode", "balancePcs", "balanceWeightCt", "amount"] as const;
export type ListSortKey = (typeof LIST_SORT_KEYS)[number];
export type ListState = ReportState<ListSortKey>;

/** Server default (api-contract): Aging descending, the oldest stock first. */
export const DEFAULT_LIST_SORT: { key: ListSortKey; dir: SortDir } = { key: "aging", dir: "desc" };

type Params = Pick<URLSearchParams, "get">;
export const parseListState = (params: Params): ListState => parseState(params, LIST_SORT_KEYS, true);
export const activeListSort = (state: ListState) => (state.sort ? { key: state.sort, dir: state.dir } : DEFAULT_LIST_SORT);

const flip = (dir: SortDir): SortDir => (dir === "asc" ? "desc" : "asc");

/** Query of `GET /aging-stock/rows`: Stock Card's mapping, with the Load date column turned into `aging` reversed. */
export function toQuery(state: ListState): Record<string, string | number> {
  const query = reportQuery(state);
  if (state.sort === "agingStart") {
    query.sort = "aging";
    query.dir = flip(state.dir);
  }
  return query;
}

// ---- aging display (FE-AG-003) ----

/** Owner rule: strictly more than 365 days is red (365 is not). */
export const AGING_RED_AFTER = 365;
export const isOverYear = (days: number) => days > AGING_RED_AFTER;

/** Accessible name of the Aging cell; colour is not the only signal (WCAG 1.4.1). */
export function agingLabel(days: number): string {
  const base = `${formatPcs(days)} ${days === 1 ? "day" : "days"}`;
  return isOverYear(days) ? `${base}, over one year` : base;
}

/** Aging tooltip (Q-AG-03): the Load date column shows the aging start, so the original Load date is here. */
export const agingTooltip = (loadDate: string) => (loadDate ? `Loaded ${formatDate(loadDate)}` : undefined);

export const LOCATION_CHANGE = "Location change";

/**
 * Caption under the Load date (Q-AG-03): any restart is a location change (TRANSFER, or a Merge/Split whose result moved,
 * ADR-0061 D5); the original load has none.
 */
export const startCaption = (kind: string, restarted: boolean) => (restarted || (kind !== "" && kind !== "LOAD") ? LOCATION_CHANGE : "");

// ---- price (FE-AG-004) ----

const UNIT_SUFFIX: Readonly<Record<string, string>> = { CT: "/ct", PCS: "/pc" };
const SOURCE_CAPTIONS: Readonly<Record<string, string>> = { PRICE_LIST: "Price list", LAST_SALE: "Last sale" };

/** The line under the price: its source and unit ("Price list /ct"); null leaves Stock Value's own caption rules. */
export function priceSourceLabel(source: string, unit: string | null): string | null {
  const caption = Object.hasOwn(SOURCE_CAPTIONS, source) ? SOURCE_CAPTIONS[source] : "";
  if (!caption) return null;
  const suffix = unit && Object.hasOwn(UNIT_SUFFIX, unit) ? UNIT_SUFFIX[unit] : "";
  return suffix ? `${caption} ${suffix}` : caption;
}

// ---- print ----

/** Print header lines: Stock Card's summary with the date range named after the Load date (Q-AG-07). */
export const printFilters = (state: ListState) => filterSummary(state).map((line) => (line.startsWith("Date: ") ? `Load date: ${line.slice(6)}` : line));
