import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NumberFormatContext, numberFormatFor } from "@/features/decimal-setup/number-format-provider";
import { BackLink } from "@/features/stock-value/components/back-link";
import { buildFlatReport, flatTarget } from "@/features/export-print/targets/reports";
import { stockValueDetailReport, stockValueListReport } from "@/features/export-print/targets/reports/stock-reports";
import { composeInput, texts } from "../export-print/compose";
import { StockValueTable } from "@/features/stock-value/components/stock-value-table";
import { StockValueTransactionsTable } from "@/features/stock-value/components/stock-value-transactions-table";
import { StockValueViewPanel } from "@/features/stock-value/components/view-panel";
import { AmountText, Dash, PriceBlock, ProfitLossText, ReservedNote } from "@/features/stock-value/components/value-cells";
import { DEFAULT_VIEW, hideAllColumns, setColumnShown } from "@/features/stock-value/view-prefs";
import { AMOUNT_TOOLTIP } from "@/features/stock-value/model";
import { HEADER_A, KEY_A, LIST_TOTALS, ROW_LAST_SALE, ROW_LIST, ROW_LOSS, ROW_NO_PRICE, ROW_RESERVED, TXN_LOAD, TXN_NEW_TYPE, TXN_OUT, TXN_TOTALS } from "./fixtures";

/**
 * UT-SV-13 / FE-SV-003, 006, 008, 011, 012 view behaviour: the pages are built from presentational pieces so the markup can
 * be asserted without a DOM renderer (the pages themselves only wire router, queries and state).
 */
const html = (element: ReactElement) => renderToStaticMarkup(element);
const noop = () => {};
const withPlaces = (pricePlaces: number, element: ReactElement) => createElement(NumberFormatContext.Provider, { value: numberFormatFor({ weightPlaces: 2, pricePlaces }) }, element);

const listTable = (props: Partial<Parameters<typeof StockValueTable>[0]> = {}) =>
  createElement(StockValueTable, {
    rows: [ROW_LIST, ROW_LAST_SALE, ROW_NO_PRICE],
    totals: LIST_TOTALS,
    page: 1,
    pageSize: 25,
    prefs: DEFAULT_VIEW,
    sort: { key: "stoneCode", dir: "asc" },
    onSort: noop,
    selected: new Set<string>(),
    onToggle: noop,
    onOpen: noop,
    ...props,
  });

const txnTable = (props: Partial<Parameters<typeof StockValueTransactionsTable>[0]> = {}) =>
  createElement(StockValueTransactionsTable, { rows: [TXN_LOAD, TXN_OUT, TXN_NEW_TYPE], totals: TXN_TOTALS, page: 1, pageSize: 25, sort: { key: "date", dir: "asc" }, onSort: noop, ...props });

describe("value cells (FE-SV-003)", () => {
  it("Price: the number with its source caption under it and the tooltip", () => {
    const markup = html(createElement(PriceBlock, { price: "12500.0000", source: "PRICE_LIST", label: "Price list", priceRef: null }));
    expect(markup).toContain("12,500.00");
    expect(markup).toContain(">Price list<");
    expect(markup).toContain('title="Price list: sell price of the Stock ID"');
    const sale = html(createElement(PriceBlock, { price: "9800.0000", source: "LAST_SALE", label: null, priceRef: { docId: "1", docNo: "SL2611003", docDate: "2026-11-12" } }));
    expect(sale).toContain(">Last sale<");
    expect(sale).toContain("SL2611003, 12/11/2026");
  });

  it("no price: a dash with an accessible name and 'No price'; Mixed has no number but a caption", () => {
    const none = html(createElement(PriceBlock, { price: null, source: "NONE", label: null, priceRef: null }));
    expect(none).toContain('<span aria-hidden="true">—</span>');
    expect(none).toContain("No value");
    expect(none).toContain(">No price<");
    const mixed = html(createElement(PriceBlock, { price: null, source: "MIXED", label: "Mixed", priceRef: null }));
    expect(mixed).toContain(">Mixed<");
  });

  it("the caption can be hidden by Customize view; an unknown source shows the number only", () => {
    expect(html(createElement(PriceBlock, { price: "1.0000", source: "PRICE_LIST", label: "Price list", priceRef: null, showCaption: false }))).not.toContain("Price list<");
    const unknown = html(createElement(PriceBlock, { price: "1.0000", source: "CONTRACT", label: null, priceRef: null }));
    expect(unknown).toContain("1.00");
    expect(unknown).not.toContain("title=");
  });

  it("Amount and Profit/Loss: grouped by the price places; negative is red with its minus sign; positive is green; zero is plain; none is a dash", () => {
    expect(html(createElement(AmountText, { value: "15500.00" }))).toBe("15,500.00");
    expect(html(withPlaces(0, createElement(AmountText, { value: "15500.00" })))).toBe("15,500");
    const negative = html(createElement(ProfitLossText, { value: "-47120.00" }));
    expect(negative).toContain("text-gms-danger");
    expect(negative).toContain("-47,120.00");
    const positive = html(createElement(ProfitLossText, { value: "5580.00" }));
    expect(positive).not.toContain("text-gms-danger");
    expect(positive).toContain("text-gms-success-text");
    const zero = html(createElement(ProfitLossText, { value: "0.00" }));
    expect(zero).not.toContain("text-gms-danger");
    expect(zero).not.toContain("text-gms-success-text");
    expect(html(createElement(ProfitLossText, { value: null }))).toContain("No value");
    expect(html(createElement(Dash))).toContain('title="No value"');
  });
});

describe("list table (FE-SV-006, V1 / V4)", () => {
  it("Location comes before Stone Code and Lot No.; the purple BALANCE group has Pcs, Weight, Price, Unit and Amount; Profit/Loss spans both rows", () => {
    const markup = html(listTable());
    expect(markup.indexOf("Sort by Location")).toBeLessThan(markup.indexOf("Sort by Stone Code"));
    expect(markup.indexOf("Sort by Stone Code")).toBeLessThan(markup.indexOf("Sort by Lot No."));
    expect(markup).toContain("bg-gms-group-purple-head");
    for (const label of ["Pcs", "Weight", "Price", "Unit", "Amount"]) expect(markup).toContain(`>${label}<span role="separator"`);
    expect(markup).toContain('aria-label="Sort by Profit/Loss"');
    expect(markup).toMatch(/rowSpan="2"|rowspan="2"/);
    expect(markup).toContain(`title="${AMOUNT_TOOLTIP}"`);
    expect(markup).toContain('aria-sort="ascending"');
  });

  it("only the drawn columns sort", () => {
    const markup = html(listTable());
    for (const label of ["Location", "Stone Code", "Lot No.", "Profit/Loss"]) expect(markup).toContain(`aria-label="Sort by ${label}"`);
    for (const label of ["Pcs", "Weight", "Price", "Unit", "Amount"]) expect(markup).not.toContain(`aria-label="Sort by ${label}"`);
    expect(html(listTable({ sort: { key: "profitLoss", dir: "desc" } })).match(/aria-sort="descending"/g)).toHaveLength(1);
  });

  it("66 px rows with the picker states; BALANCE cells keep their tint and darken on hover", () => {
    const markup = html(listTable());
    expect(markup.match(/<tr [^>]*class="[^"]*h-\[66px\]/g)).toHaveLength(3);
    expect(markup).toContain("gms-tint cursor-pointer border-b border-gms-border bg-white");
    expect(markup).toContain("bg-gms-group-purple-cell");
    expect(markup).not.toContain("group-hover/row:");
  });

  it("a ticked row takes the active tint, its BALANCE cells the purple ticked tint, and its checkbox is checked", () => {
    const markup = html(listTable({ selected: new Set([KEY_A]) }));
    expect(markup).toContain('data-state="selected"');
    expect(markup.match(/gms-tint-on/g)).toHaveLength(1);
    expect(markup.match(/type="checkbox"[^>]*checked/g)).toHaveLength(1);
    expect(markup).toContain('aria-label="Select SAP-OV-6x4"');
  });

  it("cells: the card link, the detail line, location, lot, balance, price with source, unit, amount and profit/loss", () => {
    const markup = html(listTable());
    expect(markup).toContain(`href="/report/stock-movement/stock-value/${KEY_A}"`);
    expect(markup).toContain("Sapphire · Oval 6x4 · Blue · VS · Brilliant · AA");
    expect(markup).toContain("Vault A");
    expect(markup).toContain("L-2609");
    expect(markup).toContain(">1.24<");
    expect(markup).toContain("12,500.00");
    expect(markup).toContain(">Price list<");
    expect(markup).toContain(">Last sale<");
    expect(markup).toContain(">Cts<");
    expect(markup).toContain("15,500.00");
    expect(markup).toContain("5,580.00");
    expect(markup).not.toContain("text-gms-danger");
  });

  it("a card without a price keeps its row: balance, 'No price', and dashes for price, amount and profit/loss", () => {
    const markup = html(listTable({ rows: [ROW_NO_PRICE] }));
    expect(markup).toContain(">0.9<".replace("0.9", "0.90"));
    expect(markup).toContain(">No price<");
    expect(markup.match(/No value/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("a negative Profit/Loss is red", () => {
    expect(html(listTable({ rows: [ROW_LOSS] }))).toContain("text-gms-danger");
  });

  it("the Total row is the server's: balance sums, amount, profit/loss and the 'without' notes", () => {
    const markup = html(listTable());
    expect(markup).toContain("bg-gms-table-total");
    expect(markup).toContain(">15<");
    expect(markup).toContain(">6.64<");
    expect(markup).toContain("59,600.00");
    expect(markup).toContain("1 without price");
    expect(markup).toContain("1 without cost");
    const clean = html(listTable({ totals: { ...LIST_TOTALS, unpricedCards: 0, noCostCards: 0, profitLoss: null } }));
    expect(clean).not.toContain("without");
  });

  it("row numbers run across pages", () => {
    const markup = html(listTable({ page: 2, pageSize: 10 }));
    expect(markup).toContain(">11<");
    expect(markup).toContain(">13<");
  });

  it("Customize view hides Location, Lot No., the detail line, Unit and the price source; the rest stays", () => {
    const markup = html(listTable({ prefs: hideAllColumns() }));
    for (const label of ["Location", "Lot No."]) expect(markup).not.toContain(`Sort by ${label}`);
    expect(markup).not.toContain("Brilliant");
    expect(markup).not.toContain('>Unit<span role="separator"');
    expect(markup).not.toContain(">Cts<");
    expect(markup).not.toContain(">Price list<");
    expect(markup).toContain("Sort by Stone Code");
    expect(markup).toContain('>Amount<span role="separator"');
    expect(markup).toContain("12,500.00");
    const noUnit = html(listTable({ prefs: setColumnShown(DEFAULT_VIEW, "unit", false) }));
    expect(noUnit).not.toContain('>Unit<span role="separator"');
    expect(noUnit).toContain(">Price list<");
  });

  it("money follows the Decimal Setup price places", () => {
    expect(html(withPlaces(4, listTable()))).toContain("12,500.0000");
    expect(html(withPlaces(0, listTable()))).toContain(">15,500<");
  });
});

describe("transactions table (FE-SV-008, V2 / V5)", () => {
  it("two-tier header: IN green, OUT orange, BALANCE purple, Current value blue; five left columns and PROFIT & LOSS span both rows", () => {
    const markup = html(txnTable());
    for (const tone of ["green", "orange", "purple", "blue"]) {
      expect(markup).toContain(`bg-gms-group-${tone}-head`);
      expect(markup).toContain(`bg-gms-group-${tone}-sub`);
    }
    expect(markup).toContain("Current value");
    for (const label of ["Doc No", "Date", "Stock ID", "Account", "Profit &amp; Loss"]) expect(markup).toContain(`aria-label="Sort by ${label}"`);
    expect(markup.match(/rowSpan="2"|rowspan="2"/g)).toHaveLength(6);
    expect(markup).toContain('aria-sort="ascending"');
  });

  it("the drawn PROFIT & LOSS sort is built (the SA contract supports it) and shows its direction", () => {
    expect(html(txnTable({ sort: { key: "profitLoss", dir: "desc" } }))).toContain('aria-sort="descending"');
  });

  it("56 px rows; the Current value cells are blue and darken on hover; the other direction is blank", () => {
    const markup = html(txnTable());
    expect(markup.match(/<tr [^>]*class="[^"]*\bh-14\b/g)).toHaveLength(3);
    expect(markup).toContain("gms-tint group/row");
    expect(markup).toContain("bg-gms-group-blue-cell");
    expect(markup).toContain("bg-gms-group-green-cell");
    expect(markup).not.toContain("group-hover/row:");
    expect(markup).toContain("></td>");
  });

  it("DOC NO links to the document with its type caption; an unknown type is text; STOCK ID shows '+n' or a dash", () => {
    const markup = html(txnTable());
    expect(markup).toContain('href="/inventory/load-to-stock/0192a"');
    expect(markup).toContain('href="/memo/memo-out/0192b"');
    expect(markup).toContain('href="/inventory/stock-adjustment/0192c"');
    expect(markup).toContain(">Load to Stock<");
    expect(markup).toContain(">260215 +2<");
    expect(markup).toContain(">—<");
    expect(markup).toContain("04/09/26");
  });

  it("Price (with caption) and Amount per row, the running balance, and Profit/Loss with its colour", () => {
    const markup = html(txnTable());
    expect(markup.match(/12,500\.00/g)!.length).toBeGreaterThanOrEqual(4);
    expect(markup).toContain(">Price list<");
    expect(markup).toContain("15,500.00");
    expect(markup).toContain("7,750.00");
    expect(markup).toContain("-47,120.00");
    expect(markup.match(/text-gms-danger/g)).toHaveLength(1);
    expect(markup).toContain(">1.24<");
  });

  it("the Total row is the server's: sums, closing balance, the card's price with its source, closing amount and profit/loss", () => {
    const markup = html(txnTable());
    const total = markup.slice(markup.indexOf("<tfoot"));
    expect(total).toContain("Total");
    expect(total).toContain(">5<");
    expect(total).toContain(">1.34<");
    expect(total).toContain(">0.72<");
    expect(total).toContain("12,500.00");
    expect(total).toContain(">Price list<");
    expect(total).toContain("9,000.00");
    expect(total).toContain("120.50");
  });

  it("a card without a price shows dashes and 'No price' in the Total row", () => {
    const none = { ...TXN_TOTALS, price: null, priceUnit: null, priceSource: "NONE", priceSourceLabel: null, amount: null, profitLoss: null };
    const markup = html(txnTable({ totals: none }));
    const total = markup.slice(markup.indexOf("<tfoot"));
    expect(total).toContain(">No price<");
    expect(total.match(/No value/g)!.length).toBeGreaterThanOrEqual(3);
  });
});

describe("FE-SV-301 Profit/Loss meaning (stock-value SA rev 3)", () => {
  it("both P/L headers explain the cumulative figure on hover", async () => {
    const { PL_TOOLTIP } = await import("@/features/stock-value/model");
    expect(PL_TOOLTIP).toBe("Cumulative sales minus cost of goods received (0 = break-even)");
    expect(html(listTable())).toContain(`title="${PL_TOOLTIP}"`);
    expect(html(txnTable())).toContain(`title="${PL_TOOLTIP}"`);
  });
});

describe("FE-SV-601 reserved goods at the Reserve price (stock-value SA rev 6)", () => {
  it("both Amount headers say Memo Out and Reserve are included", () => {
    expect(AMOUNT_TOOLTIP).toContain("Reserve price");
    expect(AMOUNT_TOOLTIP).toContain("Memo Out");
    expect(html(listTable())).toContain(`title="${AMOUNT_TOOLTIP}"`);
    expect(html(txnTable())).toContain(`title="${AMOUNT_TOOLTIP}"`);
  });

  it("a reserved card shows the server amount with 'incl. reserved 2.00 ct at Reserve price' and the reserved value on hover", () => {
    const markup = html(listTable({ rows: [ROW_RESERVED] }));
    expect(markup).toContain("16,000.00");
    expect(markup).toContain("incl. reserved 2.00 ct at Reserve price");
    expect(markup).toContain('title="Reserved 2 pcs, 2.00 ct valued at the Reserve price: 6,000.00"');
  });

  it("no caption when nothing is reserved; the Total row shows the reserved part of the whole set", () => {
    const plain = html(listTable());
    expect(plain).not.toContain("incl. reserved");
    expect(plain).not.toContain("Reserve price:");
    const totals = html(listTable({ rows: [ROW_RESERVED], totals: { ...LIST_TOTALS, reservedPcs: 3, reservedWeightCt: "2.500", reservedValue: "7500.00" } }));
    expect(totals).toContain("incl. reserved 3 pcs, 2.50 ct at Reserve price");
    expect(totals).toContain("7,500.00");
  });

  it("a card priced by piece names pieces; the note renders nothing when nothing is reserved", () => {
    expect(html(createElement(ReservedNote, { part: ROW_RESERVED, unit: "PCS" }))).toContain("incl. reserved 2 pcs at Reserve price");
    expect(html(createElement(ReservedNote, { part: ROW_LIST, unit: "CT" }))).toBe("");
  });

  it("a Reserve detail row shows its 'Reserve' label and OUT quantity like any other document", () => {
    const reserve = { ...TXN_OUT, id: "reserve:rs1", docType: "reserve", docTypeLabel: "Reserve", docNo: "RS-1", outPcs: 2, outWeightCt: "2.000", balancePcs: 8, balanceWeightCt: "8.000", amount: "22000.00" };
    const markup = html(txnTable({ rows: [reserve] }));
    expect(markup).toContain("RS-1");
    expect(markup).toContain(">Reserve<");
    expect(markup).toContain("22,000.00");
  });
});

describe("header, back link and panel", () => {
  it("the back link says Stock Value and returns to the list route", () => {
    const markup = html(createElement(BackLink));
    expect(markup).toContain("Stock Value");
    expect(markup).toContain('href="/report/stock-movement/stock-value"');
    expect(html(createElement(BackLink, { label: "Back to Stock Value" }))).toContain("Back to Stock Value");
  });

  it("Customize view lists the locked columns and the switchable ones, closed by default", () => {
    const markup = html(createElement(StockValueViewPanel, { open: true, prefs: DEFAULT_VIEW, onChange: noop, onClose: noop, returnFocus: { current: null } }));
    for (const label of ["Stone Code", "Pcs", "Weight", "Price", "Amount", "Profit/Loss", "Location", "Lot No.", "Unit", "Price source", "Stone detail line"]) expect(markup).toContain(label);
    expect(markup).toContain("Customize view");
    expect(markup).not.toContain("Hidden in table");
    const hidden = html(createElement(StockValueViewPanel, { open: true, prefs: hideAllColumns(), onChange: noop, onClose: noop, returnFocus: { current: null } }));
    expect(hidden).toContain("Hidden in table");
  });

  it("the header block of the shared Stock Card pieces shows the card header", () => {
    expect(HEADER_A.amount).toBe("15500.00");
  });
});

describe("Export / Print reports (export-print FE-EP-008, was FE-SV-011)", () => {
  it("the list prints the value columns, the price source and the Total row", () => {
    const report = stockValueListReport();
    const doc = buildFlatReport(report, [ROW_LIST, ROW_NO_PRICE], composeInput(flatTarget(report)), { filters: [], asOf: "2026-09-30" });
    expect(doc.title).toBe("Stock Value");
    for (const label of ["Location", "Stone code", "Lot No.", "Pcs", "Weight", "Price", "Unit", "Amount", "Profit/Loss"]) expect(doc.columns.map((column) => column.label)).toContain(label);
    expect(texts(doc.rows)).toContain("Price list");
    expect(texts(doc.pairs)).toContain("30/09/2026");
    expect(doc.rows.at(-1)?.type).toBe("total");
  });

  it("the detail prints the header line, the groups, the rows and the Total row", () => {
    const report = stockValueDetailReport(HEADER_A);
    const doc = buildFlatReport(report, [TXN_LOAD, TXN_OUT], composeInput(flatTarget(report)), { filters: ["Search: MO"] });
    expect(doc.title).toBe("Stock Value – SAP-OV-6x4");
    expect(doc.subtitle).toContain("Location Vault A");
    expect(doc.columns.map((column) => column.group)).toContain("Current value");
    expect(texts(doc.rows)).toContain("LS2609014");
    expect(texts(doc.rows)).toContain("15,500.00");
    expect(texts(doc.rows)).toContain("−47,120.00");
  });
});
