/* eslint-disable react/no-children-prop -- createElement with typed children props in a .ts test */
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Button, IconButton } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextField } from "@/components/ui/outlined-field";
import { Switch } from "@/components/ui/switch";
import { ApprovalEmptyState, TableHead, UnavailableAction } from "@/features/approve-center/components/ApprovalTable";
import { APPROVE_MENUS, searchPlaceholder, type AvailableMenu } from "@/features/approve-center/menus";
import { approveConfirm, bulkConfirm, bulkProgress, bulkResult, EMPTY_TEXT, EMPTY_TITLE, REVISE_LIMIT_REASON, reviewText } from "@/features/approve-center/model";
import { TransactionsDrawer } from "@/features/document-setup/components/transactions-drawer";
import { navTextOf, type NavTextKey } from "@/features/home/nav-text";
import { PartnerDrawer } from "@/features/partner/components/partner-drawer";
import { PartnerPageHeader } from "@/features/partner/components/partner-page-header";
import { STONE_PAGES } from "@/features/stone-master/kinds";
import { mapDeleteError } from "@/features/stone-master/api";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const inLocale = (locale: Locale, element: ReactElement) =>
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }));

const noop = () => undefined;
const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);
const stoneGroup = STONE_PAGES[0]!;

/** i18n FE-I18N-004 (owner 2026-12-21): Setup master pages, Document Setup and Approve in Thai; English unchanged. */
describe("master, document setup and approve text (FE-I18N-004)", () => {
  it("Stone Master pages use the glossary in the menu, breadcrumbs and tab titles", () => {
    const nav = navTextOf((key) => MESSAGES.th.nav[key], (name) => `${name}ใหม่`);
    expect(STONE_PAGES.map((page) => nav.label(page.navLabel))).toEqual(["กลุ่มอัญมณี", "ชื่ออัญมณี", "ขนาด", "รูปทรง", "สี", "การเจียระไน", "ความสะอาด", "คุณภาพ", "รหัสอัญมณี"]);
    expect(navTextOf((key) => MESSAGES.en.nav[key], (name) => `New ${name}`).label("Stone Group")).toBe("Stone Group");
  });

  it("master page text: entity names translate in any letter case or plural; record data stays", () => {
    expect(th("Add Stone Group")).toBe("เพิ่มกลุ่มอัญมณี");
    expect(th("Stone Group List 12")).toBe("รายการกลุ่มอัญมณี 12");
    expect(th("Print saved stone group")).toBe("พิมพ์กลุ่มอัญมณีที่บันทึกแล้ว");
    expect(th("Hide clarities panel")).toBe("ซ่อนแผงความสะอาด");
    expect(th("Keep location")).toBe("เก็บที่เก็บสินค้าไว้");
    expect(th("Delete Blue?")).toBe("ลบ Blue หรือไม่?");
    expect(th("e.g. D")).toBe("เช่น D");
    expect(th("Copied from SAFE1111. Enter a new name, then save.")).toBe("คัดลอกจาก SAFE1111 แล้ว กรอกชื่อใหม่ แล้วบันทึก");
    expect(th("Manual code")).toBe("กำหนดรหัสเอง");
    expect(th("Code Name is required")).toBe("กรุณากรอกรหัส");
    expect(th(mapDeleteError(new Error("x"), "Stone Group").message)).toBe("ลบไม่สำเร็จ ลองอีกครั้ง");
    // Tester list 2026-12 #1: the in-use refusals of customer / vendor / location read in Thai.
    for (const name of ["customer", "vendor", "location", "shape"]) expect(th(`This ${name} is used by other records. Turn off Active instead.`)).toMatch(/มีข้อมูลอื่นใช้อยู่ ให้ปิด ใช้งาน แทน$/);
    expect(th("Blue")).toBe("Blue");
    expect(th("SAFE1111")).toBe("SAFE1111");
  });

  it("shared header and list panel: Thai text, English unchanged, record names as saved", () => {
    const header = {
      entity: stoneGroup.entity, formId: "f", mode: "create" as const, recordName: undefined, total: 3, savedLoaded: false,
      canAdd: true, canEdit: true, canDelete: true, canPrint: true, submitting: false, deleting: false, refreshing: false,
      onPrint: noop, onDuplicate: noop, onRefresh: noop, onCreate: noop, onCancel: noop, onEdit: noop, onDelete: noop,
    };
    const en = inLocale("en", createElement(PartnerPageHeader, header));
    expect(en).toContain("Add Stone Group");
    expect(en).toContain("Stone Group List 3");
    expect(en).toContain('title="Refresh"');
    const thai = inLocale("th", createElement(PartnerPageHeader, header));
    for (const text of ["เพิ่มกลุ่มอัญมณี", "รายการกลุ่มอัญมณี 3", "สร้างกลุ่มอัญมณี", "ยกเลิก", "บันทึก", "แก้ไข", "ลบ", 'title="พิมพ์กลุ่มอัญมณีที่บันทึกแล้ว"', 'title="รีเฟรช"', 'title="คัดลอกกลุ่มอัญมณี"']) {
      expect(thai).toContain(text);
    }
    expect(inLocale("th", createElement(PartnerPageHeader, { ...header, mode: "view" as const, recordName: "Blue", savedLoaded: true }))).toContain(">Blue</h1>");

    const list = { data: { pages: [{ items: [{ id: "1", name: "Blue", code: "BL", active: false }] }] }, error: null, isPending: false, isError: false, isSuccess: true, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: async () => undefined, refetch: async () => undefined };
    const drawer = { entity: stoneGroup.entity, open: true, total: 1, query: "", search: "", maxSearchLength: 100, onQueryChange: noop, list, loadErrorMessage: () => "", draft: true, draftSelected: true, selectedId: null, onSelectDraft: noop, onSelectItem: noop, onClose: noop, searchPlaceholder: stoneGroup.searchPlaceholder };
    const panel = inLocale("th", createElement(PartnerDrawer, drawer));
    for (const text of ["กลุ่มอัญมณีใหม่", "ยังไม่ได้บันทึก", "ฉบับร่าง", "ไม่ใช้งาน", 'placeholder="ค้นหารหัสหรือชื่อ..."', "Blue", "BL"]) expect(panel).toContain(text);
    expect(inLocale("en", createElement(PartnerDrawer, drawer))).toContain("New stone group");
  });

  it("shared fields, cards, switches, badges, buttons and confirm dialogs follow the language", () => {
    const thai = inLocale(
      "th",
      createElement(Card, { title: "Document Numbering", titleId: "t", children: [
        createElement(TextField, { key: "a", id: "n", label: "Name", placeholder: "e.g. PURCHASE ORDER", error: "Name is required" }),
        createElement(Switch, { key: "b", id: "s", label: "Active", checked: true, onChange: noop }),
        createElement(Badge, { key: "c", variant: "default", children: "In use" }),
        createElement(Button, { key: "d", title: "Retry", children: "Retry" }),
        createElement(IconButton, { key: "e", label: "Export to Excel", unavailableReason: "You don't have permission to export to Excel", children: "x" }),
      ] }),
    );
    for (const text of ["เลขที่เอกสาร", "ชื่อ", 'placeholder="เช่น PURCHASE ORDER"', "กรุณากรอกชื่อ", "ใช้งาน", "ใช้งานอยู่", "ลองอีกครั้ง", 'aria-label="ส่งออก Excel"', "คุณไม่มีสิทธิ์ส่งออก Excel"]) {
      expect(thai).toContain(text);
    }
    const english = inLocale("en", createElement(TextField, { id: "n", label: "Name", placeholder: "e.g. PURCHASE ORDER" }));
    expect(english).toContain('placeholder="e.g. PURCHASE ORDER"');
    const dialog = { open: true, title: "Delete Blue?", body: "The stone group will be permanently deleted. This can't be undone. A record that other records use can't be deleted; turn off Active instead.", cancelLabel: "Keep stone group", confirmLabel: "Delete", pendingLabel: "Deleting...", pending: false, onCancel: noop, onConfirm: noop };
    const confirm = inLocale("th", createElement(ConfirmDialog, dialog));
    for (const text of ["ลบ Blue หรือไม่?", "กลุ่มอัญมณีจะถูกลบถาวร", "เก็บกลุ่มอัญมณีไว้"]) expect(confirm).toContain(text);
  });

  it("Document Setup transactions panel: menu names for document types, codes stay", () => {
    const items = [
      { transactionKey: "quotation", label: "Quotation", defaultCode: "QT", configured: true, code: "QT" },
      { transactionKey: "reserve", label: "Reserve", defaultCode: "RS", configured: false, code: null },
      { transactionKey: "purchase-order", label: "Purchase Order", defaultCode: "PO", configured: true, code: "PO" },
    ];
    const props = { open: true, items, status: "success" as const, onRetry: noop, selectedKey: null, onSelect: noop, onClose: noop };
    const thai = inLocale("th", createElement(TransactionsDrawer, props));
    for (const text of ["ประเภทเอกสาร", 'placeholder="ค้นหาประเภทเอกสาร..."', "ใบเสนอราคา", "ใบจอง", "QT", "ยังไม่ได้ตั้งค่า", "ใบสั่งซื้อ (PO)"]) expect(thai).toContain(text);
    expect(thai).not.toContain("จัดซื้อ");
    const english = inLocale("en", createElement(TransactionsDrawer, props));
    expect(english).toContain("Transactions");
    expect(english).toContain("Not set up");
    expect(english).toContain("Purchase Order (PO)");
    expect(th("Suffix (between Prefix and number), row 2")).toBe("คำต่อท้าย (ระหว่างคำนำหน้ากับตัวเลข) แถว 2");
  });

  it("Approve: columns, empty state, menus, search, confirms and review dialogs in Thai", () => {
    const head = inLocale("th", createElement("table", null, createElement(TableHead, { idle: true })));
    for (const text of ["เอกสาร", "รายละเอียด", "จำนวน", "มูลค่า", "ส่งเมื่อ", "สถานะ", "ดำเนินการ"]) expect(head).toContain(text);
    expect(inLocale("en", createElement("table", null, createElement(TableHead, { idle: true })))).toContain("Submitted");
    const empty = inLocale("th", createElement(ApprovalEmptyState, { title: EMPTY_TITLE, text: EMPTY_TEXT }));
    expect(empty).toContain("ไม่มีรายการรออนุมัติ");
    expect(empty).toContain("เอกสารทุกฉบับในเมนูนี้พิจารณาแล้ว");
    expect(inLocale("th", createElement(UnavailableAction, { label: "Revise…", reason: REVISE_LIMIT_REASON }))).toContain("เคยส่งกลับแก้ไขแล้ว 1 ครั้ง");

    // Every menu name and search placeholder has Thai text.
    const available = APPROVE_MENUS.filter((menu): menu is AvailableMenu => menu.availability === "available");
    for (const menu of APPROVE_MENUS) expect(th(menu.label)).not.toBe(menu.label);
    for (const menu of available) {
      expect(th(searchPlaceholder(menu))).not.toBe(searchPlaceholder(menu));
      expect(th(menu.consequence(1))).not.toBe(menu.consequence(1));
      expect(th(menu.consequence(3))).not.toBe(menu.consequence(3));
    }
    const quotation = available[0]!;
    expect(th(approveConfirm(quotation, "QT-1", 2).title)).toBe("อนุมัติ QT-1 หรือไม่?");
    expect(th(bulkConfirm(3).title)).toBe("อนุมัติเอกสาร 3 ฉบับหรือไม่?");
    expect(th(bulkProgress(1, 3))).toBe("กำลังอนุมัติ 1 จาก 3…");
    expect(th(bulkResult(2, 3, true))).toBe("อนุมัติแล้ว 2 จาก 3 หยุดแล้ว");
    for (const kind of ["reject", "revise"] as const) {
      const text = reviewText(kind, "QT-1");
      for (const part of [text.title, text.body, text.label, text.pendingLabel, text.required, text.success]) expect(th(part)).not.toBe(part);
    }
  });
});
