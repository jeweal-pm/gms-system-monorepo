import { formatMoney } from "@/lib/number-format";
import { flowDot } from "../flow-status";

/**
 * daybook-filters FE-DB-001 (ui-spec S-01…S-11, SA api-contract ADR-0065): the Daybook's pure rules — period ranges
 * on the Asia/Bangkok calendar, status chips ↔ ADR-0050 statuses, the list / counts inputs, the selection reducer and
 * the printed rows. No React, no I/O.
 */

export type DocStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";
export const DOC_STATUSES: readonly DocStatus[] = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"];

export type DaybookSort = "newest" | "oldest";
export type PeriodKey = "thisMonth" | "lastMonth" | "last3Months" | "thisYear" | "all";
export type ChipKey = "reject" | "awaiting" | "approve" | "draft";

/** `DaybookCounts` of `<router>.daybookCounts` / `GET /<path>/daybook-counts` (every key present, zero-filled). */
export type DaybookCounts = { counts: Record<DocStatus, number>; total: number };

/** The list's party filter key per document (api-contract R-1); null = the type has no party (Merge/Split, adjustments, transfers). */
export type PartyKey = "customerId" | "partyId" | "vendorId";

export const PERIOD_OPTIONS: readonly { value: PeriodKey; label: string }[] = [
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "last3Months", label: "Last 3 months" },
  { value: "thisYear", label: "This year" },
  { value: "all", label: "All time" },
];

export const SORT_OPTIONS: readonly { value: DaybookSort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "oldest", label: "Oldest" },
];

// ---- period (S-01) ----

const bangkokParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's calendar date in Asia/Bangkok. */
export function bangkokDate(now: Date): { year: number; month: number } {
  const parts = bangkokParts.formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get("year"), month: get("month") };
}

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
/** Last day of `month` (1-12), leap years included. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** `month` moved by `delta` months (may cross years). */
function shift(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

/** Inclusive `from` / `to` (ISO dates, Doc date) of a period; All time sends neither (SA Q-DBK-02). */
export function periodRange(period: PeriodKey, now: Date = new Date()): { from?: string; to?: string } {
  const { year, month } = bangkokDate(now);
  const monthEnd = iso(year, month, lastDay(year, month));
  switch (period) {
    case "thisMonth":
      return { from: iso(year, month, 1), to: monthEnd };
    case "lastMonth": {
      const last = shift(year, month, -1);
      return { from: iso(last.year, last.month, 1), to: iso(last.year, last.month, lastDay(last.year, last.month)) };
    }
    case "last3Months": {
      const start = shift(year, month, -2);
      return { from: iso(start.year, start.month, 1), to: monthEnd };
    }
    case "thisYear":
      return { from: iso(year, 1, 1), to: iso(year, 12, 31) };
    case "all":
      return {};
  }
}

// ---- status chips (S-04, Q-DB-09) ----

export const CHIP_ORDER: readonly ChipKey[] = ["reject", "awaiting", "approve", "draft"];
export const CHIP_LABEL: Record<ChipKey, string> = { reject: "Reject", awaiting: "Awaiting", approve: "Approve", draft: "Draft" };
export const CHIP_DOT: Record<ChipKey, string> = { reject: "bg-[#E5484D]", awaiting: "bg-[#F5A524]", approve: "bg-[#22C55E]", draft: "bg-[#A9B1B9]" };

/** A chip's statuses; with approval OFF a Draft is approved (green dot), so Draft merges into Approve. */
export function chipStatuses(chip: ChipKey, requireApproval: boolean): DocStatus[] {
  switch (chip) {
    case "reject":
      return ["REJECTED"];
    case "awaiting":
      return ["PENDING_APPROVAL", "REVISION_REQUESTED"];
    case "approve":
      return requireApproval ? ["APPROVED"] : ["APPROVED", "DRAFT"];
    case "draft":
      return requireApproval ? ["DRAFT"] : [];
  }
}

export function chipCount(chip: ChipKey, counts: DaybookCounts | undefined, requireApproval: boolean): number {
  if (!counts) return 0;
  return chipStatuses(chip, requireApproval).reduce((sum, status) => sum + (counts.counts[status] ?? 0), 0);
}

/** Approval OFF: no Draft chip; Reject / Awaiting only for legacy documents (count > 0). */
export function visibleChips(counts: DaybookCounts | undefined, requireApproval: boolean): ChipKey[] {
  if (requireApproval) return [...CHIP_ORDER];
  return CHIP_ORDER.filter((chip) => chip === "approve" || ((chip === "reject" || chip === "awaiting") && chipCount(chip, counts, false) > 0));
}

/**
 * The `statuses` of the list: undefined while every status is on (no filter), [] when every chip is off (the list is
 * not asked; empty state), else the statuses of the chips that are on.
 */
export function selectedStatuses(off: readonly ChipKey[], requireApproval: boolean): DocStatus[] | undefined {
  const on = new Set(CHIP_ORDER.filter((chip) => !off.includes(chip)).flatMap((chip) => chipStatuses(chip, requireApproval)));
  if (DOC_STATUSES.every((status) => on.has(status))) return undefined;
  return DOC_STATUSES.filter((status) => on.has(status));
}

/** "{n} documents" (SA-DBK-17): the counts of the selected statuses, or every count when none is filtered. */
export function documentTotal(counts: DaybookCounts | undefined, statuses: readonly DocStatus[] | undefined): number | undefined {
  if (!counts) return undefined;
  if (!statuses) return counts.total;
  return statuses.reduce((sum, status) => sum + (counts.counts[status] ?? 0), 0);
}

export const documentsText = (n: number) => (n === 1 ? "1 document" : `${n} documents`);

// ---- filters (S-01…S-05) ----

export type DaybookFilters = { period: PeriodKey; partyId: string | null; sort: DaybookSort; off: readonly ChipKey[] };
export const DEFAULT_FILTERS: DaybookFilters = { period: "thisMonth", partyId: null, sort: "newest", off: [] };

export type DaybookListFields = { from?: string; to?: string; sort: DaybookSort; statuses?: DocStatus[] } & Partial<Record<PartyKey, string>>;
export type DaybookCountsInput = { from?: string; to?: string } & Partial<Record<PartyKey, string>>;

/** `<doc>.list` filter fields (master input object; inventory turns `statuses` into a comma list). */
export function listFields(filters: DaybookFilters, partyKey: PartyKey | null, requireApproval: boolean, now?: Date): DaybookListFields {
  const statuses = selectedStatuses(filters.off, requireApproval);
  return {
    ...periodRange(filters.period, now),
    ...(partyKey && filters.partyId ? { [partyKey]: filters.partyId } : {}),
    sort: filters.sort,
    ...(statuses ? { statuses } : {}),
  };
}

/** `daybookCounts` input: period + party only (counts ignore statuses, sort and search). */
export function countsInput(filters: DaybookFilters, partyKey: PartyKey | null, now?: Date): DaybookCountsInput {
  return { ...periodRange(filters.period, now), ...(partyKey && filters.partyId ? { [partyKey]: filters.partyId } : {}) };
}

/** Inventory REST query: `statuses` as one comma-separated parameter. */
export function inventoryListQuery(fields: DaybookListFields | undefined): Record<string, string | undefined> {
  if (!fields) return {};
  const { statuses, ...rest } = fields;
  return { ...rest, statuses: statuses?.join(",") };
}

// ---- selection (S-07, Q-DB-10) ----

export const SELECTION_CAP = 100;
export const CAP_TEXT = "Up to 100 documents per report";

export type SelectionAction =
  | { type: "toggle"; id: string }
  | { type: "selectAll"; ids: readonly string[] }
  | { type: "clear" }
  /** Ids no longer in the list are dropped silently (S-12). */
  | { type: "retain"; ids: readonly string[] };

/** Selected ids in the order they were ticked; never more than the cap. */
export function selectionReducer(state: readonly string[], action: SelectionAction): readonly string[] {
  switch (action.type) {
    case "toggle":
      if (state.includes(action.id)) return state.filter((id) => id !== action.id);
      return state.length >= SELECTION_CAP ? state : [...state, action.id];
    case "selectAll":
      // Header checkbox: checked / indeterminate clears; unchecked ticks the loaded rows up to the cap.
      if (action.ids.some((id) => state.includes(id))) return [];
      return action.ids.slice(0, SELECTION_CAP);
    case "clear":
      return state.length ? [] : state;
    case "retain": {
      const keep = new Set(action.ids);
      const next = state.filter((id) => keep.has(id));
      return next.length === state.length ? state : next;
    }
  }
}

export type CheckState = "checked" | "unchecked" | "indeterminate";

/** Select all: checked when every loaded row (up to the cap) is selected, indeterminate when some. */
export function selectAllState(selected: readonly string[], loaded: readonly string[]): CheckState {
  const count = loaded.filter((id) => selected.includes(id)).length;
  if (count === 0) return "unchecked";
  return count >= Math.min(loaded.length, SELECTION_CAP) ? "checked" : "indeterminate";
}

// ---- print (S-09, S-10, Q-DB-07) ----

export type PrintSource = { id: string; docNo: string; docDate: string; status: string; name: string; grandTotal?: string | null; currency?: string | null };
export type PrintRow = { no: number; id: string; docNo: string; docDate: string; party: string; status: string; total: string | null };

/** dd/mm/yyyy from an ISO date. */
export function printDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : value;
}

/** dd/mm/yy (list rows). */
export function shortDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y.slice(-2)}` : value;
}

/** The selected rows in list order (the current sort), numbered; totals with Decimal Setup places + currency. */
export function printRows(
  items: readonly PrintSource[],
  selected: readonly string[],
  options: { hasGrandTotal: boolean; pricePlaces: number; requireApproval: boolean },
): PrintRow[] {
  const chosen = new Set(selected);
  return items
    .filter((item) => chosen.has(item.id))
    .map((item, index) => ({
      no: index + 1,
      id: item.id,
      docNo: item.docNo,
      docDate: printDate(item.docDate),
      party: item.name,
      status: flowDot(item.status, options.requireApproval).label,
      total: options.hasGrandTotal ? printTotal(item.grandTotal, item.currency, options.pricePlaces) : null,
    }));
}

export function printTotal(value: string | null | undefined, currency: string | null | undefined, pricePlaces: number): string {
  if (value === null || value === undefined || value === "") return "—";
  const amount = formatMoney(value, pricePlaces);
  return currency ? `${amount} ${currency}` : amount;
}

/** Print scope line: period · party · statuses on · "{n} documents". */
export function printScope(parts: { period: PeriodKey; partyLabel: string | null; chips: readonly ChipKey[]; off: readonly ChipKey[]; count: number }): string[] {
  const period = PERIOD_OPTIONS.find((option) => option.value === parts.period)?.label ?? "";
  const on = parts.chips.filter((chip) => !parts.off.includes(chip)).map((chip) => CHIP_LABEL[chip]);
  return [period, ...(parts.partyLabel ? [parts.partyLabel] : []), on.length === parts.chips.length ? "All statuses" : on.join(", "), documentsText(parts.count)];
}

// ---- per-type config (ui-spec "Pages in scope", api-contract party keys) ----

export type PartyKind = "customer" | "vendor";
export type DaybookConfig = {
  /** Filter-state key (one per page type). */
  key: string;
  /** Permission catalog leaf (`<leaf>:PRINT`). */
  leaf: string;
  /** Menu name; the report title is "{title} Daybook". */
  title: string;
  partyKey: PartyKey | null;
  partyKind: PartyKind | null;
  hasGrandTotal: boolean;
};

const config = (key: string, title: string, partyKey: PartyKey | null, partyKind: PartyKind | null): DaybookConfig => ({
  key,
  leaf: key,
  title,
  partyKey,
  partyKind,
  hasGrandTotal: partyKind !== null,
});

export const DAYBOOK = {
  quotation: config("quotation", "Quotation", "customerId", "customer"),
  reserve: config("reserve", "Reserve", "partyId", "customer"),
  memoReceive: config("memo-receive", "Memo Receive", "partyId", "vendor"),
  memoReturn: config("memo-return", "Memo Return", "partyId", "vendor"),
  memoOut: config("memo-out", "Memo Out", "partyId", "customer"),
  memoOutReturn: config("memo-out-return", "Memo Out Return", "partyId", "customer"),
  purchaseOrder: config("purchase-order", "Purchase Order", "partyId", "vendor"),
  purchase: config("purchase", "Purchase", "partyId", "vendor"),
  sale: config("sale", "Sale", "customerId", "customer"),
  payable: config("payable", "Payable", "vendorId", "vendor"),
  receivable: config("receivable", "Receivable", "customerId", "customer"),
  loadToStock: config("load-to-stock", "Load to Stock", "vendorId", "vendor"),
  mergeSplit: config("merge-split", "Merge/Split", null, null),
  stockTransfer: config("stock-transfer-location", "Stock Transfer Location", null, null),
  stockAdjustment: config("stock-adjustment", "Stock Adjustment", null, null),
} as const satisfies Record<string, DaybookConfig>;

export const ALL_PARTIES_LABEL: Record<PartyKind, string> = { customer: "All customers", vendor: "All vendors" };
export const PARTY_COLUMN: Record<PartyKind, string> = { customer: "Customer", vendor: "Vendor" };

export type PartyOption = { value: string; label: string };

/**
 * The party dropdown's options from a page's own options payload (already loaded by the header field): its
 * `customers` or `vendors` list of `{ id, code?, name }`. Anything else gives no options (only "All …").
 */
export function partyOptionsOf(source: unknown, kind: PartyKind | null): PartyOption[] {
  if (!kind || typeof source !== "object" || source === null) return [];
  const list = (source as Record<string, unknown>)[kind === "customer" ? "customers" : "vendors"];
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { id, code, name } = entry as { id?: unknown; code?: unknown; name?: unknown };
    if (typeof id !== "string" || typeof name !== "string" || seen.has(id)) return [];
    seen.add(id);
    return [{ value: id, label: typeof code === "string" && code ? `${code} · ${name}` : name }];
  });
}
