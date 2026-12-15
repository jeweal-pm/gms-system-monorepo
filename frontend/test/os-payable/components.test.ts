import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NumberFormatContext, numberFormatFor } from "@/features/decimal-setup/number-format-provider";
import { AmountCell, DueCell, PayableStatusBadge, PaidCell, StatusBadge } from "@/features/os-payable/components/cells";
import { columnCount, isRowToggleClick, OsPayableTable } from "@/features/os-payable/components/os-payable-table";
import { buildFlatReport, flatTarget } from "@/features/export-print/targets/reports";
import { OS_PAYABLE, osSettlementReport } from "@/features/export-print/targets/reports/os-settlement";
import { composeInput, texts } from "../export-print/compose";
import { PayableRows } from "@/features/os-payable/components/payable-rows";
import type { PurchaseHistory } from "@/features/os-payable/types";
import { DueDateRange } from "@/features/os-payable/components/filters";
import { DEFAULT_VIEW, type ViewPrefs } from "@/features/os-payable/view-prefs";
import { formatMoney } from "@/lib/number-format";
import { PAYABLE_APPROVED, PAYABLE_PENDING, PURCHASE_NO_RATE, PURCHASE_THB_OVERDUE, PURCHASE_USD, summary } from "./fixtures";

const html = (element: ReactElement) => renderToStaticMarkup(createElement(NumberFormatContext.Provider, { value: numberFormatFor({ weightPlaces: 2, pricePlaces: 2 }) }, element));
const money = (value: string) => formatMoney(value, 2);
const rows = [PURCHASE_THB_OVERDUE, PURCHASE_USD, PURCHASE_NO_RATE];

type TableArgs = Parameters<typeof OsPayableTable>[0];
const tableProps = (overrides: Partial<TableArgs> = {}): TableArgs => ({
  rows,
  page: 1,
  pageSize: 25,
  prefs: DEFAULT_VIEW,
  sort: { key: "dueDate", dir: "asc" },
  onSort: vi.fn(),
  selected: new Set(),
  onToggle: vi.fn(),
  onTogglePage: vi.fn(),
  summary: summary(),
  canOpenPurchase: false,
  canOpenPayable: false,
  isOpen: () => false,
  onToggleOpen: vi.fn(),
  payables: undefined,
  payablesLoading: false,
  payablesError: false,
  onRetryPayables: vi.fn(),
  money,
  ...overrides,
});
const table = (overrides: Partial<TableArgs> = {}) => html(createElement(OsPayableTable, tableProps(overrides)));

/** UT-OP-03 (FE-OP-002): money cells. */
describe("UT-OP-03 money cells", () => {
  it("foreign Purchase: company value with '{x} {CUR} @ {rate}'", () => {
    const markup = html(createElement(AmountCell, { row: PURCHASE_USD, companyCurrency: "THB", money }));
    expect(markup).toContain("35,000.00");
    expect(markup).toContain("1,000.00 USD @ 35.00");
  });
  it("company currency: no caption; no rate: Purchase currency + red 'No exchange rate'", () => {
    expect(html(createElement(AmountCell, { row: PURCHASE_THB_OVERDUE, companyCurrency: "THB", money }))).not.toContain("@");
    const markup = html(createElement(AmountCell, { row: PURCHASE_NO_RATE, companyCurrency: "THB", money }));
    expect(markup).toContain("200.00 EUR");
    expect(markup).toContain("text-gms-danger");
    expect(markup).toContain("No exchange rate");
  });
  it("Paid '-' when 0; amber '+ x pending'", () => {
    expect(html(createElement(PaidCell, { row: PURCHASE_THB_OVERDUE, money }))).toContain(">-<");
    const markup = html(createElement(PaidCell, { row: PURCHASE_USD, money }));
    expect(markup).toContain("14,000.00");
    expect(markup).toContain("text-gms-warning-text");
    expect(markup).toContain("+ 3,500.00 pending");
  });
  it("badges and due caption tones", () => {
    expect(html(createElement(StatusBadge, { status: "OVERDUE" }))).toContain("Overdue");
    expect(html(createElement(StatusBadge, { status: "OPEN" }))).toContain("Upcoming");
    expect(html(createElement(StatusBadge, { status: "NEW_THING" }))).toContain("NEW_THING");
    expect(html(createElement(PayableStatusBadge, { status: "PENDING_APPROVAL" }))).toContain("Pending approval");
    expect(html(createElement(PayableStatusBadge, { status: "REVISION_REQUESTED" }))).toContain("Revision requested");
    const due = html(createElement(DueCell, { dueDate: "2026-02-07", overdueDays: 299 }));
    expect(due).toContain("07/02/26");
    expect(due).toContain("text-gms-danger");
    expect(html(createElement(DueCell, { dueDate: "2026-12-07", overdueDays: -4 }))).toContain("text-gms-warning-text");
  });
});

/** UT-OP-04 (FE-OP-006): the table. */
describe("UT-OP-04 table", () => {
  it("sentence-case headings, sortable by the contract keys, Status not sortable", () => {
    const markup = table();
    for (const heading of ["Document", "Date", "Vendor", "Due date", "Amount", "Paid", "Balance", "Status"]) expect(markup).toContain(heading);
    expect(markup).toContain('aria-label="O/S Payable"');
    expect(markup).toContain('aria-label="Sort by Due date"');
    expect(markup).toContain('aria-sort="ascending"');
    expect(markup).not.toContain('aria-label="Sort by Status"');
    expect(markup).toContain("min-w-[1200px]");
  });

  it("rows: Purchase no. + 'Purchase', vendor + line summary, due caption, status badge; plain text without Purchase VIEW", () => {
    const markup = table();
    expect(markup).toContain("PU2612-0007");
    expect(markup).toContain(">Purchase<");
    expect(markup).toContain("Bangkok Gems");
    expect(markup).toContain("3 lines · RB-OV-1 +1");
    expect(markup).toContain("299 days overdue");
    expect(markup).toContain("Select PU2612-0007");
    expect(markup).not.toContain('href="/purchase-order/purchase/');
    expect(markup).toContain('aria-expanded="false"');
  });

  it("Purchase VIEW: Purchase no. links to the Purchase", () => {
    expect(table({ canOpenPurchase: true })).toContain(`href="/purchase-order/purchase/${PURCHASE_USD.purchaseId}"`);
  });

  it("Total row from the summary with the excluded caption", () => {
    const markup = table();
    expect(markup).toContain('<tfoot class="gms-foot sticky bottom-0 z-[2]">'); // sticky Total (owner 2026-12-14)
    expect(markup).toContain("40,000.00");
    expect(markup).toContain("26,000.00");
    expect(markup).toContain("Excludes 1 purchase without an exchange rate");
  });

  it("Customize view hides optional columns", () => {
    const prefs: ViewPrefs = { hidden: ["date", "lines", "paid", "status"] };
    const markup = table({ prefs });
    expect(markup).not.toContain("Sort by Paid");
    expect(markup).not.toContain("3 lines");
    expect(markup).not.toContain(">Upcoming<");
    expect(columnCount(prefs)).toBe(8);
    expect(columnCount(DEFAULT_VIEW)).toBe(11);
  });
});

/** UT-OP-05 (FE-OP-007): expansion. */
describe("UT-OP-05 expansion", () => {
  const history: PurchaseHistory = { payables: [PAYABLE_APPROVED, PAYABLE_PENDING], truncated: false };
  const open = (overrides: Partial<TableArgs> = {}) => table({ isOpen: (id) => id === PURCHASE_USD.purchaseId, ...overrides });

  it("open row (owner 2026-12-03): Memo Outstanding child rows in the same table, no sub-table or summary line", () => {
    const markup = open({ payables: new Map([[PURCHASE_USD.purchaseId, history]]) });
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain(`aria-controls="os-payable-${PURCHASE_USD.purchaseId}-payables"`);
    expect(markup).toContain(`id="os-payable-${PURCHASE_USD.purchaseId}-payables"`);
    // One table only: the payables are rows of the report table.
    expect(markup.match(/<table/g)).toHaveLength(1);
    expect(markup).not.toContain("Payable no.");
    expect(markup).not.toContain("2 payables ·");
    // Open parent tinted like Memo Outstanding; child rows muted with a top divider.
    expect(markup).toContain("bg-gms-primary-subtle");
    expect(markup.match(/border-t border-gms-border bg-gms-surface-muted/g)).toHaveLength(2);
    expect(markup).toContain("PA2612-0001");
    expect(markup).toContain(">Payable<");
    expect(markup).toContain("02/12/26");
    expect(markup).toContain("Approved");
    expect(markup).toContain("Pending approval");
    expect(markup).toContain(">14,000.00<");
    expect(markup).toContain("400.00 USD");
    expect(markup).toContain("Bank transfer");
    expect(markup).toContain("–");
    expect(markup).not.toContain('href="/account/payable/');
  });

  it("child cells line up with the parent columns (Document, Date, Vendor, -, -, Paid, -, Status)", () => {
    const markup = html(
      createElement("table", null, createElement("tbody", null, createElement(PayableRows, { id: "x", row: PURCHASE_USD, history: { payables: [PAYABLE_APPROVED], truncated: false }, loading: false, failed: false, onRetry: vi.fn(), colSpan: 11, prefs: DEFAULT_VIEW, companyCurrency: "THB", canOpenPayable: false, money }))),
    );
    const cells = markup.match(/<td[^>]*>/g) ?? [];
    expect(cells).toHaveLength(9);
    expect(cells[0]).toContain('colSpan="3"');
    const hidden = html(
      createElement("table", null, createElement("tbody", null, createElement(PayableRows, { id: "x", row: PURCHASE_USD, history: { payables: [PAYABLE_APPROVED], truncated: false }, loading: false, failed: false, onRetry: vi.fn(), colSpan: 8, prefs: { hidden: ["date", "paid", "status"] }, companyCurrency: "THB", canOpenPayable: false, money }))),
    );
    expect(hidden.match(/<td[^>]*>/g)).toHaveLength(6);
  });

  it("chevron is the first column, before the checkbox (Memo Outstanding placement)", () => {
    const markup = table();
    expect(markup.indexOf("aria-expanded")).toBeLessThan(markup.indexOf("Select PU2605-0017"));
    expect(markup).toContain('<span class="sr-only">Expand</span>');
  });

  it("Payable VIEW links the payable number", () => {
    expect(open({ canOpenPayable: true, payables: new Map([[PURCHASE_USD.purchaseId, history]]) })).toContain(`href="/account/payable/${PAYABLE_APPROVED.payableId}"`);
  });

  it("loading, empty, error with Retry, truncated note", () => {
    const base = { id: "x", row: PURCHASE_USD, loading: false, failed: false, onRetry: vi.fn(), colSpan: 11, prefs: DEFAULT_VIEW, companyCurrency: "THB", canOpenPayable: false, money };
    expect(html(createElement(PayableRows, { ...base, history: undefined, loading: true }))).toContain("Loading payables…");
    expect(html(createElement(PayableRows, { ...base, history: { payables: [], truncated: false } }))).toContain("No payables yet for this purchase.");
    const failed = html(createElement(PayableRows, { ...base, history: undefined, failed: true }));
    expect(failed).toContain("Couldn&#x27;t load payables.");
    expect(failed).toContain("Retry");
    const truncated = html(createElement(PayableRows, { ...base, history: { ...history, truncated: true } }));
    expect(truncated).toContain("Showing the first 2 payables. Open the purchase to see all.");
    expect(truncated).toContain('id="x-truncated"');
  });

  it("row click toggles; links, buttons, checkboxes and labels do not", () => {
    const target = (hit: boolean) => ({ closest: () => (hit ? {} : null) });
    expect(isRowToggleClick(target(false))).toBe(true);
    expect(isRowToggleClick(target(true))).toBe(false);
    expect(isRowToggleClick(null)).toBe(true);
  });
});

/** UT-OP-08 (FE-OP-008, print part): printed rows, open expansions, Total of printed rows. */
describe("UT-OP-08 Export / Print report (export-print FE-EP-008)", () => {
  it("prints the rows, the open settlements under their row and the Total of the printed rows", () => {
    const report = osSettlementReport(OS_PAYABLE, "THB");
    const toRow = (row: typeof PURCHASE_USD) => ({ ...row, partyCode: row.vendorCode, partyName: row.vendorName, settled: row.paid, history: row.purchaseId === PURCHASE_USD.purchaseId ? [{ docNo: PAYABLE_APPROVED.docNo, docDate: PAYABLE_APPROVED.docDate, remark: PAYABLE_APPROVED.remark, amount: PAYABLE_APPROVED.paidAmount, status: PAYABLE_APPROVED.status }] : undefined });
    const doc = buildFlatReport(report, [PURCHASE_USD, PURCHASE_NO_RATE].map(toRow), composeInput(flatTarget(report)), { filters: ["Status: Overdue"] });
    const text = texts(doc);
    expect(doc.title).toBe("O/S Payable");
    expect(text).toContain("Status: Overdue");
    expect(text).toContain(PAYABLE_APPROVED.docNo);
    expect(text).toContain("without an exchange rate left out");
    expect(text).toContain("02/12/2026");
    expect(text).toContain("Bank transfer");
    expect(text).toContain("Approved");
    expect(text).toContain("No exchange rate");
    expect(text).toContain("35,000.00");
    expect(text).toContain("21,000.00");
  });
});

/** UT-OP-04/05/08 rev 2: a SETTLED row and the Due range control. */
describe("rev 2 settled rows and Due range", () => {
  const settled = { ...PURCHASE_THB_OVERDUE, purchaseId: "settled-1", status: "SETTLED", balance: "0.00", balanceDoc: "0.00", pending: "0.00", pendingDoc: "0.00", paid: PURCHASE_THB_OVERDUE.amount, paidDoc: PURCHASE_THB_OVERDUE.amountDoc };

  it("pill Paid, balance -, no pending line, no due caption; the expansion still lists its documents", () => {
    const markup = table({ summary: undefined, rows: [settled], isOpen: () => true, payables: new Map([["settled-1", { payables: [PAYABLE_APPROVED], truncated: false }]]) });
    expect(markup).toContain(">Paid</span>");
    expect(markup).not.toContain("overdue</span>");
    expect(markup).not.toContain(" pending<");
    expect(markup).toContain('font-semibold">-</span>');
    expect(markup).toContain("PA2612-0001");
  });

  it("print: no due caption and Paid on a settled row (export-print PDF target)", () => {
    const report = osSettlementReport(OS_PAYABLE, "THB");
    const row = { ...settled, partyCode: settled.vendorCode, partyName: settled.vendorName, settled: settled.paid };
    const text = texts(buildFlatReport(report, [row], composeInput(flatTarget(report)), { filters: ["Due: 01/12/26 – 31/12/26"] }));
    expect(text).toContain("Due: 01/12/26 – 31/12/26");
    expect(text).toContain("Paid");
    expect(text).not.toContain("overdue");
  });

  it("Due range: labels, no presets (removed 2026-12-07), hint and problem", () => {
    const markup = html(createElement(DueDateRange, { dueFrom: "2026-12-01", dueTo: "2026-12-31", today: "2026-12-07", onChange: vi.fn() }));
    expect(markup).toContain('aria-label="Due from"');
    expect(markup).toContain('aria-label="Due to"');
    for (const preset of ["This week", "Next 7 days", "This month", "Next month"]) expect(markup).not.toContain(preset);
    expect(html(createElement(DueDateRange, { dueFrom: "2026-12-01", dueTo: "", today: "", onChange: vi.fn() }))).toContain("Choose both dates.");
    expect(html(createElement(DueDateRange, { dueFrom: "2026-12-01", dueTo: "2026-12-31", today: "", serverProblem: "Check the due dates.", onChange: vi.fn() }))).toContain("Check the due dates.");
    expect(html(createElement(DueDateRange, { dueFrom: "2026-12-31", dueTo: "2026-12-01", today: "", onChange: vi.fn() }))).toContain("Due from must be on or before Due to.");
  });
});
