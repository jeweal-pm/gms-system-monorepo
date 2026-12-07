import { describe, expect, it } from "vitest";
import {
  chipCount,
  chipStatuses,
  countsInput,
  DAYBOOK,
  DEFAULT_FILTERS,
  documentsText,
  documentTotal,
  inventoryListQuery,
  listFields,
  partyOptionsOf,
  rangeError,
  rangeFields,
  rangeLabel,
  rangeShortLabel,
  printDate,
  printRows,
  printScope,
  printTotal,
  SELECTION_CAP,
  selectAllState,
  selectedStatuses,
  selectionReducer,
  shortDate,
  visibleChips,
  type DaybookCounts,
} from "@/features/trade-document/daybook/model";

/** daybook-filters FE-DB-001 (UT-DB-01…04): the Daybook's pure rules. */

const counts = (patch: Partial<DaybookCounts["counts"]> = {}): DaybookCounts => {
  const all = { DRAFT: 0, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 0, REJECTED: 0, ...patch };
  return { counts: all, total: Object.values(all).reduce((a, b) => a + b, 0) };
};

describe("UT-DB-01 Doc date range (owner 2026-12-07)", () => {
  it("default is all dates: nothing sent", () => {
    expect(DEFAULT_FILTERS.from).toBe("");
    expect(DEFAULT_FILTERS.to).toBe("");
    expect(rangeFields(DEFAULT_FILTERS)).toEqual({});
  });

  it("sends only the ends that are set", () => {
    expect(rangeFields({ from: "2026-11-01", to: "" })).toEqual({ from: "2026-11-01" });
    expect(rangeFields({ from: "", to: "2026-11-30" })).toEqual({ to: "2026-11-30" });
    expect(rangeFields({ from: "2026-11-01", to: "2026-11-30" })).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("refuses start after end and more than 366 days (backend rule), open ends always pass", () => {
    expect(rangeError("2026-12-02", "2026-12-01")).toBe("Start date must be on or before the end date.");
    expect(rangeError("2026-01-01", "2027-01-01")).toBeNull(); // 366 days, ends included
    expect(rangeError("2025-12-31", "2027-01-01")).toBe("Pick a range of up to 366 days.");
    expect(rangeError("2026-12-01", "2026-12-01")).toBeNull();
    expect(rangeError("", "2026-12-01")).toBeNull();
    expect(rangeError("2026-12-01", "")).toBeNull();
  });

  it("compact button text: dd/mm – dd/mm/yy, year on both ends when they differ", () => {
    expect(rangeShortLabel("", "")).toBe("All dates");
    expect(rangeShortLabel("2026-11-01", "2026-11-30")).toBe("01/11 – 30/11/26");
    expect(rangeShortLabel("2025-12-01", "2026-01-31")).toBe("01/12/25 – 31/01/26");
    expect(rangeShortLabel("2026-11-01", "")).toBe("From 01/11/26");
    expect(rangeShortLabel("", "2026-11-30")).toBe("Until 30/11/26");
  });

  it("prints the range as dd/mm/yyyy", () => {
    expect(rangeLabel("2026-11-01", "2026-11-30")).toBe("01/11/2026 – 30/11/2026");
    expect(rangeLabel("2026-11-01", "")).toBe("From 01/11/2026");
    expect(rangeLabel("", "2026-11-30")).toBe("Until 30/11/2026");
    expect(rangeLabel("", "")).toBe("All dates");
  });
});

describe("UT-DB-02 status chips", () => {
  it("Awaiting = Pending approval + Revise; approval ON keeps Draft apart", () => {
    expect(chipStatuses("awaiting", true)).toEqual(["PENDING_APPROVAL", "REVISION_REQUESTED"]);
    expect(chipStatuses("reject", true)).toEqual(["REJECTED"]);
    expect(chipStatuses("approve", true)).toEqual(["APPROVED"]);
    expect(chipStatuses("draft", true)).toEqual(["DRAFT"]);
    const c = counts({ PENDING_APPROVAL: 5, REVISION_REQUESTED: 2, REJECTED: 1, APPROVED: 3 });
    expect(chipCount("awaiting", c, true)).toBe(7);
    expect(visibleChips(c, true)).toEqual(["reject", "awaiting", "approve", "draft"]);
  });

  it("approval OFF merges Draft into Approve, hides Draft and zero Reject / Awaiting", () => {
    expect(chipStatuses("approve", false)).toEqual(["APPROVED", "DRAFT"]);
    expect(chipStatuses("draft", false)).toEqual([]);
    expect(visibleChips(counts({ APPROVED: 4, DRAFT: 2 }), false)).toEqual(["approve"]);
    expect(visibleChips(counts({ APPROVED: 4, REJECTED: 1 }), false)).toEqual(["reject", "approve"]);
    expect(chipCount("approve", counts({ APPROVED: 4, DRAFT: 2 }), false)).toBe(6);
    expect(chipCount("approve", undefined, false)).toBe(0);
  });

  it("statuses: all on = no filter, all off = [], else the chips that are on", () => {
    expect(selectedStatuses([], true)).toBeUndefined();
    expect(selectedStatuses([], false)).toBeUndefined();
    expect(selectedStatuses(["reject", "awaiting", "approve", "draft"], true)).toEqual([]);
    expect(selectedStatuses(["reject", "awaiting"], true)).toEqual(["DRAFT", "APPROVED"]);
    expect(selectedStatuses(["approve"], false)).toEqual(["PENDING_APPROVAL", "REVISION_REQUESTED", "REJECTED"]);
  });

  it("\"{n} documents\" sums the selected statuses, or the total", () => {
    const c = counts({ PENDING_APPROVAL: 5, REVISION_REQUESTED: 2, REJECTED: 1, APPROVED: 3 });
    expect(documentTotal(c, undefined)).toBe(11);
    expect(documentTotal(c, ["APPROVED"])).toBe(3);
    expect(documentTotal(undefined, undefined)).toBeUndefined();
    expect(documentsText(1)).toBe("1 document");
    expect(documentsText(11)).toBe("11 documents");
  });
});

describe("list and counts inputs (api-contract R-1 / R-2)", () => {
  it("sends from / to, the party under the list's key, sort and statuses", () => {
    const filters = { ...DEFAULT_FILTERS, from: "2026-12-01", to: "2026-12-31", partyId: "p1", sort: "oldest" as const, off: ["reject" as const, "draft" as const] };
    expect(listFields(filters, "partyId", true)).toEqual({ from: "2026-12-01", to: "2026-12-31", partyId: "p1", sort: "oldest", statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED"] });
    expect(listFields(DEFAULT_FILTERS, "customerId", true)).toEqual({ sort: "newest" });
    expect(countsInput(filters, "vendorId")).toEqual({ from: "2026-12-01", to: "2026-12-31", vendorId: "p1" });
  });

  it("no party key on Merge/Split, Stock Transfer and Stock Adjustment; no dates sends no range", () => {
    const filters = { ...DEFAULT_FILTERS, partyId: "p1" };
    expect(listFields(filters, DAYBOOK.mergeSplit.partyKey, true)).toEqual({ sort: "newest" });
    expect(countsInput(filters, DAYBOOK.stockTransfer.partyKey)).toEqual({});
  });

  it("inventory query: statuses as one comma-separated parameter", () => {
    expect(inventoryListQuery({ sort: "newest", statuses: ["DRAFT", "REJECTED"], customerId: "c" })).toEqual({ sort: "newest", statuses: "DRAFT,REJECTED", customerId: "c" });
    expect(inventoryListQuery({ sort: "oldest" })).toEqual({ sort: "oldest", statuses: undefined });
    expect(inventoryListQuery(undefined)).toEqual({});
  });

  it("party keys and print columns per type follow the contract", () => {
    expect([DAYBOOK.quotation, DAYBOOK.sale, DAYBOOK.receivable].map((c) => c.partyKey)).toEqual(["customerId", "customerId", "customerId"]);
    expect([DAYBOOK.reserve, DAYBOOK.memoOut, DAYBOOK.memoOutReturn, DAYBOOK.memoReceive, DAYBOOK.memoReturn, DAYBOOK.purchaseOrder, DAYBOOK.purchase].every((c) => c.partyKey === "partyId")).toBe(true);
    expect([DAYBOOK.payable, DAYBOOK.loadToStock].map((c) => c.partyKey)).toEqual(["vendorId", "vendorId"]);
    expect([DAYBOOK.mergeSplit, DAYBOOK.stockTransfer, DAYBOOK.stockAdjustment].every((c) => c.partyKey === null && !c.hasGrandTotal)).toBe(true);
    expect(DAYBOOK.loadToStock.hasGrandTotal).toBe(true);
  });

  it("party options from a page's options payload", () => {
    expect(partyOptionsOf({ customers: [{ id: "a", code: "C1", name: "Aom" }, { id: "a", name: "dup" }, { id: "b", name: "Ben" }, { bad: 1 }] }, "customer")).toEqual([
      { value: "a", label: "C1 · Aom" },
      { value: "b", label: "Ben" },
    ]);
    expect(partyOptionsOf({ vendors: [{ id: "v", code: "V1", name: "Vee" }] }, "customer")).toEqual([]);
    expect(partyOptionsOf(undefined, "vendor")).toEqual([]);
    expect(partyOptionsOf({ vendors: [{ id: "v", name: "Vee" }] }, null)).toEqual([]);
  });
});

describe("UT-DB-03 selection reducer", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `d${i}`);

  it("toggles one document and clears", () => {
    const one = selectionReducer([], { type: "toggle", id: "a" });
    expect(one).toEqual(["a"]);
    expect(selectionReducer(one, { type: "toggle", id: "a" })).toEqual([]);
    expect(selectionReducer(["a", "b"], { type: "clear" })).toEqual([]);
  });

  it("Select all ticks the loaded rows; checked / indeterminate clears", () => {
    const all = selectionReducer([], { type: "selectAll", ids: ["a", "b", "c"] });
    expect(all).toEqual(["a", "b", "c"]);
    expect(selectAllState(all, ["a", "b", "c"])).toBe("checked");
    expect(selectAllState(["a"], ["a", "b", "c"])).toBe("indeterminate");
    expect(selectAllState([], ["a", "b"])).toBe("unchecked");
    expect(selectionReducer(["a"], { type: "selectAll", ids: ["a", "b", "c"] })).toEqual([]);
  });

  it("caps at 100: Select all over 100 rows ticks the first 100; a further toggle is ignored", () => {
    const capped = selectionReducer([], { type: "selectAll", ids: ids(120) });
    expect(capped).toHaveLength(SELECTION_CAP);
    expect(selectAllState(capped, ids(120))).toBe("checked");
    expect(selectionReducer(capped, { type: "toggle", id: "d110" })).toBe(capped);
    expect(selectionReducer(capped, { type: "toggle", id: "d0" })).toHaveLength(99);
  });

  it("Load more keeps the selection; ids gone from the list drop out silently", () => {
    const state = ["a", "b"];
    expect(selectionReducer(state, { type: "retain", ids: ["a", "b", "c", "d"] })).toBe(state);
    expect(selectionReducer(state, { type: "retain", ids: ["b", "c"] })).toEqual(["b"]);
  });
});

describe("UT-DB-04 print rows", () => {
  const items = [
    { id: "1", docNo: "Q-3", docDate: "2026-12-03", status: "REVISION_REQUESTED", name: "Aom", grandTotal: "1234.5", currency: "USD" },
    { id: "2", docNo: "Q-2", docDate: "2026-12-02", status: "DRAFT", name: "Ben", grandTotal: null, currency: null },
    { id: "3", docNo: "Q-1", docDate: "2026-12-01", status: "APPROVED", name: "Cat", grandTotal: "10", currency: "THB" },
  ];

  it("keeps the list order, numbers rows, formats dates, statuses and totals", () => {
    const rows = printRows(items, ["3", "1"], { hasGrandTotal: true, pricePlaces: 2, requireApproval: true });
    expect(rows.map((row) => row.docNo)).toEqual(["Q-3", "Q-1"]);
    expect(rows[0]).toEqual({ no: 1, id: "1", docNo: "Q-3", docDate: "03/12/2026", party: "Aom", status: "Revise", total: "1,234.50 USD" });
    expect(rows[1]?.total).toBe("10.00 THB");
  });

  it("null totals print a dash; no total column without a grand total; approval OFF prints Draft as approved", () => {
    expect(printRows(items, ["2"], { hasGrandTotal: true, pricePlaces: 3, requireApproval: true })[0]).toMatchObject({ status: "Draft", total: "—" });
    expect(printRows(items, ["2"], { hasGrandTotal: false, pricePlaces: 2, requireApproval: false })[0]).toMatchObject({ status: "Approved", total: null });
    expect(printTotal("5", null, 0)).toBe("5");
  });

  it("dates and scope line", () => {
    expect(printDate("2026-12-04")).toBe("04/12/2026");
    expect(shortDate("2026-10-19")).toBe("19/10/26");
    expect(printScope({ from: "2026-12-01", to: "2026-12-31", partyLabel: "C1 · Aom", chips: ["reject", "awaiting", "approve", "draft"], off: [], count: 3 })).toEqual(["01/12/2026 – 31/12/2026", "C1 · Aom", "All statuses", "3 documents"]);
    expect(printScope({ from: "", to: "", partyLabel: null, chips: ["reject", "awaiting", "approve", "draft"], off: ["reject", "draft"], count: 1 })).toEqual(["All dates", "Awaiting, Approve", "1 document"]);
  });
});
