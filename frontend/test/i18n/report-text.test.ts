import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EmptyCard, ErrorBanner, LocationSelect, SearchBox } from "@/features/stock-card/components/parts";
import { StockCardHeaderBlock } from "@/features/stock-card/components/stock-card-header";
import { StockCardTransactionsTable } from "@/features/stock-card/components/stock-card-transactions-table";
import { ReservedNote, PriceBlock } from "@/features/stock-value/components/value-cells";
import { AgingDays, AgingStartDate } from "@/features/aging-stock/components/aging-cell";
import { KpiCards, Pager, DueLabel } from "@/features/memo-outstanding-vendor/components/parts";
import { EmptyState } from "@/features/memo-outstanding-vendor/components/memo-outstanding-vendor-page";
import { DueCell, StatusBadge } from "@/features/os-payable/components/cells";
import { ColumnSwitch } from "@/components/ui/customize-view";
import { ReportDateRange } from "@/components/ui/report-date-range";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import type { NavTextKey } from "@/features/home/nav-text";
import { HEADER_A, TOTALS, TXN_LOAD } from "../stock-card/fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const inLocale = (locale: Locale, element: ReactElement) =>
  // eslint-disable-next-line react/no-children-prop
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }));
const both = (element: ReactElement) => ({ en: inLocale("en", element), th: inLocale("th", element) });
const noop = () => undefined;

const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);

/** i18n FE-I18N-004 (owner 2026-12-21 "แปลหน้ารายงานต่อเลย"): every report page in Thai; English unchanged. */
describe("report text (FE-I18N-004 reports)", () => {
  it("report names, headers and document kinds follow the glossary", () => {
    expect(th("Stock Card")).toBe("สต๊อกการ์ด");
    expect(th("Stock Value")).toBe("มูลค่าสต๊อก");
    expect(th("Aging Stock")).toBe("อายุสต๊อก");
    expect(th("Memo Outstanding")).toBe("รายการสินค้าคงค้าง");
    expect(th("Profit/Loss")).toBe("กำไร/ขาดทุน");
    expect(th("Customize view")).toBe("ปรับมุมมอง");
    expect(th("Loading documents")).toBe("กำลังโหลดเอกสาร");
    expect(th("In")).toBe("เข้า");
    expect(th("Out")).toBe("ออก");
    // Server document kinds fall back to their menu names.
    expect(th("Load to Stock")).toBe("โหลดของเข้าสต๊อก");
    expect(th("Memo Out Return")).toBe("ใบรับคืนสินค้า");
    expect(th("Reserve")).toBe("ใบจอง");
    // Sentence-case headings find the same words.
    expect(th("Due date")).toBe("วันครบกำหนด");
    expect(th("Vendor Name")).toBe("ชื่อผู้ขาย");
    expect(th("Customer Name")).toBe("ชื่อลูกค้า");
  });

  it("patterns keep numbers, quantities, money and dates as data", () => {
    expect(th("Showing 1–25 out of 120 items")).toBe("แสดง 1–25 จาก 120 รายการ");
    expect(th("25 / page")).toBe("25 / หน้า");
    expect(th("Page 3")).toBe("หน้า 3");
    expect(th("1 line")).toBe("1 รายการ");
    expect(th("5 lines")).toBe("5 รายการ");
    expect(th("3d overdue")).toBe("เกิน 3 วัน");
    expect(th("Due in 2d")).toBe("ครบกำหนดใน 2 วัน");
    expect(th("1,204 days, over one year")).toBe("1,204 วัน เกินหนึ่งปี");
    expect(th("incl. reserved 2 pcs, 1.24 ct at Reserve price")).toBe("รวมของจอง 2 pcs, 1.24 ct ที่ราคาใบจอง");
    expect(th("Balance as at 01/12/2026 at current prices")).toBe("ยอดคงเหลือ ณ 01/12/2026 ตามราคาปัจจุบัน");
    expect(th("Last sale: latest Sale price (SL-26-0001, 01/12/2026)")).toBe("ขายล่าสุด: ราคาขายล่าสุด (SL-26-0001, 01/12/2026)");
    expect(th("+ 3,500.00 pending")).toBe("+ 3,500.00 รออนุมัติ");
    expect(th("Overdue (3)")).toBe("เกินกำหนด (3)");
    expect(th("Select all 12 matching")).toBe("เลือกทั้งหมด 12 รายการที่ตรงกัน");
  });

  it("number placeholders only match digits, so ordinary text is not caught", () => {
    expect(th("in the field")).toBe("in the field");
    expect(th("Page one")).toBe("Page one");
    expect(th("RUB1.0-RDDEX")).toBe("RUB1.0-RDDEX");
  });

  it("errors and empty states translate; server and permission messages reuse the shared ones", () => {
    expect(th("You don't have access to Stock Card")).toBe("คุณไม่มีสิทธิ์เข้าถึงสต๊อกการ์ด");
    expect(th("This stock card no longer exists.")).toBe("สต๊อกการ์ดนี้ไม่มีอยู่แล้ว");
    expect(th("Couldn't load Stock Value.")).toBe("โหลดมูลค่าสต๊อกไม่สำเร็จ");
    expect(th("Couldn't load transactions. The inventory service can't be reached.")).toBe("โหลดรายการไม่สำเร็จ เชื่อมต่อบริการคลังสินค้าไม่ได้");
    expect(th("You don't have permission to view memo outstanding from vendors.")).toBe("คุณไม่มีสิทธิ์ดูรายการสินค้าคงค้างจากผู้ขาย");
    expect(th("Back to Stock Value")).toBe("กลับไปมูลค่าสต๊อก");
  });

  it("Stock Card transactions: headers, kind caption and Total in Thai; numbers and Doc No unchanged", () => {
    const { en, th: thai } = both(createElement(StockCardTransactionsTable, { rows: [TXN_LOAD], totals: TOTALS, page: 1, pageSize: 25, sort: { key: "date", dir: "asc" }, onSort: noop }));
    expect(en).toContain(">Doc No<");
    expect(en).toContain(">Total<");
    expect(en).toContain(">In<");
    expect(thai).toContain(">เลขที่เอกสาร<");
    expect(thai).toContain(">รวม<");
    expect(thai).toContain(">เข้า<");
    expect(thai).toContain(">ออก<");
    expect(thai).toContain("เรียงตามวันที่");
    expect(thai).toContain(TXN_LOAD.docNo);
    expect(thai).toContain("โหลดของเข้าสต๊อก");
    expect(thai).not.toContain(">Total<");
  });

  it("header block, search, location, empty and error states", () => {
    const header = both(createElement(StockCardHeaderBlock, { header: HEADER_A }));
    expect(header.en).toContain("Stone Code");
    expect(header.th).toContain("รหัสอัญมณี");
    expect(header.th).toContain("Lot");

    const search = both(createElement(SearchBox, { value: "", onChange: noop, placeholder: "Search stone code, lot, vendor or stock ID", label: "Search stone code, lot, vendor or stock ID" }));
    expect(search.en).toContain('placeholder="Search stone code, lot, vendor or stock ID"');
    expect(search.th).toContain('placeholder="ค้นหารหัสอัญมณี Lot ผู้ขาย หรือ Stock ID"');

    const location = both(createElement(LocationSelect, { value: "", locations: ["Safe A"], loading: false, onChange: noop }));
    expect(location.th).toContain("ที่เก็บสินค้าทั้งหมด");
    expect(location.th).toContain("Safe A");

    const empty = both(createElement(EmptyCard, { message: "No stock matches these filters.", onClear: noop }));
    expect(empty.en).toContain("Clear filters");
    expect(empty.th).toContain("ไม่มีสต๊อกที่ตรงกับตัวกรอง");
    expect(empty.th).toContain("ล้างตัวกรอง");

    const error = both(createElement(ErrorBanner, { message: "Too many transactions; narrow the date range.", onRetry: noop }));
    expect(error.th).toContain("รายการเคลื่อนไหวมากเกินไป");
    expect(error.th).toContain("ลองอีกครั้ง");
  });

  it("Stock Value price caption, tooltip and reserved line", () => {
    const price = both(createElement(PriceBlock, { price: "100", source: "PRICE_LIST", label: null, priceRef: null }));
    expect(price.en).toContain("Price list");
    expect(price.th).toContain("ราคาตั้ง");
    expect(price.th).toContain('title="ราคาตั้ง: ราคาขายของ Stock ID"');

    const reserved = both(createElement(ReservedNote, { part: { reservedPcs: 2, reservedWeightCt: "0", reservedValue: "500" }, unit: "PCS" }));
    expect(reserved.en).toContain("incl. reserved 2 pcs at Reserve price");
    expect(reserved.th).toContain("รวมของจอง 2 pcs ที่ราคาใบจอง");
  });

  it("Aging Stock cells", () => {
    const days = both(createElement(AgingDays, { days: 400, loadDate: "2025-11-01" }));
    expect(days.en).toContain("400 days, over one year");
    expect(days.th).toContain("400 วัน เกินหนึ่งปี");
    expect(days.th).toContain("โหลดเข้า 01/11/2025");
    expect(both(createElement(AgingStartDate, { date: "2026-01-02", kind: "TRANSFER", restarted: true })).th).toContain("ย้ายที่เก็บ");
  });

  it("Memo / Purchase Outstanding KPI cards, due label, pager and empty state", () => {
    const kpi = both(createElement(KpiCards, { summary: { documents: 5, overdue: 3, dueIn7Days: 1, grandTotal: "1467048.75", companyCurrency: "THB" }, loading: false }));
    expect(kpi.en).toContain("Due in 7 days");
    expect(kpi.th).toContain("เกินกำหนด");
    expect(kpi.th).toContain("ครบกำหนดใน 7 วัน");
    expect(kpi.th).toContain("ยอดสุทธิ");
    expect(kpi.th).toContain("1,467,048.75");

    expect(both(createElement(DueLabel, { dueInDays: -4 })).th).toContain("เกิน 4 วัน");

    const pager = both(createElement(Pager, { page: 2, pageSize: 25, total: 60, onPage: noop, onPageSize: noop }));
    expect(pager.en).toContain("Showing 26–50 out of 60 items");
    expect(pager.th).toContain("แสดง 26–50 จาก 60 รายการ");
    expect(pager.th).toContain("25 / หน้า");
    expect(pager.th).toContain('aria-label="หน้าถัดไป"');

    expect(both(createElement(EmptyState, { filtered: false, onClear: noop, emptyText: "Nothing outstanding to purchase from vendors." })).th).toContain("ไม่มีรายการคงค้างที่ต้องซื้อจากผู้ขาย");
  });

  it("O/S Payable status badge and due caption", () => {
    const badge = both(createElement(StatusBadge, { status: "SETTLED" }));
    expect(badge.en).toContain("Paid");
    expect(badge.th).toContain("ชำระแล้ว");
    expect(both(createElement(StatusBadge, { status: "OPEN" })).th).toContain("ยังไม่ถึงกำหนด");
    const due = both(createElement(DueCell, { dueDate: "2026-12-01", overdueDays: 3 }));
    expect(due.en).toContain("3 days overdue");
    expect(due.th).toContain("เกินกำหนด 3 วัน");
  });

  it("Customize view column names and report date range labels", () => {
    const column = both(createElement("ul", null, createElement(ColumnSwitch, { id: "c", label: "Stone detail line", checked: true })));
    expect(column.en).toContain("Stone detail line");
    expect(column.th).toContain("บรรทัดรายละเอียดอัญมณี");

    const range = both(createElement(ReportDateRange, { label: "Load date", from: "", to: "", onFrom: noop, onTo: noop }));
    expect(range.en).toContain('aria-label="Load date"');
    expect(range.th).toContain('aria-label="วันที่โหลดเข้า"');
    expect(range.th).toContain('aria-label="วันที่โหลดเข้าตั้งแต่"');
  });
});
