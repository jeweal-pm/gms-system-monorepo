import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Toast } from "@/components/ui/toast";
import { QuotationHeader } from "@/features/quotation/components/header/QuotationHeader";
import { ItemEditorShell } from "@/features/quotation/components/items/ItemEditorPanel";
import { ItemSelectionBar } from "@/features/trade-document/item-selection-bar";
import { DeletedBanner } from "@/features/trade-document/document-api";
import { ReviewActions } from "@/features/approve-center/components/ApprovalTable";
import { DISCARD_CHANGES_CONFIRM, deleteDocumentConfirm, restoreDocumentConfirm } from "@/features/quotation/components/use-confirm";
import { savedMessage, sendToApproveConfirm, flowStatusNote, FLOW_STATUS_LABELS } from "@/features/trade-document/flow-status";
import { invalidSaveMessage } from "@/features/trade-document/document-form";
import { mapMemoReceiveError, memoReceiveLoadError } from "@/features/memo-receive/api";
import { MEMO_RECEIVE_KIND } from "@/features/memo-receive/defaults";
import { itemColumns } from "@/features/quotation/components/items/ItemTable";
import { exchangeRateLabel } from "@/features/quotation/lib/format";
import { masterCodeDestinations, SETUP_TEXT_KEYS, setupLandingTiles } from "@/features/setup/setup-destinations";
import { SetupTileUnavailable } from "@/features/setup/setup-tile";
import { docTextOf, TX_MAX_LENGTH } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import type { NavTextKey } from "@/features/home/nav-text";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => ({ data: null }) } }));

const inLocale = (locale: Locale, element: ReactElement) =>
  // eslint-disable-next-line react/no-children-prop
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }));

const noop = () => undefined;

/** The Thai translator without React: same lookup as `useDocText`, formatting `{name}` by hand. */
const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);

/** i18n FE-I18N-004 (owner 2026-12-21): document buttons, Memo Receive and Setup in Thai; English unchanged. */
describe("document text (FE-I18N-004)", () => {
  it("text longer than TX_MAX_LENGTH is shown as sent (bounded pattern matching)", () => {
    const long = `Row 1: ${"x".repeat(TX_MAX_LENGTH)}`;
    expect(th(long)).toBe(long);
  });

  it("each English template is listed once, so a text has one Thai meaning", () => {
    const english = Object.values(MESSAGES.en.doc);
    expect(new Set(english).size).toBe(english.length);
  });

  it("buttons and labels translate exactly; unknown text stays as given", () => {
    expect(th("Create New")).toBe("สร้างใหม่");
    expect(th("Save")).toBe("บันทึก");
    expect(th("Send to approve")).toBe("ส่งอนุมัติ");
    expect(th("Approve")).toBe("อนุมัติ");
    expect(th("Reject")).toBe("ไม่อนุมัติ");
    expect(th("Next row")).toBe("แถวถัดไป");
    expect(th("MR-2026-0001")).toBe("MR-2026-0001");
    expect(th("")).toBe("");
  });

  it("messages built in code translate as patterns, with their parts translated too", () => {
    expect(th(savedMessage("MR-1", { status: "DRAFT" }))).toBe("บันทึก MR-1 เป็นฉบับร่างแล้ว");
    expect(th(savedMessage("MR-1", { status: "APPROVED" }))).toBe("บันทึก MR-1 แล้ว");
    expect(th(invalidSaveMessage([undefined, "Required"]))).toBe("แถว 2: จำเป็นต้องกรอก");
    expect(th(invalidSaveMessage([]))).toBe("กรุณากรอกข้อมูลที่จำเป็นให้ครบ");
    expect(th(restoreDocumentConfirm("MR-1", "Draft").body)).toBe("เอกสารจะกลับเป็นสถานะ ฉบับร่าง และแก้ไขได้อีกครั้ง");
    expect(th(deleteDocumentConfirm("MR-1").title)).toBe("ลบ MR-1 หรือไม่?");
    expect(th(DISCARD_CHANGES_CONFIRM.confirmLabel)).toBe("ทิ้งการแก้ไข");
    expect(th(sendToApproveConfirm("MR-1").title)).toBe("ส่ง MR-1 ขออนุมัติหรือไม่?");
    expect(th("Up to 50 rows")).toBe("สูงสุด 50 แถว");
    expect(th(exchangeRateLabel("THB", "USD"))).toBe("อัตราแลกเปลี่ยน (THB ต่อ 1 USD)");
  });

  it("document names come from the menu glossary", () => {
    expect(th("Memo Receive No.:")).toBe("เลขที่ใบยืมสินค้าเข้า:");
    expect(th("Memo Receive Details")).toBe("รายละเอียดใบยืมสินค้าเข้า");
    expect(th("Reserve No.:")).toBe("เลขที่ใบจอง:");
    expect(th("Duplicated as a new memo receive")).toBe("คัดลอกเป็นใบยืมสินค้าเข้าใหม่แล้ว");
    expect(th(memoReceiveLoadError(new Error("x")))).toBe("โหลดใบยืมสินค้าเข้านี้ไม่สำเร็จ ลองอีกครั้ง");
    expect(th(memoReceiveLoadError(new Error("x"), "vendors"))).toBe("โหลดผู้ขายไม่สำเร็จ ลองอีกครั้ง");
    expect(th("You don't have permission to view memo receives.")).toBe("คุณไม่มีสิทธิ์ดูใบยืมสินค้าเข้า");
    expect(th("This Memo Receive no longer exists.")).toBe("ใบยืมสินค้าเข้านี้ไม่มีอยู่แล้ว");
  });

  it("every Memo Receive error, status note and column has Thai text", () => {
    const outcome = mapMemoReceiveError(new Error("network"));
    expect(th(outcome.message)).not.toBe(outcome.message);
    const flow = { autoApproved: false, revisionCount: 0, canEdit: false, canDelete: false, canSubmit: false, usedBy: null, review: null };
    expect(th(flowStatusNote({ ...flow, status: "PENDING_APPROVAL" })?.text ?? "")).toContain("รออนุมัติ");
    expect(th(flowStatusNote({ ...flow, status: "REJECTED", review: { action: "REJECT", note: "Wrong price", at: "", byName: null } })?.text ?? "")).toBe("เหตุผล: Wrong price · อ่านอย่างเดียว");
    for (const status of Object.values(FLOW_STATUS_LABELS)) expect(th(status?.label ?? "")).not.toBe(status?.label);
    const kept = new Set(["Stock ID", "Lot", "Pcs", "Stock ID · Lot"]);
    for (const column of itemColumns(false, false, true)) {
      if (!kept.has(column.title)) expect(th(column.title), column.title).not.toBe(column.title);
      if (column.sub && !kept.has(column.sub)) expect(th(column.sub), column.sub).not.toBe(column.sub);
    }
    expect(th(MEMO_RECEIVE_KIND.emptyRowText)).toBe("แถวว่าง · คลิกเพื่อกรอกข้อมูล");
    expect(th(MEMO_RECEIVE_KIND.documentNote.hint ?? "")).toBe("หมายเหตุของใบยืมสินค้าเข้านี้");
  });

  it("document action bar: English unchanged, Thai buttons", () => {
    const props = {
      docNo: "MR-1",
      isPreview: false,
      status: "PENDING_APPROVAL" as const,
      mode: "view" as const,
      saving: false,
      canSave: true,
      canCreate: true,
      canEdit: true,
      canDelete: true,
      noLabel: "Memo Receive No.:",
      newHref: "/memo/memo-receive",
      statusLabels: FLOW_STATUS_LABELS,
      actions: { onCancel: noop, onSave: noop, onEdit: noop, onDelete: noop, onDuplicate: noop, onRefresh: noop },
      exportActions: { print: { disabledReason: "Save the document before printing" } },
    };
    const en = inLocale("en", createElement(QuotationHeader, props));
    for (const text of ["Memo Receive No.:", "Create New", ">Cancel<", ">Save<", "Edit", "Delete", "Status:", "Pending Approval", 'aria-label="Duplicate"', 'title="Save the document before printing"']) expect(en).toContain(text);
    const thai = inLocale("th", createElement(QuotationHeader, props));
    for (const text of ["เลขที่ใบยืมสินค้าเข้า:", "สร้างใหม่", ">ยกเลิก<", ">บันทึก<", "แก้ไข", "ลบ", "สถานะ:", "รออนุมัติ", 'aria-label="คัดลอก"', 'aria-label="พิมพ์"', 'title="บันทึกเอกสารก่อนพิมพ์"']) expect(thai).toContain(text);
    expect(thai).not.toContain("Create New");
  });

  it("row panel frame: Row x of y, Remove row, Close, Next row", () => {
    const props = { index: 0, total: 3, readOnly: false, title: "x", onPrev: noop, onNext: noop, onNextRow: noop, onRemove: noop, onClose: noop, children: null };
    const en = inLocale("en", createElement(ItemEditorShell, props));
    for (const text of ["Row 1 of 3", "Remove row", ">Close<", "Next row"]) expect(en).toContain(text);
    const thai = inLocale("th", createElement(ItemEditorShell, props));
    for (const text of ["แถว 1 จาก 3", "ลบแถว", ">ปิด<", "แถวถัดไป", 'aria-label="แถวก่อนหน้า"']) expect(thai).toContain(text);
  });

  it("selection bar, deleted banner, approve buttons and toast in Thai", () => {
    const bar = inLocale("th", createElement(ItemSelectionBar, { count: 2, total: 5, onSelectAll: noop, onClear: noop, onRemove: noop }));
    for (const text of ["เลือก 2 รายการ", "เลือกทั้งหมด (5)", "</svg> ลบ</button>"]) expect(bar).toContain(text);
    const banner = inLocale("th", createElement(DeletedBanner, { text: "Deleted by another user on 01/12/2026 10:00", canRestore: true, busy: false, onRestore: noop }));
    expect(banner).toContain("ลบโดย ผู้ใช้อื่น เมื่อ 01/12/2026 10:00");
    expect(banner).toContain("กู้คืน");
    const actions = { docNo: "MR-1", revisionCount: 0, disabled: false, busy: false, onReject: noop, onRevise: noop, onApprove: noop };
    expect(inLocale("en", createElement(ReviewActions, actions))).toContain("Reject…");
    const thai = inLocale("th", createElement(ReviewActions, actions));
    for (const text of ["ไม่อนุมัติ…", "ส่งกลับแก้ไข…", ">อนุมัติ<", 'aria-label="อนุมัติ MR-1"']) expect(thai).toContain(text);
    expect(inLocale("en", createElement(Toast, { message: "Refreshed", onClose: noop }))).toContain("Refreshed");
    expect(inLocale("th", createElement(Toast, { message: "Refreshed", onClose: noop }))).toContain("รีเฟรชแล้ว");
  });
});

describe("Setup page text (FE-I18N-004)", () => {
  it("every Setup and Master Code tile has a message; English repeats the tile label", () => {
    for (const tile of [...setupLandingTiles, ...masterCodeDestinations]) {
      const key = SETUP_TEXT_KEYS[tile.id];
      expect(key, tile.id).toBeDefined();
      expect(MESSAGES.en.setup[key]).toBe(tile.label);
      expect(MESSAGES.th.setup[key]).not.toBe(tile.label);
    }
    expect(MESSAGES.th.setup.masterCode).toBe("ข้อมูลหลัก");
    expect(MESSAGES.th.setup.locationMaster).toBe("ข้อมูลที่เก็บสินค้า");
  });

  it("a tile that is not available yet says so per language", () => {
    const tile = { label: "โรงงานอัญมณี", icon: () => null, color: "stone" as const, variant: "landing" as const };
    expect(inLocale("th", createElement(SetupTileUnavailable, tile))).toContain('title="โรงงานอัญมณี ยังไม่พร้อมใช้งาน"');
    expect(inLocale("en", createElement(SetupTileUnavailable, { ...tile, label: "Stone Factory" }))).toContain('title="Stone Factory isn&#x27;t available yet"');
  });
});
