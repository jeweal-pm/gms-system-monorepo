import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CustomizeViewPanelShell } from "@/components/ui/customize-view";
import { MonthCalendar } from "@/components/ui/month-calendar";
import { ComboboxField } from "@/components/ui/combobox-field";
import { ScreenSizeGuard, MOBILE_TEXT, MOBILE_TITLE } from "@/components/ui/screen-size-guard";
import { DocumentFormSkeleton } from "@/components/ui/page-skeleton";
import { ColumnResizer } from "@/components/ui/column-resizer";
import { SidebarToggleButton } from "@/features/home/app-shell";
import { Breadcrumbs } from "@/features/home/breadcrumbs";
import { NAV_TEXT_KEYS, navTextOf, type NavTextKey } from "@/features/home/nav-text";
import { homeCards, railModules, setupOwnedPlaceholders, sidebarSections } from "@/features/home/navigation";
import { NavLabel } from "@/features/home/sidebar-disclosure";
import { TabBar } from "@/features/home/tabs/tab-bar";
import { MAX_TABS, TAB_LIMIT_MESSAGE, tabEvictedMessage } from "@/features/home/tabs/tab-state";
import { HomeCardView } from "@/features/home/home-dashboard";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const inLocale = (locale: Locale, element: ReactElement) =>
  // NextIntlClientProvider's props type requires `children`, so it is passed as a prop here.
  // eslint-disable-next-line react/no-children-prop
  renderToStaticMarkup(createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }));

const noop = () => undefined;

/** Every English name the shell shows from the navigation model (sidebar, rail, Home cards, Setup placeholders). */
function navigationNames(): string[] {
  const names = new Set<string>();
  for (const section of sidebarSections) {
    if (section.title) names.add(section.title);
    for (const item of section.items) {
      names.add(item.label);
      if (item.kind === "disclosure") for (const child of item.children) names.add(child.label);
    }
  }
  for (const rail of railModules) names.add(rail.label);
  for (const card of homeCards) {
    names.add(card.title);
    for (const block of card.blocks) if (block.title) names.add(block.title);
  }
  for (const placeholder of setupOwnedPlaceholders) names.add(placeholder.label);
  return [...names];
}

const translate = (locale: Locale) =>
  navTextOf(
    (key: NavTextKey) => MESSAGES[locale].nav[key],
    (name) => MESSAGES[locale].tabs.newDocument.replace("{name}", name),
  );

/** i18n FE-I18N-002: the app shell (sidebar, rail, breadcrumbs, tab bar, top bar) in English and Thai. */
describe("shell text (FE-I18N-002)", () => {
  it("every sidebar, rail, Home-card and Setup name has a message", () => {
    const missing = navigationNames().filter((name) => !Object.hasOwn(NAV_TEXT_KEYS, name));
    expect(missing).toEqual([]);
  });

  it("English messages repeat each English name exactly, so English output is unchanged", () => {
    for (const [english, key] of Object.entries(NAV_TEXT_KEYS)) expect(MESSAGES.en.nav[key]).toBe(english);
    expect(new Set(Object.values(NAV_TEXT_KEYS)).size).toBe(Object.keys(MESSAGES.en.nav).length);
    expect(TAB_LIMIT_MESSAGE).toBe(MESSAGES.en.tabs.limit.replace("{max}", String(MAX_TABS)));
    expect(tabEvictedMessage("A", "B")).toBe(MESSAGES.en.tabs.evicted.replace("{closed}", "A").replace("{opened}", "B"));
    expect(MOBILE_TITLE).toBe(MESSAGES.en.screenGuard.title);
    expect(MOBILE_TEXT).toBe(MESSAGES.en.screenGuard.text);
  });

  it("menu names follow the owner's Thai glossary (2026-12-21)", () => {
    const th = translate("th");
    expect(th.label("Home")).toBe("หน้าหลัก");
    expect(th.label("Inventory")).toBe("คลังสินค้า");
    expect(th.label("Stock Adjustment")).toBe("ปรับปรุงสต๊อก");
    expect(th.label("Reserve")).toBe("ใบจอง");
    expect(th.label("Load to Stock")).toBe("โหลดของเข้าสต๊อก");
    expect(th.label("Memo")).toBe("เมโม่");
    expect(th.label("Memo Receive")).toBe("ใบยืมสินค้าเข้า");
    expect(th.label("Approval")).toBe("ตั้งค่าการอนุมัติ");
    expect(translate("en").label("Approval")).toBe("Approval");
    expect(th.label("Memo Return")).toBe("ใบคืนสินค้า");
    expect(th.label("Memo Out")).toBe("ใบนำสินค้าออก");
    expect(th.label("Memo Out Return")).toBe("ใบรับคืนสินค้า");
    expect(th.label("Memo Outstanding")).toBe("รายการสินค้าคงค้าง");
    expect(th.label("Merge/Split")).toBe("รวม/แยกสต๊อก");
    expect(th.label("Stock Card")).toBe("สต๊อกการ์ด");
    expect(th.label("Aging Stock")).toBe("อายุสต๊อก");
    expect(th.label("Master Code")).toBe("ข้อมูลหลัก");
    expect(th.label("Location Master")).toBe("ข้อมูลที่เก็บสินค้า");
    // The owner spells สต๊อก (ไม้ตรี); no สต็อก is left in Thai.
    expect(JSON.stringify(MESSAGES.th)).not.toContain("สต็อก");
    // Not a menu name (a page-specific crumb): shown as given.
    expect(th.label("Stone Shape")).toBe("Stone Shape");
  });

  it("tab titles keep the document number and word a new document per language", () => {
    const en = translate("en");
    const th = translate("th");
    expect(en.title("Quotation · QT-1")).toBe("Quotation · QT-1");
    expect(th.title("Quotation · QT-1")).toBe("ใบเสนอราคา · QT-1");
    expect(en.title("New Quotation")).toBe("New Quotation");
    expect(th.title("New Quotation")).toBe("ใบเสนอราคา ใหม่");
    expect(th.title("New Thing")).toBe("New Thing");
    expect(th.title("Approve")).toBe("อนุมัติ");
  });

  it("breadcrumbs: English unchanged, Thai menu names", () => {
    const items = [{ label: "Home", href: "/" }, { label: "Inventory" }, { label: "Load to Stock" }];
    const en = inLocale("en", createElement(Breadcrumbs, { items }));
    expect(en).toContain('aria-label="Breadcrumb"');
    expect(en).toContain(">Home</a>");
    expect(en).toContain(">Inventory</span>");
    const th = inLocale("th", createElement(Breadcrumbs, { items }));
    expect(th).toContain('aria-label="ตำแหน่งหน้า"');
    expect(th).toContain(">หน้าหลัก</a>");
    expect(th).toContain(">คลังสินค้า</span>");
    expect(th).toContain(">โหลดของเข้าสต๊อก</span>");
  });

  it("tab bar: Close all, pinned Home, tab names and close buttons per language", () => {
    const tabs = [
      { id: "1", path: "/sale/sale", url: "/sale/sale", title: "Sale · SO-7", dirty: true },
      { id: "2", path: "/inventory/stock-adjustment", url: "/inventory/stock-adjustment", title: "Stock Adjustment", dirty: false },
    ];
    const props = { tabs, activeId: "2", onSelect: noop, onClose: noop, onCloseAll: noop };
    const en = inLocale("en", createElement(TabBar, props));
    expect(en).toContain("Close all");
    expect(en).toContain('aria-label="Close Sale · SO-7"');
    expect(en).toContain('aria-label="Unsaved changes"');
    expect(en).toContain('aria-label="2 open tabs"');
    const th = inLocale("th", createElement(TabBar, props));
    expect(th).toContain("ปิดทั้งหมด");
    expect(th).toContain("หน้าหลัก");
    expect(th).toContain(">ปรับปรุงสต๊อก</button>");
    expect(th).toContain('aria-label="ปิด ขาย · SO-7"');
    expect(th).toContain('aria-label="มีการแก้ไขที่ยังไม่บันทึก"');
    expect(th).toContain('aria-label="เปิดอยู่ 2 แท็บ"');
    expect(th).not.toContain("Close all");
  });

  it("sidebar rows, stage notes and the sidebar toggle per language", () => {
    expect(inLocale("en", createElement(NavLabel, { label: "Dashboard", stage: "building" }))).toContain("Dashboard");
    const th = inLocale("th", createElement(NavLabel, { label: "Dashboard", stage: "building" }));
    expect(th).toContain("แดชบอร์ด");
    expect(th).toContain("(กำลังพัฒนา)");
    expect(inLocale("th", createElement(NavLabel, { label: "Sale Report", stage: "upcoming" }))).toContain("รายงานการขาย<span class=\"sr-only\"> (เร็ว ๆ นี้)</span>");
    expect(inLocale("en", createElement(SidebarToggleButton, { expanded: true, controlsId: "x", onToggle: noop }))).toContain('aria-label="Collapse sidebar"');
    expect(inLocale("th", createElement(SidebarToggleButton, { expanded: false, controlsId: "x", onToggle: noop }))).toContain('aria-label="ขยายแถบเมนู"');
  });

  it("Home cards show the menu names in Thai", () => {
    const card = homeCards.find((entry) => entry.id === "inventory");
    if (!card) throw new Error("inventory card");
    const th = inLocale("th", createElement(HomeCardView, { card }));
    expect(th).toContain(">คลังสินค้า</h2>");
    expect(th).toContain("โหลดของเข้าสต๊อก");
    expect(th).toContain("พิมพ์บาร์โค้ด");
  });
});

/** i18n FE-I18N-003: shared components (src/components/ui) in English and Thai. */
describe("shared component text (FE-I18N-003)", () => {
  const panel = (locale: Locale) =>
    inLocale(
      locale,
      createElement(CustomizeViewPanelShell<"a">, {
        open: true,
        onClose: noop,
        returnFocus: { current: null },
        locked: ["Stock ID"],
        shown: [],
        hidden: [{ key: "a", label: "Lot" }],
        onToggle: noop,
        onHideAll: noop,
        onShowAll: noop,
      }),
    );

  it("Customize view", () => {
    const en = panel("en");
    for (const text of ["Customize view", "Shown in table", "Hidden in table", "Hide all", "Show all", 'aria-label="Close"', 'title="Always shown"']) expect(en).toContain(text);
    const th = panel("th");
    for (const text of ["ปรับมุมมอง", "แสดงในตาราง", "ซ่อนจากตาราง", "ซ่อนทั้งหมด", "แสดงทั้งหมด", 'aria-label="ปิด"', 'title="แสดงเสมอ"', "Stock ID", "Lot"]) expect(th).toContain(text);
  });

  it("calendar: labels translate, month names and the year stay as they are (FE-I18N-005)", () => {
    const en = inLocale("en", createElement(MonthCalendar, { from: "2026-12-11", onPick: noop }));
    expect(en).toContain('aria-label="Choose a date"');
    expect(en).toContain("To day");
    const th = inLocale("th", createElement(MonthCalendar, { from: "2026-12-11", onPick: noop }));
    expect(th).toContain('aria-label="เลือกวันที่"');
    expect(th).toContain('aria-label="เดือน"');
    expect(th).toContain("วันนี้");
    expect(th).toContain("December");
    expect(th).toContain(">2026</option>");
  });

  it("combobox, skeleton, column resizer and the phone notice", () => {
    const combobox = (locale: Locale) =>
      inLocale(locale, createElement(ComboboxField, { id: "c", label: "Vendor", placeholder: "", options: [], value: "", onChange: noop, status: "error", onRetry: noop }));
    expect(combobox("en")).toContain("Couldn&#x27;t load the list.");
    expect(combobox("en")).toContain(">Retry</button>");
    expect(combobox("th")).toContain("โหลดรายการไม่สำเร็จ");
    expect(combobox("th")).toContain(">ลองอีกครั้ง</button>");
    expect(inLocale("en", createElement(DocumentFormSkeleton))).toContain("Loading…");
    expect(inLocale("th", createElement(DocumentFormSkeleton))).toContain("กำลังโหลด…");
    expect(inLocale("th", createElement(DocumentFormSkeleton, { label: "Opening MO-1" }))).toContain("Opening MO-1");
    expect(inLocale("en", createElement(ColumnResizer, { label: "Lot" }))).toContain('aria-label="Resize Lot column"');
    expect(inLocale("th", createElement(ColumnResizer, { label: "Lot" }))).toContain('aria-label="ปรับความกว้างคอลัมน์ Lot"');
    expect(inLocale("en", createElement(ScreenSizeGuard))).toContain(MOBILE_TITLE);
    expect(inLocale("th", createElement(ScreenSizeGuard))).toContain("ใช้งานบนมือถือไม่ได้");
  });

  it("without a provider (unit tests only) components fall back to English", () => {
    expect(renderToStaticMarkup(createElement(ScreenSizeGuard))).toContain(MOBILE_TITLE);
  });
});
