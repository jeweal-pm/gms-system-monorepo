import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NumberFormatContext, numberFormatFor } from "@/features/decimal-setup/number-format-provider";
import { AmountCell, DueCell, ReceivableStatusBadge, ReceivedCell, StatusBadge } from "@/features/os-receivable/components/cells";
import { columnCount, isRowToggleClick, OsReceivableTable } from "@/features/os-receivable/components/os-receivable-table";
import { buildFlatReport, flatTarget } from "@/features/export-print/targets/reports";
import { OS_RECEIVABLE, osSettlementReport } from "@/features/export-print/targets/reports/os-settlement";
import { composeInput, texts } from "../export-print/compose";
import { ReceivableRows } from "@/features/os-receivable/components/receivable-rows";
import type { SaleHistory } from "@/features/os-receivable/types";
import { DueDateRange } from "@/features/os-receivable/components/filters";
import { DEFAULT_VIEW, type ViewPrefs } from "@/features/os-receivable/view-prefs";
import { formatMoney } from "@/lib/number-format";
import { RECEIVABLE_APPROVED, RECEIVABLE_PENDING, SALE_NO_RATE, SALE_THB_OVERDUE, SALE_USD, summary } from "./fixtures";

const html = (element: ReactElement) => renderToStaticMarkup(createElement(NumberFormatContext.Provider, { value: numberFormatFor({ weightPlaces: 2, pricePlaces: 2 }) }, element));
const money = (value: string) => formatMoney(value, 2);
const rows = [SALE_THB_OVERDUE, SALE_USD, SALE_NO_RATE];

type TableArgs = Parameters<typeof OsReceivableTable>[0];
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
  canOpenSale: false,
  canOpenReceivable: false,
  isOpen: () => false,
  onToggleOpen: vi.fn(),
  receivables: undefined,
  receivablesLoading: false,
  receivablesError: false,
  onRetryReceivables: vi.fn(),
  money,
  ...overrides,
});
const table = (overrides: Partial<TableArgs> = {}) => html(createElement(OsReceivableTable, tableProps(overrides)));

/** UT-OR-03 (FE-OR-002): money cells. */
describe("UT-OR-03 money cells", () => {
  it("foreign Sale: company value with '{x} {CUR} @ {rate}'", () => {
    const markup = html(createElement(AmountCell, { row: SALE_USD, companyCurrency: "THB", money }));
    expect(markup).toContain("35,000.00");
    expect(markup).toContain("1,000.00 USD @ 35.00");
  });
  it("company currency: no caption; no rate: Sale currency + red 'No exchange rate'", () => {
    expect(html(createElement(AmountCell, { row: SALE_THB_OVERDUE, companyCurrency: "THB", money }))).not.toContain("@");
    const markup = html(createElement(AmountCell, { row: SALE_NO_RATE, companyCurrency: "THB", money }));
    expect(markup).toContain("200.00 EUR");
    expect(markup).toContain("text-gms-danger");
    expect(markup).toContain("No exchange rate");
  });
  it("Received '-' when 0; amber '+ x pending'", () => {
    expect(html(createElement(ReceivedCell, { row: SALE_THB_OVERDUE, money }))).toContain(">-<");
    const markup = html(createElement(ReceivedCell, { row: SALE_USD, money }));
    expect(markup).toContain("14,000.00");
    expect(markup).toContain("text-gms-warning-text");
    expect(markup).toContain("+ 3,500.00 pending");
  });
  it("badges and due caption tones", () => {
    expect(html(createElement(StatusBadge, { status: "OVERDUE" }))).toContain("Overdue");
    expect(html(createElement(StatusBadge, { status: "OPEN" }))).toContain("Upcoming");
    expect(html(createElement(StatusBadge, { status: "NEW_THING" }))).toContain("NEW_THING");
    expect(html(createElement(ReceivableStatusBadge, { status: "PENDING_APPROVAL" }))).toContain("Pending approval");
    expect(html(createElement(ReceivableStatusBadge, { status: "REVISION_REQUESTED" }))).toContain("Revision requested");
    const due = html(createElement(DueCell, { dueDate: "2026-02-07", overdueDays: 299 }));
    expect(due).toContain("07/02/26");
    expect(due).toContain("text-gms-danger");
    expect(html(createElement(DueCell, { dueDate: "2026-12-07", overdueDays: -4 }))).toContain("text-gms-warning-text");
  });
});

/** UT-OR-04 (FE-OR-006): the table. */
describe("UT-OR-04 table", () => {
  it("sentence-case headings, sortable by the contract keys, Status not sortable", () => {
    const markup = table();
    for (const heading of ["Document", "Date", "Customer", "Due date", "Amount", "Received", "Balance", "Status"]) expect(markup).toContain(heading);
    expect(markup).toContain('aria-label="O/S Receivable"');
    expect(markup).toContain('aria-label="Sort by Due date"');
    expect(markup).toContain('aria-sort="ascending"');
    expect(markup).not.toContain('aria-label="Sort by Status"');
    expect(markup).toContain("min-w-[1200px]");
  });

  it("rows: Sale no. + 'Sale', customer + line summary, due caption, status badge; plain text without Sale VIEW", () => {
    const markup = table();
    expect(markup).toContain("SL2612-0007");
    expect(markup).toContain(">Sale<");
    expect(markup).toContain("Siam Jewelry");
    expect(markup).toContain("3 lines · RB-OV-1 +1");
    expect(markup).toContain("299 days overdue");
    expect(markup).toContain("Select SL2612-0007");
    expect(markup).not.toContain('href="/sale/sale/');
    expect(markup).toContain('aria-expanded="false"');
  });

  it("Sale VIEW: Sale no. links to the Sale", () => {
    expect(table({ canOpenSale: true })).toContain(`href="/sale/sale/${SALE_USD.saleId}"`);
  });

  it("Total row from the summary with the excluded caption", () => {
    const markup = table();
    expect(markup).toContain('<tfoot class="gms-foot sticky bottom-0 z-[2]">'); // sticky Total (owner 2026-12-14)
    expect(markup).toContain("40,000.00");
    expect(markup).toContain("26,000.00");
    expect(markup).toContain("Excludes 1 sale without an exchange rate");
  });

  it("Customize view hides optional columns", () => {
    const prefs: ViewPrefs = { hidden: ["date", "lines", "received", "status"] };
    const markup = table({ prefs });
    expect(markup).not.toContain("Sort by Received");
    expect(markup).not.toContain("3 lines");
    expect(markup).not.toContain(">Upcoming<");
    expect(columnCount(prefs)).toBe(8);
    expect(columnCount(DEFAULT_VIEW)).toBe(11);
  });
});

/** UT-OR-05 (FE-OR-007): expansion. */
describe("UT-OR-05 expansion", () => {
  const history: SaleHistory = { receivables: [RECEIVABLE_APPROVED, RECEIVABLE_PENDING], truncated: false };
  const open = (overrides: Partial<TableArgs> = {}) => table({ isOpen: (id) => id === SALE_USD.saleId, ...overrides });

  it("open row (owner 2026-12-03): Memo Outstanding child rows in the same table, no sub-table or summary line", () => {
    const markup = open({ receivables: new Map([[SALE_USD.saleId, history]]) });
    expect(markup).toContain('aria-expanded="true"');
    expect(markup).toContain(`aria-controls="os-receivable-${SALE_USD.saleId}-receivables"`);
    expect(markup).toContain(`id="os-receivable-${SALE_USD.saleId}-receivables"`);
    // One table only: the receivables are rows of the report table.
    expect(markup.match(/<table/g)).toHaveLength(1);
    expect(markup).not.toContain("Receivable no.");
    expect(markup).not.toContain("2 receivables ·");
    // Open parent tinted like Memo Outstanding; child rows muted with a top divider.
    expect(markup).toContain("bg-gms-primary-subtle");
    expect(markup.match(/border-t border-gms-border bg-gms-surface-muted/g)).toHaveLength(2);
    expect(markup).toContain("RC2612-0001");
    expect(markup).toContain(">Receivable<");
    expect(markup).toContain("02/12/26");
    expect(markup).toContain("Approved");
    expect(markup).toContain("Pending approval");
    expect(markup).toContain(">14,000.00<");
    expect(markup).toContain("400.00 USD");
    expect(markup).toContain("Bank transfer");
    expect(markup).toContain("–");
    expect(markup).not.toContain('href="/account/receivable/');
  });

  it("child cells line up with the parent columns (Document, Date, Customer, -, -, Received, -, Status)", () => {
    const markup = html(
      createElement("table", null, createElement("tbody", null, createElement(ReceivableRows, { id: "x", row: SALE_USD, history: { receivables: [RECEIVABLE_APPROVED], truncated: false }, loading: false, failed: false, onRetry: vi.fn(), colSpan: 11, prefs: DEFAULT_VIEW, companyCurrency: "THB", canOpenReceivable: false, money }))),
    );
    const cells = markup.match(/<td[^>]*>/g) ?? [];
    expect(cells).toHaveLength(9);
    expect(cells[0]).toContain('colSpan="3"');
    const hidden = html(
      createElement("table", null, createElement("tbody", null, createElement(ReceivableRows, { id: "x", row: SALE_USD, history: { receivables: [RECEIVABLE_APPROVED], truncated: false }, loading: false, failed: false, onRetry: vi.fn(), colSpan: 8, prefs: { hidden: ["date", "received", "status"] }, companyCurrency: "THB", canOpenReceivable: false, money }))),
    );
    expect(hidden.match(/<td[^>]*>/g)).toHaveLength(6);
  });

  it("chevron is the first column, before the checkbox (Memo Outstanding placement)", () => {
    const markup = table();
    expect(markup.indexOf("aria-expanded")).toBeLessThan(markup.indexOf("Select SL2605-0017"));
    expect(markup).toContain('<span class="sr-only">Expand</span>');
  });

  it("Receivable VIEW links the receivable number", () => {
    expect(open({ canOpenReceivable: true, receivables: new Map([[SALE_USD.saleId, history]]) })).toContain(`href="/account/receivable/${RECEIVABLE_APPROVED.receivableId}"`);
  });

  it("loading, empty, error with Retry, truncated note", () => {
    const base = { id: "x", row: SALE_USD, loading: false, failed: false, onRetry: vi.fn(), colSpan: 11, prefs: DEFAULT_VIEW, companyCurrency: "THB", canOpenReceivable: false, money };
    expect(html(createElement(ReceivableRows, { ...base, history: undefined, loading: true }))).toContain("Loading receivables…");
    expect(html(createElement(ReceivableRows, { ...base, history: { receivables: [], truncated: false } }))).toContain("No receivables yet for this sale.");
    const failed = html(createElement(ReceivableRows, { ...base, history: undefined, failed: true }));
    expect(failed).toContain("Couldn&#x27;t load receivables.");
    expect(failed).toContain("Retry");
    const truncated = html(createElement(ReceivableRows, { ...base, history: { ...history, truncated: true } }));
    expect(truncated).toContain("Showing the first 2 receivables. Open the sale to see all.");
    expect(truncated).toContain('id="x-truncated"');
  });

  it("row click toggles; links, buttons, checkboxes and labels do not", () => {
    const target = (hit: boolean) => ({ closest: () => (hit ? {} : null) });
    expect(isRowToggleClick(target(false))).toBe(true);
    expect(isRowToggleClick(target(true))).toBe(false);
    expect(isRowToggleClick(null)).toBe(true);
  });
});

/** UT-OR-08 (FE-OR-008, print part): printed rows, open expansions, Total of printed rows. */
describe("UT-OR-08 Export / Print report (export-print FE-EP-008)", () => {
  it("prints the rows, the open settlements under their row and the Total of the printed rows", () => {
    const report = osSettlementReport(OS_RECEIVABLE, "THB");
    const toRow = (row: typeof SALE_USD) => ({ ...row, partyCode: row.customerCode, partyName: row.customerName, settled: row.received, history: row.saleId === SALE_USD.saleId ? [{ docNo: RECEIVABLE_APPROVED.docNo, docDate: RECEIVABLE_APPROVED.docDate, remark: RECEIVABLE_APPROVED.remark, amount: RECEIVABLE_APPROVED.receivedAmount, status: RECEIVABLE_APPROVED.status }] : undefined });
    const doc = buildFlatReport(report, [SALE_USD, SALE_NO_RATE].map(toRow), composeInput(flatTarget(report)), { filters: ["Status: Overdue"] });
    const text = texts(doc);
    expect(doc.title).toBe("O/S Receivable");
    expect(text).toContain("Status: Overdue");
    expect(text).toContain(RECEIVABLE_APPROVED.docNo);
    expect(text).toContain("without an exchange rate left out");
    expect(text).toContain("02/12/2026");
    expect(text).toContain("Bank transfer");
    expect(text).toContain("Approved");
    expect(text).toContain("No exchange rate");
    expect(text).toContain("35,000.00");
    expect(text).toContain("21,000.00");
  });
});

/** UT-OR-04/05/08 rev 2: a SETTLED row and the Due range control. */
describe("rev 2 settled rows and Due range", () => {
  const settled = { ...SALE_THB_OVERDUE, saleId: "settled-1", status: "SETTLED", balance: "0.00", balanceDoc: "0.00", pending: "0.00", pendingDoc: "0.00", received: SALE_THB_OVERDUE.amount, receivedDoc: SALE_THB_OVERDUE.amountDoc };

  it("pill Received, balance -, no pending line, no due caption; the expansion still lists its documents", () => {
    const markup = table({ summary: undefined, rows: [settled], isOpen: () => true, receivables: new Map([["settled-1", { receivables: [RECEIVABLE_APPROVED], truncated: false }]]) });
    expect(markup).toContain(">Received</span>");
    expect(markup).not.toContain("overdue</span>");
    expect(markup).not.toContain(" pending<");
    expect(markup).toContain('font-semibold">-</span>');
    expect(markup).toContain("RC2612-0001");
  });

  it("print: no due caption and Received on a settled row (export-print PDF target)", () => {
    const report = osSettlementReport(OS_RECEIVABLE, "THB");
    const row = { ...settled, partyCode: settled.customerCode, partyName: settled.customerName, settled: settled.received };
    const text = texts(buildFlatReport(report, [row], composeInput(flatTarget(report)), { filters: ["Due: 01/12/26 – 31/12/26"] }));
    expect(text).toContain("Due: 01/12/26 – 31/12/26");
    expect(text).toContain("Received");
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
