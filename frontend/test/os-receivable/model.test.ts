import { describe, expect, it } from "vitest";
import {
  activeSort,
  clearFilters,
  customerFilterLabel,
  dueCaption,
  emptyListState,
  excludedCaption,
  foreignCaption,
  formatLongDate,
  formatShortDate,
  hasFilters,
  isForeign,
  lineSummary,
  lineSummaryParts,
  pageToClamp,
  parseListState,
  pendingCaption,
  printFilters,
  printTotals,
  rangeProblem,
  rateText,
  truncatedNote,
  receivedText,
  rowValues,
  stateToSearch,
  statusOptionLabel,
  toggleSort,
  toQuery,
  withFilters,
  activePreset,
  appliedRange,
  bangkokToday,
  effectiveStatus,
  isSettled,
  presetRange,
  rangeHint,
  statusLabel,
  statusOptions,
  withSelectedCustomers,
} from "@/features/os-receivable/model";
import { SALE_NO_RATE, SALE_THB_OVERDUE, SALE_USD } from "./fixtures";

const money = (value: string) => Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const C1 = "0192cccc-0000-4000-8000-000000000001";
const C2 = "0192cccc-0000-4000-8000-000000000002";

/** UT-OR-01 (FE-OR-001): URL state, filters, sort, paging and range rules. */
describe("UT-OR-01 URL state", () => {
  it("defaults: a clean URL, dueDate ascending, 25 per page, Not settled", () => {
    const state = parseListState(new URLSearchParams(""));
    expect(state).toEqual(emptyListState());
    expect(activeSort(state)).toEqual({ key: "dueDate", dir: "asc" });
    expect(stateToSearch(state)).toBe("");
    expect(toQuery(state)).toEqual({ page: 1, pageSize: 25 });
  });

  it("round-trips search, status, customers, dates, sort and paging", () => {
    const search = `q=SL26&status=overdue&customerIds=${C1}%2C${C2}&dueFrom=2026-01-01&dueTo=2026-06-30&sort=balance&dir=desc&page=3&size=50`;
    const state = parseListState(new URLSearchParams(search));
    expect(state).toMatchObject({ q: "SL26", status: "overdue", customerIds: [C1, C2], dueFrom: "2026-01-01", dueTo: "2026-06-30", sort: "balance", dir: "desc", page: 3, pageSize: 50 });
    expect(stateToSearch(state)).toBe(search);
    expect(toQuery(state)).toEqual({ q: "SL26", customerIds: `${C1},${C2}`, status: "overdue", dueFrom: "2026-01-01", dueTo: "2026-06-30", sort: "balance", dir: "desc", page: 3, pageSize: 50 });
  });

  it("unknown or malformed values fall back silently", () => {
    const state = parseListState(new URLSearchParams(`q=${"x".repeat(150)}&status=paid&customerIds=bad,${C1},${C1}&dueFrom=01/01/2026&sort=status&dir=up&page=201&size=30`));
    expect(state.q).toHaveLength(100);
    expect(state.status).toBe("all");
    expect(state.customerIds).toEqual([C1]);
    expect(state.dueFrom).toBe("");
    expect(state.sort).toBeNull();
    expect(state.dir).toBe("asc");
    expect(state.page).toBe(1);
    expect(state.pageSize).toBe(25);
    const many = Array.from({ length: 60 }, (_, index) => `0192cccc-0000-4000-8000-${String(index).padStart(12, "0")}`).join(",");
    expect(parseListState(new URLSearchParams(`customerIds=${many}`)).customerIds).toHaveLength(50);
  });

  it("filter changes go back to page 1; Clear filters keeps the sort", () => {
    const state = { ...parseListState(new URLSearchParams("sort=amount&page=4&status=open&q=x")) };
    expect(withFilters(state, { customerIds: [C1] }).page).toBe(1);
    expect(hasFilters(state)).toBe(true);
    const cleared = clearFilters(state);
    expect(cleared).toMatchObject({ q: "", status: "all", customerIds: [], dueFrom: "", dueTo: "", page: 1, sort: "amount" });
    expect(hasFilters(cleared)).toBe(false);
    expect(hasFilters({ ...cleared, status: "dueIn7Days" })).toBe(true);
  });

  it("sort toggles: same column flips, another starts ascending, page 1", () => {
    const base = { ...emptyListState(), page: 3 };
    const byDue = toggleSort(base, "dueDate");
    expect(byDue).toMatchObject({ sort: "dueDate", dir: "desc", page: 1 });
    expect(toggleSort(byDue, "dueDate").dir).toBe("asc");
    expect(toggleSort(byDue, "customer")).toMatchObject({ sort: "customer", dir: "asc" });
  });

  it("range rules: Due from <= Due to, at most 366 days; a bad range is not sent", () => {
    expect(rangeProblem("2026-02-01", "2026-01-01")).toBe("Due from must be on or before Due to.");
    expect(rangeProblem("2026-01-01", "2027-01-03")).toBe("Choose a range of 366 days or less.");
    expect(rangeProblem("2026-01-01", "2027-01-02")).toBeNull();
    expect(rangeProblem("2026-01-01", "")).toBeNull();
    const state = { ...emptyListState(), dueFrom: "2026-02-01", dueTo: "2026-01-01" };
    expect(toQuery(state)).not.toHaveProperty("dueFrom");
    expect(toQuery(state)).not.toHaveProperty("dueTo");
  });

  it("clamps a page past the end back to 1", () => {
    expect(pageToClamp(5, 30, 25)).toBe(1);
    expect(pageToClamp(2, 30, 25)).toBeNull();
    expect(pageToClamp(1, 0, 25)).toBeNull();
  });
});

/** UT-OR-02: due caption from the server's overdueDays (Q-OR-08). */
describe("UT-OR-02 due caption", () => {
  it("overdue red, singular day", () => {
    expect(dueCaption(1)).toEqual({ text: "1 day overdue", tone: "overdue" });
    expect(dueCaption(289)).toEqual({ text: "289 days overdue", tone: "overdue" });
  });
  it("due today and within 7 days amber, later grey", () => {
    expect(dueCaption(0)).toEqual({ text: "Due today", tone: "soon" });
    expect(dueCaption(-1)).toEqual({ text: "in 1 day", tone: "soon" });
    expect(dueCaption(-7)).toEqual({ text: "in 7 days", tone: "soon" });
    expect(dueCaption(-8)).toEqual({ text: "in 8 days", tone: "later" });
  });
  it("dates and line summary", () => {
    expect(formatShortDate("2026-02-07")).toBe("07/02/26");
    expect(formatLongDate("2026-02-07")).toBe("07/02/2026");
    expect(lineSummary(SALE_USD)).toBe("3 lines · RB-OV-1 +1");
    expect(lineSummary(SALE_THB_OVERDUE)).toBe("1 line · RU-RO-1500-011");
    expect(lineSummary({ lineCount: 2, firstStoneCode: "", extraStoneCodes: 0 })).toBe("2 lines");
    expect(lineSummaryParts(SALE_USD)).toEqual({ count: "3 lines", stone: " · RB-OV-1 +1" });
    expect(lineSummaryParts({ lineCount: 1, firstStoneCode: "", extraStoneCodes: 0 })).toEqual({ count: "1 line", stone: "" });
  });
});

/** UT-OR-03 (text part): money texts; the cells render them (components test). */
describe("UT-OR-03 money texts", () => {
  it("foreign caption with the Sale rate; none for the company currency", () => {
    expect(rateText("35.000000")).toBe("35.00");
    expect(rateText("35.125000")).toBe("35.125");
    expect(foreignCaption(SALE_USD, "THB", money)).toBe("1,000.00 USD @ 35.00");
    expect(foreignCaption(SALE_THB_OVERDUE, "THB", money)).toBe("");
    expect(isForeign(SALE_THB_OVERDUE, null)).toBe(false);
    expect(isForeign(SALE_USD, null)).toBe(true);
  });
  it('"-" for nothing received, "+ x pending" only when pending > 0', () => {
    expect(receivedText("0.00", money)).toBe("-");
    expect(receivedText("14000.00", money)).toBe("14,000.00");
    expect(pendingCaption("3500.00", money)).toBe("+ 3,500.00 pending");
    expect(pendingCaption("0.00", money)).toBe("");
    expect(pendingCaption(null, money)).toBe("");
  });
  it("no rate: Sale-currency values", () => {
    expect(rowValues(SALE_NO_RATE, money)).toEqual({ amount: "200.00 EUR", received: "-", pending: "", balance: "200.00 EUR", noRate: true });
    expect(rowValues(SALE_USD, money)).toEqual({ amount: "35,000.00", received: "14,000.00", pending: "+ 3,500.00 pending", balance: "21,000.00", noRate: false });
  });
  it("truncated note, excluded caption, filter labels", () => {
    expect(truncatedNote(100)).toBe("Showing the first 100 receivables. Open the sale to see all.");
    expect(excludedCaption(0)).toBe("");
    expect(excludedCaption(1)).toBe("Excludes 1 sale without an exchange rate");
    expect(excludedCaption(3)).toBe("Excludes 3 sales without an exchange rate");
    const customers = [{ id: C1, code: "C001", name: "Siam Jewelry" }];
    expect(customerFilterLabel([], customers)).toBe("All customers");
    expect(customerFilterLabel([C1], customers)).toBe("Siam Jewelry");
    expect(customerFilterLabel([C1, C2], customers)).toBe("2 customers");
    expect(statusOptionLabel("overdue", { all: 3, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 0, settled: 0 })).toBe("Overdue (1)");
    expect(statusOptionLabel("open", undefined)).toBe("Upcoming");
  });
  it("print: filter lines and exact totals of the printed rows", () => {
    const state = { ...emptyListState(), q: "SL", status: "overdue" as const, customerIds: [C1], dueFrom: "2026-01-01" };
    expect(printFilters(state, [{ id: C1, code: "C001", name: "Siam Jewelry" }])).toEqual(["Search: SL", "Status: Overdue", "Customers: Siam Jewelry"]);
    expect(printTotals([SALE_USD, SALE_THB_OVERDUE, SALE_NO_RATE])).toEqual({ amount: "40000.00", received: "14000.00", pending: "3500.00", balance: "26000.00", excluded: 1 });
    expect(printTotals([{ ...SALE_USD, amount: "0.10" }, { ...SALE_USD, amount: "0.20" }]).amount).toBe("0.30");
  });
});

/** UT-OR-01/02 rev 2 (SA-OR-18/21/25): Due range, status enum, settled rows, print line. */
describe("rev 2 Due range and status", () => {
  it("URL keys dueFrom / dueTo; revision 1 from / to are ignored", () => {
    const state = parseListState(new URLSearchParams("from=2026-01-01&to=2026-01-31"));
    expect(state).toEqual(emptyListState());
    expect(toQuery(state)).toEqual({ page: 1, pageSize: 25 });
  });

  it("one end alone: hint, no range sent; both ends: sent", () => {
    const half = { ...emptyListState(), dueFrom: "2026-12-01" };
    expect(rangeHint(half.dueFrom, half.dueTo)).toBe("Choose both dates.");
    expect(rangeHint("", "")).toBeNull();
    expect(appliedRange(half)).toBeNull();
    expect(toQuery(half)).not.toHaveProperty("dueFrom");
    const full = { ...half, dueTo: "2026-12-31" };
    expect(rangeHint(full.dueFrom, full.dueTo)).toBeNull();
    expect(toQuery(full)).toMatchObject({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(toQuery(full)).not.toHaveProperty("from");
  });

  it("status: all is the default and not sent; Not settled / Settled only with a range; clearing an end resets them", () => {
    expect(statusOptions(false)).toEqual(["all", "overdue", "open", "dueIn7Days"]);
    expect(statusOptions(true)).toEqual(["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"]);
    expect(statusLabel("all", false)).toBe("Not settled");
    expect(statusLabel("all", true)).toBe("All in range");
    const counts = { all: 5, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 0, settled: 2 };
    expect(statusOptionLabel("all", counts, true)).toBe("All in range (5)");
    expect(statusOptionLabel("settled", counts, true)).toBe("Settled (2)");
    const ranged = parseListState(new URLSearchParams("status=settled&dueFrom=2026-12-01&dueTo=2026-12-31"));
    expect(ranged.status).toBe("settled");
    expect(toQuery(ranged)).toMatchObject({ status: "settled" });
    expect(stateToSearch(ranged)).toContain("status=settled");
    expect(parseListState(new URLSearchParams("status=notSettled&dueFrom=2026-12-01&dueTo=2026-12-31")).status).toBe("notSettled");
    expect(parseListState(new URLSearchParams("status=settled")).status).toBe("all");
    expect(withFilters(ranged, { dueTo: "" }).status).toBe("all");
    expect(withFilters(ranged, { dueTo: "2026-12-30" }).status).toBe("settled");
    expect(clearFilters(ranged)).toMatchObject({ status: "all", dueFrom: "", dueTo: "" });
    const reversed = { ...ranged, dueFrom: "2027-01-01" };
    expect(effectiveStatus(reversed)).toBe("all");
    expect(toQuery({ ...emptyListState(), status: "overdue" })).toMatchObject({ status: "overdue" });
  });

  it("print: Due line only with an applied range, status label as shown", () => {
    const state = { ...emptyListState(), status: "settled" as const, dueFrom: "2026-12-01", dueTo: "2026-12-31" };
    expect(printFilters(state, [])).toEqual(["Status: Settled", "Due: 01/12/26 – 31/12/26"]);
    expect(printFilters({ ...state, status: "all" }, [])).toEqual(["Due: 01/12/26 – 31/12/26"]);
    expect(printFilters({ ...emptyListState(), dueFrom: "2026-12-01" }, [])).toEqual([]);
  });

  it("settled row: label Received, balance -, no pending line", () => {
    const settled = { ...SALE_THB_OVERDUE, status: "SETTLED", balance: "0.00", balanceDoc: "0.00", pending: "0.00", pendingDoc: "0.00" };
    expect(isSettled(settled)).toBe(true);
    expect(isSettled(SALE_THB_OVERDUE)).toBe(false);
    expect(rowValues(settled, money)).toMatchObject({ balance: "-", pending: "" });
    expect(printTotals([settled]).balance).toBe("0.00");
  });

  it("selected parties missing from a new options list stay listed", () => {
    const known = new Map([[C2, { id: C2, code: "C002", name: "Old Party" }]]);
    const list = [{ id: C1, code: "C001", name: "Siam Jewelry" }];
    expect(withSelectedCustomers(undefined, [C2], known)).toBeUndefined();
    expect(withSelectedCustomers(list, [C1], known)).toEqual(list);
    expect(withSelectedCustomers(list, [C2], known)).toEqual([...list, { id: C2, code: "C002", name: "Old Party" }]);
    expect(withSelectedCustomers(list, [C2], new Map())).toEqual([...list, { id: C2, code: "", name: C2 }]);
  });
});

/** UT-OR-PRESETS: Asia/Bangkok presets, Monday week start, injectable today. */
describe("rev 2 Due presets", () => {
  it("this week is Monday–Sunday, also on a Sunday and across a month / year end", () => {
    expect(presetRange("thisWeek", "2026-12-09")).toEqual({ dueFrom: "2026-12-07", dueTo: "2026-12-13" });
    expect(presetRange("thisWeek", "2026-12-13")).toEqual({ dueFrom: "2026-12-07", dueTo: "2026-12-13" });
    expect(presetRange("thisWeek", "2026-12-07")).toEqual({ dueFrom: "2026-12-07", dueTo: "2026-12-13" });
    expect(presetRange("thisWeek", "2027-01-01")).toEqual({ dueFrom: "2026-12-28", dueTo: "2027-01-03" });
  });

  it("next 7 days, this month and next month (leap February, December → January)", () => {
    expect(presetRange("next7Days", "2026-12-28")).toEqual({ dueFrom: "2026-12-28", dueTo: "2027-01-04" });
    expect(presetRange("thisMonth", "2028-02-10")).toEqual({ dueFrom: "2028-02-01", dueTo: "2028-02-29" });
    expect(presetRange("nextMonth", "2026-12-15")).toEqual({ dueFrom: "2027-01-01", dueTo: "2027-01-31" });
    expect(presetRange("nextMonth", "2027-01-31")).toEqual({ dueFrom: "2027-02-01", dueTo: "2027-02-28" });
  });

  it("active preset matches the range; none without today", () => {
    expect(activePreset({ dueFrom: "2026-12-01", dueTo: "2026-12-31" }, "2026-12-07")).toBe("thisMonth");
    expect(activePreset({ dueFrom: "2026-12-07", dueTo: "2026-12-14" }, "2026-12-07")).toBe("next7Days");
    expect(activePreset({ dueFrom: "2026-12-02", dueTo: "2026-12-31" }, "2026-12-07")).toBeNull();
    expect(activePreset({ dueFrom: "2026-12-01", dueTo: "2026-12-31" }, "")).toBeNull();
  });

  it("today is the Asia/Bangkok calendar date", () => {
    expect(bangkokToday(new Date("2026-12-06T17:30:00Z"))).toBe("2026-12-07");
    expect(bangkokToday(new Date("2026-12-06T16:59:00Z"))).toBe("2026-12-06");
  });
});
