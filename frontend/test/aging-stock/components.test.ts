import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NumberFormatContext, numberFormatFor } from "@/features/decimal-setup/number-format-provider";
import { AgingDays, AgingStartDate } from "@/features/aging-stock/components/aging-cell";
import { AGING_HEADINGS, AgingStockTable } from "@/features/aging-stock/components/aging-stock-table";
import { buildFlatReport, flatTarget } from "@/features/export-print/targets/reports";
import { agingStockReport } from "@/features/export-print/targets/reports/stock-reports";
import { composeInput, texts } from "../export-print/compose";
import { AgingStockViewPanel } from "@/features/aging-stock/components/view-panel";
import { DEFAULT_VIEW, hideAllColumns } from "@/features/aging-stock/view-prefs";
import { ROW_365, ROW_OLD, ROW_TRANSFER } from "./fixtures";

/** UT-AG-02/03/04/05/07 view behaviour of the presentational pieces (asserted on static markup). */
const html = (element: ReactElement) => renderToStaticMarkup(createElement(NumberFormatContext.Provider, { value: numberFormatFor({ weightPlaces: 3, pricePlaces: 2 }) }, element));
const noop = () => {};

const table = (props: Partial<Parameters<typeof AgingStockTable>[0]> = {}) =>
  createElement(AgingStockTable, {
    rows: [ROW_TRANSFER, ROW_OLD, ROW_365],
    page: 2,
    pageSize: 25,
    prefs: DEFAULT_VIEW,
    sort: { key: "aging", dir: "desc" },
    onSort: noop,
    selected: new Set<string>(),
    onToggle: noop,
    onTogglePage: noop,
    canOpenLoad: true,
    ...props,
  });

describe("UT-AG-04 headers (headCase)", () => {
  it("sentence-case headings, ID kept in capitals", () => {
    expect(AGING_HEADINGS).toMatchObject({ stockId: "Stock ID", loadDate: "Load date", loadNo: "Load no.", stoneCode: "Stone code", aging: "Aging (day)", pcs: "Pcs", weight: "Weight", price: "Price", amount: "Amount" });
    const markup = html(table());
    for (const label of ["Stock ID", "Load date", "Load no.", "Account", "Stone code", "Aging (day)", "Pcs", "Weight", "Amount"]) expect(markup).toContain(`aria-label="Sort by ${label}"`);
    // Owner 2026-12-01: the Aging sort icon sits right of the label (no reversed order) although the column is right-aligned.
    const aging = markup.slice(markup.indexOf(`aria-label="Sort by Aging (day)"`));
    expect(aging.slice(0, aging.indexOf(">"))).not.toContain("flex-row-reverse");
    expect(aging.indexOf("Aging (day)</span>")).toBeLessThan(aging.indexOf("<svg"));
    expect(markup).toContain(">Price<");
    expect(markup).not.toContain("Sort by Price");
    expect(markup).not.toMatch(/STOCK ID|STONE CODE|LOAD DATE/);
  });
});

describe("UT-AG-07 table (FE-AG-006)", () => {
  it("two-tier header with the purple Balance group, nowrap, horizontal scroll, 56 px rows", () => {
    const markup = html(table());
    expect(markup).toContain("bg-gms-group-purple-head");
    expect(markup).toContain("bg-gms-group-purple-sub");
    expect(markup).toContain(">Balance<");
    expect(markup).toContain('colSpan="4"');
    expect(markup).toContain("h-9");
    expect(markup).toContain("h-8");
    expect(markup).toContain("whitespace-nowrap");
    // Owner 2026-12-04: fixed-height box scrolling both ways (pager stays on screen).
    expect(markup).toContain("max-h-[max(20rem,calc(var(--app-vh)-23rem))] overflow-auto");
    expect(markup.match(/group\/row h-14/g)).toHaveLength(3);
    expect(markup).not.toContain("cursor-pointer border-b");
  });

  it("the active sort is announced once; Load date shows active for its own key only", () => {
    expect(html(table()).match(/aria-sort=/g)).toHaveLength(1);
    expect(html(table({ sort: { key: "agingStart", dir: "asc" } }))).toMatch(/aria-sort="ascending"[^>]*>\s*<button[^>]*aria-label="Sort by Load date"/);
  });

  it("row number across pages, Stock ID, aging start with the Location change caption", () => {
    const markup = html(table());
    expect(markup).toContain(">26<");
    expect(markup).toContain(">250012<");
    expect(markup).toContain("01/11/2026");
    expect(markup.match(/Location change/g)).toHaveLength(1);
    expect(markup).toContain("01/06/2024");
  });

  it("Load no. links to the Load document with Load to Stock VIEW; plain text without it", () => {
    const linked = html(table());
    expect(linked).toContain(`href="/inventory/load-to-stock/${ROW_TRANSFER.loadId}"`);
    expect(linked).toContain(">LS2501-0003</a>");
    const plain = html(table({ canOpenLoad: false }));
    expect(plain).not.toContain("/inventory/load-to-stock/");
    expect(plain).toContain("<span>LS2501-0003</span>");
  });

  it("Aging red only above 365; balance, price with source and unit, amount, no price as a dash", () => {
    const markup = html(table());
    expect(markup.match(/data-over-year=""/g)).toHaveLength(1);
    expect(markup).toContain("913 days, over one year");
    expect(markup).toContain("365 days<");
    expect(markup).toContain("text-gms-danger");
    expect(markup).toContain('title="Loaded 10/01/2025"');
    expect(markup).toContain("1.240");
    expect(markup).toContain("12,500.00");
    expect(markup).toContain("Price list /ct");
    expect(markup).toContain("Last sale /pc");
    expect(markup).toContain("15,500.00");
    expect(markup).toContain("No price");
    expect(markup).toContain("No value");
  });

  it("ticked rows: checkbox-active row and purple active cells; header checkbox reflects the page", () => {
    const none = html(table());
    expect(none).not.toContain("gms-tint-on");
    expect(none).toMatch(/aria-label="Select all rows on this page"(?![^>]*checked="")/);
    const one = html(table({ selected: new Set([ROW_TRANSFER.stockUuid]) }));
    expect(one).toContain('data-state="selected"');
    // Owner 2026-12-18: one teal layer (.gms-tint-on) over the row; the purple cells keep their plain tint under it.
    expect(one.match(/gms-tint-on/g)).toHaveLength(1);
    expect(one).not.toContain("group-hover/row:");
    const all = html(table({ selected: new Set([ROW_TRANSFER.stockUuid, ROW_OLD.stockUuid, ROW_365.stockUuid]) }));
    expect(all).toMatch(/<input type="checkbox" aria-label="Select all rows on this page"[^>]*checked=""/);
  });

  it("Customize view hides Load no., Account and the stone detail line", () => {
    const full = html(table());
    expect(full).toContain("Ruby · Oval 6x4 · Red · VS · EX · A");
    expect(full).toContain("Siam Gems");
    const slim = html(table({ prefs: hideAllColumns() }));
    expect(slim).not.toContain("Sort by Load no.");
    expect(slim).not.toContain("Sort by Account");
    expect(slim).not.toContain("Ruby · Oval");
    expect(slim).toContain("Sort by Stone code");
  });
});

describe("UT-AG-02 cells", () => {
  it("AgingDays: number hidden from AT, accessible text, red class above 365", () => {
    const red = html(createElement(AgingDays, { days: 1200, loadDate: "2023-01-01" }));
    expect(red).toContain('<span aria-hidden="true">1,200</span>');
    expect(red).toContain("1,200 days, over one year");
    expect(red).toContain("font-medium text-gms-danger");
    expect(html(createElement(AgingDays, { days: 365, loadDate: "" }))).not.toContain("text-gms-danger");
  });

  it("AgingStartDate: caption only after a restart", () => {
    expect(html(createElement(AgingStartDate, { date: "2026-11-01", kind: "TRANSFER", restarted: true }))).toContain("Location change");
    expect(html(createElement(AgingStartDate, { date: "2026-11-01", kind: "LOAD", restarted: false }))).not.toContain("Location change");
  });
});

describe("FE-AG-007 print content and FE-AG-008 panel", () => {
  it("Export / Print report: rows, filters and the columns of the page (export-print FE-EP-008)", () => {
    const report = agingStockReport();
    const doc = buildFlatReport(report, [ROW_TRANSFER], composeInput(flatTarget(report)), { filters: ["Location: Vault"] });
    expect(doc.title).toBe("Aging Stock");
    expect(texts(doc.pairs)).toContain("Location: Vault");
    expect(texts(doc.rows)).toContain("250012");
    expect(texts(doc.rows)).toContain("Location change");
    expect(texts(doc.rows)).toContain("Price list /ct");
    expect(texts(doc.rows)).not.toContain("240001");
  });

  it("the panel shows the locked columns and the three switches", () => {
    const markup = html(createElement(AgingStockViewPanel, { open: true, prefs: DEFAULT_VIEW, onChange: vi.fn(), onClose: noop, returnFocus: { current: null } }));
    for (const label of ["Stock ID", "Load date", "Stone code", "Aging", "Balance", "Load no.", "Account", "Stone detail line"]) expect(markup).toContain(`>${label}<`);
  });
});
