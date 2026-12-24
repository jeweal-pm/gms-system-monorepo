import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ComponentProps, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { LoadModeDialog } from "@/features/load-to-stock/components/load-mode-dialog";
import { EMPTY_ROW_TEXT, LoadModeChip, STOCK_ID_PENDING } from "@/features/load-to-stock/components/load-table";
import { exceedsMessage, MESSAGES as LOAD_MESSAGES } from "@/features/load-to-stock/form";
import { MergeSplitModeDialog } from "@/features/merge-split/components/mode-dialog";
import { TransferTable } from "@/features/stock-transfer-location/components/transfer-table";
import { lotToRow } from "@/features/stock-transfer-location/form";
import { AdjustmentTable } from "@/features/stock-adjustment/components/adjustment-table";
import { SettlementTable } from "@/features/settlement/components/settlement-table";
import { PaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import { RECEIVABLE_LABELS, saleDocumentHref, toSettlementRow } from "@/features/receivable/form";
import { PickerFooter, PickerTh } from "@/features/trade-document/picker-ui";
import { dec } from "@/features/quotation/lib/decimal";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import type { NavTextKey } from "@/features/home/nav-text";
import { authTrpc, createAuthTrpcClient } from "@/lib/auth-trpc";
import { createMasterTrpcClient, masterTrpc } from "@/lib/master-trpc";
import { LINE1, LINES } from "../load-to-stock/fixtures";
import { OWN_A, OWN_B } from "../merge-split/fixtures";
import { stockLot } from "../stock-transfer-location/fixtures";
import { bank, tableRow } from "../receivable/fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
function inLocale(locale: Locale, element: ReactElement) {
  const queryClient = new QueryClient();
  queryClient.setQueryData(getQueryKey(authTrpc.permission.mine, undefined, "query"), { isSuperAdmin: true, permissions: [] });
  const authProps = { client: createAuthTrpcClient(), queryClient } as ComponentProps<typeof authTrpc.Provider>;
  const masterProps = { client: createMasterTrpcClient(), queryClient } as ComponentProps<typeof masterTrpc.Provider>;
  const tree = createElement(QueryClientProvider, { client: queryClient }, createElement(authTrpc.Provider, authProps, createElement(masterTrpc.Provider, masterProps, element)));
  // eslint-disable-next-line react/no-children-prop
  return decoded(renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: tree })));
}
const both = (element: ReactElement) => ({ en: inLocale("en", element), th: inLocale("th", element) });
const noop = () => undefined;

const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);

/** i18n FE-I18N-004 (owner 2026-12-22): Load / Merge-Split / Transfer / Adjustment / Payable-Receivable in Thai; English unchanged. */
describe("stock document text (FE-I18N-004 stock documents)", () => {
  it("dialog and picker wording explains what each choice does to stock", () => {
    expect(th("How should these PU lines go into stock?")).toBe("จะนำรายการ PU เหล่านี้เข้าสต๊อกแบบไหน?");
    expect(th("Add From Purchase")).toBe("เพิ่มจากใบซื้อ");
    expect(th("New on load")).toBe("สร้างใหม่ตอนโหลด");
    expect(th("From Memo Stock")).toBe("จาก Memo Stock");
    expect(th("Back to list")).toBe("กลับไปที่รายการ");
    expect(th("Create 3 load rows")).toBe("สร้าง 3 แถว");
    expect(th("3 selected")).toBe("เลือก 3 รายการ");
    expect(th("Clear All")).toBe("ล้างทั้งหมด");
  });

  it("patterns keep document numbers, amounts and parties as data", () => {
    expect(th("Row 2: check this value")).toBe("แถว 2: ตรวจสอบค่านี้");
    expect(th("Select line from PU2610-031")).toBe("เลือกรายการจาก PU2610-031");
    expect(th("This payable was deleted.")).toBe("เจ้าหนี้นี้ถูกลบแล้ว");
    expect(th("This receivable was deleted.")).toBe("ลูกหนี้นี้ถูกลบแล้ว");
    expect(th("RC-001 saved · 1,200.00 THB received from ABC Co.")).toBe("บันทึก RC-001 แล้ว · รับ 1,200.00 THB จาก ABC Co");
    expect(th("PA-001 saved · 1,200.00 THB paid to ABC Co.")).toBe("บันทึก PA-001 แล้ว · จ่าย 1,200.00 THB ให้ ABC Co");
    expect(th("Remark for SLGMS2609001")).toBe("หมายเหตุ SLGMS2609001");
    // A one-source note is "from" a document, not a date range start.
    expect(th("From ST-0001")).toBe("จาก ST-0001");
    expect(th("From PU2610-031")).toBe("จาก PU2610-031");
    expect(th("From SLGMS2609001")).toBe("จาก SLGMS2609001");
    expect(th("From 22/12/26")).toBe("ตั้งแต่ 22/12/26");
    expect(th("From 22 Dec 2026")).toBe("ตั้งแต่ 22 Dec 2026");
  });

  it("Load mode dialog and chip", () => {
    const { en, th: thai } = both(createElement(LoadModeDialog, { picked: LINES, documentMode: "", currency: "THB", onBack: noop, onCreate: noop }));
    expect(en).toContain("How should these PU lines go into stock?");
    expect(en).toContain("Back to list");
    expect(thai).toContain("จะนำรายการ PU เหล่านี้เข้าสต๊อกแบบไหน?");
    expect(thai).toContain("กลับไปที่รายการ");
    expect(thai).toContain("สร้าง 3 แถว");
    expect(thai).not.toContain("พลอย");
    expect(thai).not.toContain("Back to list");
    expect(inLocale("th", createElement(LoadModeChip, { mode: "MERGE" }))).toContain("รวมสต๊อก");
    expect(inLocale("en", createElement(LoadModeChip, { mode: "MERGE" }))).toContain("Merge");
  });

  it("Load to Stock wording (INV-20261223-001): real button, Stock ID timing, select a location, totals, no duplicate price", () => {
    expect(th(EMPTY_ROW_TEXT)).toBe("แถวว่าง · คลิกเพื่อเลือกรายการ PU หรือกดปุ่มเลือกจากใบซื้อด้านบน");
    expect(th(EMPTY_ROW_TEXT)).not.toContain("ปุ่มโหลด");
    expect(th(STOCK_ID_PENDING)).toBe("Stock ID ออกเมื่อบันทึกหรืออนุมัติ");
    expect(th("Issued on save, or on approval when approval is on")).toBe("ออกเมื่อบันทึก หรือเมื่ออนุมัติถ้าเปิดการอนุมัติ");
    expect(th(`Row 1: ${LOAD_MESSAGES.location}`)).toBe("แถว 1: เลือกที่เก็บสินค้า");
    expect(th(`Row 2: ${exceedsMessage(LINE1)}`)).toBe("แถว 2: ยอดรวมของแถวเกิน 10 pcs / 12.400 ct ที่เหลือใน PU2610-031");
    expect(th("Press Edit to pick PU lines")).toBe("กดแก้ไขก่อนเพื่อเลือกรายการ PU");
    const perPcs = { ...LINE1, priceUnit: "PER_PCS" as const, unitPrice: "500.00", remainingPcs: 2, remainingAmountBase: "1000.00", purchase: { ...LINE1.purchase, currency: "THB" } };
    const dialog = both(createElement(LoadModeDialog, { picked: [perPcs, LINES[1]!], documentMode: "", currency: "THB", onBack: noop, onCreate: noop }));
    expect(dialog.th).toContain("PU2610-031 · 500.00 THB ต่อ pcs<");
    expect(dialog.th).not.toContain("ต่อ pc ");
    expect(dialog.th).not.toContain("ต่อ pc)");
    expect(dialog.en).toContain("PU2610-031 · 500.00 THB per pcs<");
  });

  it("Merge/Split mode dialog", () => {
    const { en, th: thai } = both(createElement(MergeSplitModeDialog, { picked: [OWN_A, OWN_B], documentMode: "", currency: "THB", onBack: noop, onCreate: noop }));
    expect(en).toContain("Back to list");
    expect(thai).toContain("กลับไปที่รายการ");
    expect(thai).not.toContain("Back to list");
  });

  it("shared picker footer and sortable header", () => {
    const footer = both(createElement(PickerFooter, { count: 2, onCancel: noop, onOk: noop }));
    expect(footer.en).toContain("2 selected");
    expect(footer.th).toContain("เลือก 2 รายการ");
    expect(footer.th).toContain("ตกลง");
    const head = both(createElement("table", null, createElement("thead", null, createElement("tr", null, createElement(PickerTh, { title: "PU No." })))));
    expect(head.en).toContain("PU no.");
    expect(head.th).toContain("เลขที่ PU");
  });

  it("Transfer and Adjustment tables", () => {
    const transfer = both(
      createElement(TransferTable, {
        rows: [{ ...lotToRow(stockLot()), key: "k1" }],
        locations: ["Safe A"],
        readOnly: false,
        checkedKeys: new Set<string>(),
        rowErrors: new Map(),
        onToggleCheck: noop,
        onToggleAll: noop,
        onRemove: noop,
        onLocation: noop,
        onPcs: noop,
        onWeight: noop,
        onPickEmpty: noop,
      }),
    );
    expect(transfer.en).toContain("Select Location");
    expect(transfer.th).not.toContain("Select Location");
    const adjustment = both(createElement(AdjustmentTable, { lines: [], editable: true, selected: new Set<string>(), onSelect: noop, onSelectAll: noop, onChange: noop, onRemove: noop, onPick: noop }));
    expect(adjustment.en).toContain("Physical");
    expect(adjustment.th).toContain("นับได้จริง");
    expect(adjustment.th).toContain("ผลต่าง");
  });

  it("Settlement table and payment methods", () => {
    const table = both(
      createElement(SettlementTable, {
        labels: RECEIVABLE_LABELS,
        documentHref: saleDocumentHref,
        rows: [toSettlementRow(tableRow())],
        companyCurrency: "THB",
        readOnly: false,
        errors: new Map(),
        today: "2026-12-02",
        onAmountChange: noop,
        onRemarkChange: noop,
        onRemove: noop,
      }),
    );
    expect(table.en).toContain('aria-label="Remark for SLGMS2609001"');
    expect(table.en).toContain("Total");
    expect(table.th).toContain('aria-label="หมายเหตุ SLGMS2609001"');
    expect(table.th).toContain("SLGMS2609001");
    const panel = both(createElement(PaymentMethodsPanel, { labels: RECEIVABLE_LABELS, payments: [bank()], grandTotal: dec("100"), currency: "THB", readOnly: false, failed: false, errors: new Map(), onChange: noop, onToast: noop }));
    expect(panel.en).toContain("Payment Methods");
    expect(panel.en).toContain("Attach Slip");
    expect(panel.th).toContain("แนบสลิป");
    expect(panel.th).not.toContain("Attach Slip");
  });
});
