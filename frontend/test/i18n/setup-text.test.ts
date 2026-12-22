/* eslint-disable react/no-children-prop -- createElement with typed children props in a .ts test */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useForm } from "react-hook-form";
import { describe, expect, it, vi } from "vitest";
import { ComboboxField } from "@/components/ui/combobox-field";
import { LabeledCheckbox } from "@/components/ui/checkbox";
import { MultiSelect } from "@/components/ui/multi-select";
import { SaveFlowInfo, SettingRow } from "@/features/approval-setup/components/ApprovalSetupPage";
import { blockedText, SETUP_ROWS, switchedToast, turnOffText, turnOnText, updateFailure } from "@/features/approval-setup/model";
import { logoErrorMessage } from "@/features/company-profile/api";
import { BankAccountsSection } from "@/features/company-profile/components/bank-accounts-section";
import { LogoUploadTile } from "@/features/company-profile/components/logo-upload-tile";
import { PlainTextField } from "@/features/company-profile/components/plain-text-field";
import { ProfileSection } from "@/features/company-profile/components/profile-section";
import { companyProfileSchema, emptyCompanyProfileForm, logoFileError, type CompanyProfileFormValues } from "@/features/company-profile/schema";
import { PlacesField } from "@/features/decimal-setup/decimal-setup-page";
import { lastUpdatedText, mapSaveError as mapDecimalSaveError } from "@/features/decimal-setup/api";
import type { NavTextKey } from "@/features/home/nav-text";
import { invoiceAddressType, shippingAddressType } from "@/features/partner/address-types";
import { AddressListCard } from "@/features/partner/components/address-list-card";
import { DeletePartnerDialog } from "@/features/partner/components/delete-partner-dialog";
import { DiscardChangesDialog } from "@/features/partner/components/discard-changes-dialog";
import { PartnerInformationCard } from "@/features/partner/components/partner-information-card";
import { localizedCurrencyChoices, type OptionsState } from "@/features/partner/options";
import { mapSaveError as mapCustomerSaveError } from "@/features/customer/api";
import { emptyCustomerForm, type CustomerFormValues } from "@/features/customer/schema";
import { ALL_LOCATIONS, localizedLocationLabel, loadErrorMessage, mapDeleteError, mapSaveError as mapUserSaveError, type CatalogNode, type PermissionCatalog } from "@/features/user-permission/api";
import { PageHeader } from "@/features/user-permission/components/page-header";
import { PermissionsCard } from "@/features/user-permission/components/permissions-card";
import { PhotoTile } from "@/features/user-permission/components/photo-tile";
import { SectionFilter } from "@/features/user-permission/components/section-filter";
import { SubtaskViewMenu } from "@/features/user-permission/components/subtask-view-menu";
import { UsersDrawer } from "@/features/user-permission/components/users-drawer";
import { sectionOptions } from "@/features/user-permission/permission-utils";
import { userFormSchema } from "@/features/user-permission/schema";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { gatewayError } from "../partner/helpers";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const inLocale = (locale: Locale, element: ReactElement) =>
  renderToStaticMarkup(
    createElement(QueryClientProvider, { client: new QueryClient(), children: createElement(NextIntlClientProvider, { locale, messages: MESSAGES[locale], children: element }) }),
  );

const noop = () => undefined;
const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);
const issues = (schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { message: string }[] } } }, value: unknown) =>
  schema.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];

/** i18n FE-I18N-004 (owner 2026-12-21): Company Profile, User and Permission, Decimal / Approval Setup and the Customer / Vendor forms. */
describe("setup pages and partner forms text (FE-I18N-004)", () => {
  it("validation messages from the schemas translate; numbers and typed data stay", () => {
    const company = issues(companyProfileSchema, { ...emptyCompanyProfileForm, website: "ftp://x", address2: "x".repeat(60) });
    expect(company.map(th)).toEqual(
      expect.arrayContaining(["กรอกชื่อบริษัท", "กรอกชื่อผู้ติดต่อ", "กรอกเบอร์โทรศัพท์", "กรอกอีเมล", "กรอกที่อยู่เว็บที่ขึ้นต้นด้วย http:// หรือ https://", "ที่อยู่ บรรทัดที่ 2ต้องไม่เกิน 50 ตัวอักษร", "เลือกประเทศ", "กรอกรัฐหรือจังหวัด", "กรอกรหัสไปรษณีย์", "เลือกสกุลเงิน"]),
    );
    for (const message of company) expect(th(message)).not.toBe(message);
    expect(th("The company name must be 200 characters or fewer")).toBe("ชื่อบริษัทต้องไม่เกิน 200 ตัวอักษร");
    expect(th("Account details must be 1,000 characters or fewer")).toBe("รายละเอียดบัญชีต้องไม่เกิน 1,000 ตัวอักษร");
    expect(th(logoFileError(new File(["x"], "a.gif", { type: "image/gif" }))!)).toBe("เลือกรูปภาพ JPEG หรือ PNG");
    expect(th(`Details saved, but the logo couldn't be updated: ${logoErrorMessage("PAYLOAD_TOO_LARGE")}.`)).toBe("บันทึกรายละเอียดแล้ว แต่อัปเดตโลโก้ไม่สำเร็จ: รูปภาพต้องมีขนาดไม่เกิน 10 MB");

    const user = issues(userFormSchema("create"), { active: true, username: "", password: "abc", name: "", phone: { country: "TH", number: "" }, locationIds: [], permissions: {} });
    expect(user.map(th)).toEqual(["กรุณากรอกอีเมล", "รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร", "กรุณากรอกชื่อ", "กรุณากรอกที่เก็บสินค้า"]);
    expect(th("Phone No. must be at most 15 digits")).toBe("เบอร์โทรศัพท์ต้องไม่เกิน 15 หลัก");
    expect(th("Select at most 20 locations")).toBe("เลือกที่เก็บสินค้าได้ไม่เกิน 20 แห่ง");
    expect(th("First name is required")).toBe("กรุณากรอกชื่อจริง");
    expect(th("State/Province must be at most 100 characters")).toBe("รัฐ/จังหวัดต้องไม่เกิน 100 ตัวอักษร");
    expect(th("Up to 10 shipping addresses")).toBe("เพิ่มที่อยู่จัดส่งได้ไม่เกิน 10 รายการ");
    expect(th("Add at least one invoice address")).toBe("เพิ่มที่อยู่ใบแจ้งหนี้อย่างน้อย 1 รายการ");
  });

  it("server errors and toasts of the setup pages translate", () => {
    const userErrors = [
      mapUserSaveError(gatewayError({ domainCode: "USER_LIMIT_REACHED" }), "create", { used: 3, limit: 3 }).formError!,
      mapUserSaveError(gatewayError({ domainCode: "USER_CHANGED" }), "update", undefined).formError!,
      mapUserSaveError(gatewayError({ domainCode: "SOMETHING" }), "create", undefined).formError!,
      mapDeleteError(gatewayError({ domainCode: "USER_NOT_FOUND" })).message,
      loadErrorMessage(gatewayError({ domainCode: "PERMISSION_DENIED" }), "users"),
      loadErrorMessage(gatewayError({ domainCode: "SOMETHING" }), "this user"),
      loadErrorMessage(gatewayError({ domainCode: "SOMETHING" }), "the permission list"),
    ];
    expect(userErrors.map(th)).toEqual([
      "จำนวนผู้ใช้ครบแล้ว (3 จาก 3) ลบผู้ใช้ก่อนเพิ่มคนใหม่",
      "ผู้ใช้นี้ถูกผู้อื่นแก้ไขแล้ว กดยกเลิกเพื่อโหลดข้อมูลล่าสุด แล้วแก้ไขอีกครั้ง",
      "บันทึกผู้ใช้ไม่สำเร็จ ลองอีกครั้ง",
      "ผู้ใช้นี้ถูกลบไปแล้ว",
      "คุณไม่มีสิทธิ์ดูผู้ใช้",
      "โหลดผู้ใช้นี้ไม่สำเร็จ",
      "โหลดรายการสิทธิ์ไม่สำเร็จ",
    ]);
    expect(th(mapDecimalSaveError(gatewayError({ domainCode: "DECIMAL_SETUP_CHANGED" })).message)).toBe("มีผู้อื่นแก้ไขการตั้งค่าทศนิยมแล้ว โหลดใหม่เพื่อดูค่าล่าสุด");
    expect(th(lastUpdatedText({ version: 2, updatedAt: "2026-12-21T03:04:00.000Z", updatedBy: "u1" })!)).toBe("แก้ไขล่าสุด 21/12/2026 10:04");
    const stale = mapCustomerSaveError(gatewayError({ domainCode: "CUSTOMER_STALE" }), "edit").formError!;
    expect(th(stale)).toBe("มีผู้อื่นแก้ไขลูกค้านี้หลังจากคุณเปิด โหลดใหม่เพื่อดูฉบับล่าสุด การแก้ไขของคุณที่นี่จะหายไป");
    expect(th(mapCustomerSaveError(gatewayError({ domainCode: "PERMISSION_DENIED" }), "edit").formError!)).toBe("คุณไม่มีสิทธิ์แก้ไขลูกค้า");
    for (const text of ["Customer created", "Vendor saved", "User deleted", "Company profile saved", "Decimal setup saved", "Copied from ACME. Check the code name, then save the new vendor."]) {
      expect(th(text)).not.toBe(text);
    }
    expect(th("Copied from ACME. Check the code name, then save the new vendor.")).toBe("คัดลอกจาก ACME แล้ว ตรวจสอบรหัส แล้วบันทึกผู้ขายใหม่");
  });

  it("Approval Setup: menus, dialogs, toasts and errors in Thai", () => {
    const sale = SETUP_ROWS.find((menu) => menu.slug === "sale")!;
    const quotation = SETUP_ROWS.find((menu) => menu.slug === "quotation")!;
    expect(th(turnOnText(sale).title)).toBe("เปิดการอนุมัติขายหรือไม่?".replace("ขาย", MESSAGES.th.nav.sale));
    expect(th(turnOnText(sale).body)).toContain("รออยู่ในเมนูอนุมัติ");
    expect(th(turnOffText(quotation).body)).toBe("ตั้งแต่นี้ไป การบันทึกใบเสนอราคาจะอนุมัติทันที เอกสารที่บันทึกไว้แล้วไม่เปลี่ยนแปลง");
    expect(th(turnOffText(sale).body)).toContain("จะอนุมัติทันที และสต๊อกจะเปลี่ยนเมื่อบันทึก");
    const blocked = blockedText(sale, 120);
    expect([blocked.title, blocked.lead!, blocked.body, blocked.confirmLabel].map(th)).toEqual([
      "ยังปิดการอนุมัติไม่ได้",
      `${MESSAGES.th.nav.sale} 100+ ฉบับยังรออนุมัติหรือถูกส่งกลับแก้ไข`,
      "จัดการเอกสารเหล่านี้ในเมนูอนุมัติก่อน (หรือให้ส่งใหม่หรือลบ) แล้วจึงปิดการอนุมัติ",
      "ไปที่เมนูอนุมัติ",
    ]);
    expect(th(blockedText(sale, 1).lead!)).toBe(`${MESSAGES.th.nav.sale} 1 ฉบับยังรออนุมัติหรือถูกส่งกลับแก้ไข`);
    expect(th(switchedToast(sale, false))).toBe(`ปิดการอนุมัติ${MESSAGES.th.nav.sale}แล้ว`);
    const failure = updateFailure(gatewayError({ domainCode: "X" }), sale, true);
    expect(failure.kind === "toast" && th(failure.message)).toBe(`บันทึกไม่สำเร็จ การอนุมัติ${MESSAGES.th.nav.sale}ยังเปิดอยู่`);
    for (const menu of SETUP_ROWS) expect(th(menu.label)).not.toBe(menu.label);

    const row = { menu: sale, setting: { type: sale.type, requireApproval: true, waiting: 3, version: 1, available: true }, canEdit: true, canOpenApprove: true, saving: false, onToggle: noop } as unknown as Parameters<typeof SettingRow>[0];
    const thai = inLocale("th", createElement("table", null, createElement("tbody", null, createElement(SettingRow, row))));
    for (const text of [MESSAGES.th.nav.sale, "3 ฉบับ", `${MESSAGES.th.nav.sale} 3 ฉบับรออนุมัติหรือถูกส่งกลับแก้ไข`, "เปิด"]) expect(thai).toContain(text);
    const english = inLocale("en", createElement("table", null, createElement("tbody", null, createElement(SettingRow, row))));
    for (const text of ["Sale", "3 documents", "3 Sale documents waiting for approval or sent back", ">On<"]) expect(english).toContain(text);
    const info = inLocale("th", createElement(SaveFlowInfo));
    for (const text of ["เมื่อบันทึกเอกสาร", "บันทึก", "รออนุมัติ", "อนุมัติแล้ว", "ส่งกลับแก้ไข", "ไม่อนุมัติ", "ปิด", "สถานะหลังบันทึก"]) expect(info).toContain(text);
    expect(inLocale("en", createElement(SaveFlowInfo))).toContain("When a document is saved");
  });

  it("Company Profile: sections, logo tile, bank accounts and terms box", () => {
    const section = createElement(ProfileSection, { id: "s", title: "Terms and Conditions", description: "Printed at the bottom of your documents.", children: createElement(PlainTextField, { id: "p", labelledBy: "s-title", placeholder: "Enter the terms and conditions for your documents..." }) });
    const thai = inLocale("th", section);
    for (const text of ["ข้อกำหนดและเงื่อนไข", "พิมพ์ที่ท้ายเอกสารของคุณ", 'placeholder="กรอกข้อกำหนดและเงื่อนไขสำหรับเอกสารของคุณ..."']) expect(thai).toContain(text);
    expect(inLocale("en", section)).toContain("Terms and Conditions");

    const tile = { id: "logo", value: { kind: "unchanged" as const }, savedUrl: null, onChange: noop, readOnly: false };
    const logo = inLocale("th", createElement(LogoUploadTile, tile));
    for (const text of ["อัปโหลดรูป", "JPEG หรือ PNG เท่านั้น", 'aria-label="อัปโหลดโลโก้บริษัท JPEG หรือ PNG ไม่เกิน 10 MB"']) expect(logo).toContain(text);
    expect(inLocale("th", createElement(LogoUploadTile, { ...tile, readOnly: true }))).toContain("ไม่มีโลโก้");
    expect(inLocale("en", createElement(LogoUploadTile, tile))).toContain("Upload photo");

    function Bank({ readOnly }: { readOnly: boolean }) {
      const form = useForm<CompanyProfileFormValues>({ defaultValues: { ...emptyCompanyProfileForm, bankAccounts: [{ id: "b1", bankName: "", accountDetails: "", showOnInvoice: true }] } });
      return createElement(BankAccountsSection, { control: form.control, errors: undefined, readOnly });
    }
    const bank = inLocale("th", createElement(Bank, { readOnly: false }));
    for (const text of ["เลือกธนาคาร", 'aria-label="1 บัญชีธนาคาร"', "แสดงทั้งหมด", "ซ่อนทั้งหมด", "บัญชีธนาคารใหม่", "ยังไม่มีรายละเอียดบัญชี", "แสดงในใบแจ้งหนี้", "รายละเอียดบัญชี", "ธนาคาร", 'placeholder="เช่น Kasikornbank"', 'placeholder="ชื่อบัญชี เลขที่บัญชี สาขา รหัส SWIFT..."', "เพิ่มบัญชีธนาคารอีก", 'aria-label="ลบบัญชีธนาคาร #1"']) {
      expect(bank).toContain(text);
    }
    const bankEnglish = inLocale("en", createElement(Bank, { readOnly: false }));
    for (const text of ["Select Bank", "New bank account", "No account details yet", "On invoice", "Add another bank account"]) expect(bankEnglish).toContain(text);
  });

  it("shared controls translate their own placeholders, labels, hints and list texts", () => {
    const combo = inLocale("th", createElement(ComboboxField, { id: "c", label: "Country", placeholder: "Search country", options: [], value: "", onChange: noop }));
    expect(combo).toContain('placeholder="ค้นหาประเทศ"');
    expect(combo).toContain("ประเทศ");
    const box = inLocale("th", createElement(LabeledCheckbox, { id: "d", label: "Set as default address", checked: true, onChange: noop, locked: true, hint: "One address must be the default" }));
    expect(box).toContain("ตั้งเป็นที่อยู่หลัก");
    expect(box).toContain("ต้องมีที่อยู่หลัก 1 รายการ");
    const multi = { id: "m", label: "Approve", options: [], value: [], onChange: noop, onBlur: noop, placeholder: "Select documents", loadErrorText: "Couldn't load the documents.", emptyText: "No documents to approve" };
    expect(inLocale("th", createElement(MultiSelect, multi))).toContain("เลือกเอกสาร");
    expect(inLocale("en", createElement(MultiSelect, multi))).toContain("Select documents");
  });

  it("User and Permission: header, drawer, permissions card, matrix, filters and photo tile", () => {
    const header = { formId: "f", mode: "view" as const, total: 4, saving: false, deleting: false, savedLoaded: true, deleteBlockedReason: "You can't delete your own account", refreshing: false, onPrint: noop, onDuplicate: noop, onRefresh: noop, onCreateUser: noop, onCancel: noop, onEdit: noop, onDelete: noop, canAdd: true, canEdit: true, canDelete: true, canPrint: true };
    const head = inLocale("th", createElement(PageHeader, header));
    for (const text of ["เพิ่มผู้ใช้และสิทธิ์", "รายการผู้ใช้ 4", "สร้างผู้ใช้", "คุณลบบัญชีของตัวเองไม่ได้", 'title="พิมพ์ผู้ใช้ที่บันทึกแล้ว"', 'title="คัดลอกผู้ใช้"']) expect(head).toContain(text);
    expect(inLocale("en", createElement(PageHeader, header))).toContain("Add User and Permission");

    const drawer = { open: true, list: { items: [{ id: "u1", name: "Somchai", username: "somchai@x.co", isSuperAdmin: true, active: false }], usage: { used: 1, limit: 3 } }, listStatus: "success" as const, onRetry: noop, selectedUserId: null, draft: { username: "" }, onSelectDraft: noop, onSelectUser: noop, onClose: noop };
    const users = inLocale("th", createElement(UsersDrawer, drawer as unknown as Parameters<typeof UsersDrawer>[0]));
    for (const text of ["ผู้ใช้", 'placeholder="ค้นหาชื่อหรือชื่อผู้ใช้..."', "เพิ่มผู้ใช้แล้ว 1 จาก 3 คน ไม่นับ Super Admin", "ผู้ใช้ใหม่", "ยังไม่ได้บันทึก", "ฉบับร่าง", ", ไม่ใช้งาน", "Somchai", "somchai@x.co", 'aria-label="ปิดแผงผู้ใช้"']) expect(users).toContain(text);
    expect(inLocale("en", createElement(UsersDrawer, drawer as unknown as Parameters<typeof UsersDrawer>[0]))).toContain("1 of 3 users added. Super Admin is not counted.");

    const leaf = (id: string, label: string, actions: CatalogNode["actions"] = ["VIEW", "EDIT"]): CatalogNode => ({ id, label, kind: "leaf", actions, children: [] });
    const catalog: PermissionCatalog = {
      applicableCount: 6,
      nodes: [{ id: "setup", label: "Setup", kind: "section", actions: [], children: [leaf("company-profile", "Company Profile"), leaf("approval-setup", "Approval"), { id: "master-code", label: "Master Code", kind: "group", actions: [], children: [leaf("vendor", "Vendor")] }] }],
    };
    const card = { catalog, catalogStatus: "success" as const, onRetry: noop, values: { "company-profile:VIEW": true }, onChange: noop };
    const permissions = inLocale("th", createElement(PermissionsCard, card));
    for (const text of ["สิทธิ์", 'placeholder="ค้นหาเมนู..."', "จาก 6 สิทธิ์ที่เปิดอยู่", "เปิดสิทธิ์ใดก็ตามจะเปิดสิทธิ์ ดู ด้วย", "เมนู", ">ดู<", ">แก้ไข<", ">ลบ<", ">พิมพ์<", "เลือกทั้งหมด", "ตั้งค่า", "ข้อมูลบริษัท", "ตั้งค่าการอนุมัติ", "ข้อมูลหลัก", "1 เมนูย่อย", "สิทธิ์ทั้งหมด"]) {
      expect(permissions).toContain(text);
    }
    expect(permissions).toContain("ข้อมูลบริษัท ดู");
    expect(permissions).toContain("ข้อมูลบริษัท เพิ่ม: ไม่เกี่ยวข้อง");
    const english = inLocale("en", createElement(PermissionsCard, card));
    for (const text of ["Permissions", "of 6 permissions on", ">VIEW<", "Select All", "Company Profile", "1 sub-menu", "All Permissions"]) expect(english).toContain(text);
    expect(inLocale("th", createElement(PermissionsCard, { ...card, superAdminLocked: true }))).toContain("Super Admin มีสิทธิ์ทุกอย่างเสมอและปิดไม่ได้");
    expect(inLocale("th", createElement(PermissionsCard, { ...card, catalogStatus: "error" as const, catalog: undefined }))).toContain("โหลดรายการสิทธิ์ไม่สำเร็จ");

    expect(inLocale("th", createElement(SectionFilter, { options: sectionOptions(catalog.nodes), value: "__all__", onChange: noop }))).toContain('aria-label="แสดงสิทธิ์: สิทธิ์ทั้งหมด"');
    expect(inLocale("th", createElement(SubtaskViewMenu, { value: "collapsed", onChange: noop }))).toContain('title="แสดงรายการย่อย"');

    const photo = inLocale("th", createElement(PhotoTile, { value: { kind: "unchanged" }, savedUrl: null, onChange: noop, readOnly: false }));
    expect(photo).toContain("อัปโหลดรูป");
    expect(photo).toContain("JPEG หรือ PNG เท่านั้น");
    expect(localizedLocationLabel({ id: ALL_LOCATIONS, label: "All locations" }, th)).toBe("ที่เก็บสินค้าทั้งหมด");
    expect(localizedLocationLabel({ id: "l1", label: "Return" }, th)).toBe("Return");
  });

  it("Decimal Setup field: label and example follow the language; the example number stays", () => {
    const field = { id: "w", label: "Weight (cts) decimals", kind: "weight" as const, value: 2, disabled: true, onChange: noop };
    const thai = inLocale("th", createElement(PlacesField, field));
    expect(thai).toContain("ทศนิยมน้ำหนัก (cts)");
    expect(thai).toMatch(/ตัวอย่าง 1,234\.56|ตัวอย่าง [\d,.]+/);
    expect(inLocale("en", createElement(PlacesField, field))).toMatch(/Example [\d,.]+/);
  });

  it("Customer / Vendor forms: information card, addresses and dialogs", () => {
    const options: OptionsState = { currencies: [{ value: "THB", label: "THB — Thai Baht", active: true }, { value: "LAK", label: "LAK — Kip (inactive)", active: false }], countries: [{ value: "TH", label: "Thailand" }], status: "ready", onRetry: noop };
    expect(localizedCurrencyChoices(options.currencies, "LAK", th).map((option) => option.label)).toEqual(["THB — Thai Baht", "LAK — Kip (ไม่ใช้งาน)"]);

    function Form({ withAddresses }: { withAddresses: boolean }) {
      const form = useForm<CustomerFormValues>({ defaultValues: emptyCustomerForm() });
      return withAddresses
        ? createElement(AddressListCard<CustomerFormValues>, { form, type: invoiceAddressType, idPrefix: "customer", layout: "split", defaultRule: "exactlyOne", readOnly: false, options })
        : createElement(PartnerInformationCard<CustomerFormValues>, { form, title: "Customer Information", idPrefix: "customer", readOnly: false, options });
    }
    const info = inLocale("th", createElement(Form, { withAddresses: false }));
    for (const text of ["ข้อมูลลูกค้า", "ใช้งาน", "รหัส", "ชื่อ", "สกุลเงิน", "ข้อมูลพื้นฐาน", "ชื่อจริง", "ชื่อกลาง", "นามสกุล", "เบอร์โทรศัพท์", "อีเมล", "THB — Thai Baht"]) expect(info).toContain(text);
    expect(inLocale("en", createElement(Form, { withAddresses: false }))).toContain("Basic Information");

    const address = inLocale("th", createElement(Form, { withAddresses: true }));
    for (const text of ["ที่อยู่ใบแจ้งหนี้", "ที่อยู่ใบแจ้งหนี้ #1", "ตั้งเป็นที่อยู่หลัก", "ชื่อ/ชื่อบริษัท", "เลขประจำตัวผู้เสียภาษี", "ที่อยู่", "ประเทศ", 'placeholder="ค้นหาประเทศ"', "รัฐ/จังหวัด", "เมือง/อำเภอ", 'placeholder="เลือกประเทศก่อน"', "รหัสไปรษณีย์", "เพิ่มที่อยู่ใบแจ้งหนี้", 'title="ลบที่อยู่ใบแจ้งหนี้หลักไม่ได้"']) {
      expect(address).toContain(text);
    }
    const addressEnglish = inLocale("en", createElement(Form, { withAddresses: true }));
    for (const text of ["Invoice Address", "Set as default address", "Add another invoice address", "The default invoice address cannot be removed"]) expect(addressEnglish).toContain(text);
    expect(th(shippingAddressType.title)).toBe("ที่อยู่จัดส่ง");
    expect(th("Remove shipping address #2?")).toBe("ลบที่อยู่จัดส่ง #2 หรือไม่?");

    const entity = { key: "vendor", singular: "Vendor", plural: "Vendors" };
    const remove = inLocale("th", createElement(DeletePartnerDialog, { entity, target: { id: "v", name: "ACME" }, pending: false, error: undefined, onCancel: noop, onConfirm: noop } as unknown as Parameters<typeof DeletePartnerDialog>[0]));
    for (const text of ["ลบ ACME หรือไม่?", "ผู้ขายและที่อยู่ทั้งหมดจะถูกลบถาวร", "เก็บผู้ขายไว้"]) expect(remove).toContain(text);
    const discard = inLocale("th", createElement(DiscardChangesDialog, { entity, open: true, name: "", onKeep: noop, onDiscard: noop }));
    for (const text of ["แก้ไขต่อ", "ผู้ขายนี้"]) expect(discard).toContain(text);
    expect(inLocale("en", createElement(DiscardChangesDialog, { entity, open: true, name: "", onKeep: noop, onDiscard: noop }))).toContain("Your changes to this vendor haven&#x27;t been saved.");
  });
});
