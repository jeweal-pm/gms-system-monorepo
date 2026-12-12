import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fieldDomId, fieldErrorMessage, formFieldFor, toFormValues, toSaveInput, type CompanyProfile } from "@/features/company-profile/api";
import { accountDetailLines, bankAccountLabel, bankAccountSummary, NO_ACCOUNT_DETAILS } from "@/features/company-profile/bank-accounts";
import { ProfileSection } from "@/features/company-profile/components/profile-section";
import { COMPANY_PROFILE_FIELD_ORDER, companyProfileSchema, emptyBankAccount, emptyCompanyProfileForm, type CompanyProfileFormValues } from "@/features/company-profile/schema";

/** UT-CBA-01…04 (company-bank-accounts FE-CBA-001/002/003): summary rule, schema, contract mapping, section slots. */

const DETAILS = "Silom Gems International Co., Ltd.\nAcc. no. 141-3-08765-4 · Silom Branch\nSWIFT: BKKBTHBK";

describe("UT-CBA-01 bankAccountSummary / bankAccountLabel (prototype summary rule)", () => {
  it("many lines: the first line (account name) is left out, the rest joined by ' · '", () => {
    expect(bankAccountSummary(DETAILS)).toBe("Acc. no. 141-3-08765-4 · Silom Branch · SWIFT: BKKBTHBK");
  });
  it("one line is the summary; blank lines, spaces and CRLF are ignored; nothing → null", () => {
    expect(bankAccountSummary("  Acc. no. 1  ")).toBe("Acc. no. 1");
    expect(bankAccountSummary("\r\n  Name \r\n\r\n Acc 2 \r\n")).toBe("Acc 2");
    expect(accountDetailLines("a\r\n\r\n b ")).toEqual(["a", "b"]);
    expect(bankAccountSummary("")).toBeNull();
    expect(bankAccountSummary(" \n \n")).toBeNull();
    expect(NO_ACCOUNT_DETAILS).toBe("No account details yet");
  });
  it("label: '{Bank} · {summary}', the bank alone without details, no repeat when the details only name the bank", () => {
    expect(bankAccountLabel({ bankName: "Bangkok Bank", accountDetails: DETAILS })).toBe("Bangkok Bank · Acc. no. 141-3-08765-4 · Silom Branch · SWIFT: BKKBTHBK");
    expect(bankAccountLabel({ bankName: "Kasikornbank", accountDetails: "" })).toBe("Kasikornbank");
    expect(bankAccountLabel({ bankName: "HSBC Hong Kong", accountDetails: "HSBC Hong Kong" })).toBe("HSBC Hong Kong");
    expect(bankAccountLabel({ bankName: "HSBC Hong Kong", accountDetails: "HSBC Hong Kong\nAcc 9" })).toBe("HSBC Hong Kong · Acc 9");
  });
});

const validForm = (patch: Partial<CompanyProfileFormValues> = {}): CompanyProfileFormValues => ({
  ...emptyCompanyProfileForm,
  name: "Test Co., Ltd.",
  contactName: "Contact",
  phone: { country: "TH", number: "081 234 5678" },
  email: "admin@example.com",
  address: "1 Road",
  countryCode: "TH",
  state: "Bangkok",
  postcode: "10110",
  currencyCode: "THB",
  ...patch,
});
const account = (patch: Partial<ReturnType<typeof emptyBankAccount>> = {}) => ({ ...emptyBankAccount(), bankName: "Bangkok Bank", accountDetails: "Acc 1", ...patch });
function errors(values: CompanyProfileFormValues): Record<string, string> {
  const result = companyProfileSchema.safeParse(values);
  if (result.success) return {};
  const byPath: Record<string, string> = {};
  for (const issue of result.error.issues) byPath[issue.path.join(".")] ??= issue.message;
  return byPath;
}

describe("UT-CBA-02 schema bankAccounts", () => {
  it("the list is optional; a new card starts empty", () => {
    expect(emptyCompanyProfileForm.bankAccounts).toEqual([]);
    expect(emptyBankAccount()).toEqual({ id: null, bankName: "", accountDetails: "", showOnInvoice: false });
    expect(errors(validForm())).toEqual({});
    expect(errors(validForm({ bankAccounts: [account(), account({ bankName: "Kasikornbank", accountDetails: "", showOnInvoice: true })] }))).toEqual({});
  });
  it("revision 2: the bank is typed text, required after trimming, at most 100 characters; details optional", () => {
    expect(errors(validForm({ bankAccounts: [account({ bankName: "" })] }))).toEqual({ "bankAccounts.0.bankName": "Enter the bank name" });
    expect(errors(validForm({ bankAccounts: [account({ bankName: "   " })] }))).toEqual({ "bankAccounts.0.bankName": "Enter the bank name" });
    expect(errors(validForm({ bankAccounts: [account({ bankName: "b".repeat(101) })] }))).toEqual({ "bankAccounts.0.bankName": "Bank must be 100 characters or fewer" });
    expect(errors(validForm({ bankAccounts: [account({ bankName: ` ${"b".repeat(100)} ` })] }))).toEqual({});
    expect(errors(validForm({ bankAccounts: [account({ bankName: "HSBC Hong Kong", accountDetails: "  \n" })] }))).toEqual({});
  });
  it("details ≤ 1,000 after normalization (CRLF, trailing spaces)", () => {
    expect(errors(validForm({ bankAccounts: [account({ accountDetails: `${"a".repeat(1_000)}  \r\n` })] }))).toEqual({});
    expect(errors(validForm({ bankAccounts: [account({ accountDetails: "a".repeat(1_001) })] }))).toEqual({ "bankAccounts.0.accountDetails": "Account details must be 1,000 characters or fewer" });
  });
  it("same bank + identical normalized details → error on the later card; same bank, other details is fine", () => {
    const result = errors(validForm({ bankAccounts: [account(), account({ bankName: "Kasikornbank" }), account({ bankName: " Bangkok Bank ", accountDetails: "Acc 1  " })] }));
    expect(result).toEqual({ "bankAccounts.2.accountDetails": "This bank account is already listed." });
    expect(errors(validForm({ bankAccounts: [account(), account({ accountDetails: "Acc 2" })] }))).toEqual({});
  });
  it("at most 20 accounts", () => {
    const many = Array.from({ length: 21 }, (_, index) => account({ accountDetails: `Acc ${index}` }));
    expect(errors(validForm({ bankAccounts: many }))).toEqual({ bankAccounts: "Keep to 20 bank accounts or fewer" });
    expect(errors(validForm({ bankAccounts: many.slice(0, 20) }))).toEqual({});
  });
  it("focus order: the cards come after Company Currency and before Terms and Conditions", () => {
    const order: readonly string[] = COMPANY_PROFILE_FIELD_ORDER;
    expect(order.indexOf("bankAccounts")).toBe(order.indexOf("currencyCode") + 1);
    expect(order.indexOf("bankDetails")).toBe(order.indexOf("bankAccounts") + 1);
  });
});

const profile = (bankAccounts: CompanyProfile["bankAccounts"]): CompanyProfile => ({
  name: "Test Co., Ltd.",
  taxId: "",
  contactName: "Contact",
  phone: { country: "TH", e164: "+66812345678" },
  email: "admin@example.com",
  website: "",
  address: "1 Road",
  address2: "",
  roadStreet: "",
  countryCode: "TH",
  state: "Bangkok",
  city: "",
  postcode: "10110",
  currencyCode: "THB",
  bankDetails: "Old text",
  showBankDetailsOnInvoice: true,
  bankAccounts,
  version: 2,
  logo: null,
  updatedAt: "2026-12-08T04:00:00.000Z",
  updatedBy: "user-1",
});
// Revision 2 shape (no bankCode); cast so the fixture also type-checks while api-master still declares the old field.
const saved = (id: string, position: number, bankName: string, accountDetails: string, showOnInvoice = false) =>
  ({ id, position, bankName, accountDetails, showOnInvoice }) as unknown as CompanyProfile["bankAccounts"][number];

describe("UT-CBA-03 contract mapping (api-contract §2)", () => {
  it("toFormValues orders by position and keeps only the editable fields; Terms and Conditions unchanged", () => {
    const values = toFormValues(profile([saved("b", 2, "Kasikornbank", "K"), saved("a", 1, "Bangkok Bank", DETAILS, true)]));
    expect(values.bankAccounts).toEqual([
      { id: "a", bankName: "Bangkok Bank", accountDetails: DETAILS, showOnInvoice: true },
      { id: "b", bankName: "Kasikornbank", accountDetails: "K", showOnInvoice: false },
    ]);
    expect(values.bankDetails).toBe("Old text");
    expect(values.showBankDetailsOnInvoice).toBe(true);
  });
  it("toSaveInput sends the list in order (replace-set), id null for new cards, bank trimmed, details normalized, no bankCode", () => {
    const values = { ...toFormValues(profile([saved("a", 1, "Bangkok Bank", "A")])), bankAccounts: [{ id: "a", bankName: "Bangkok Bank", accountDetails: "A  \r\nB  ", showOnInvoice: true }, { ...emptyBankAccount(), bankName: "  Siam Commercial Bank " }] };
    const input = toSaveInput(values, 2);
    expect(input.bankAccounts).toEqual([
      { id: "a", bankName: "Bangkok Bank", accountDetails: "A  \nB", showOnInvoice: true },
      { id: null, bankName: "Siam Commercial Bank", accountDetails: "", showOnInvoice: false },
    ]);
    expect(input).toMatchObject({ bankDetails: "Old text", showBankDetailsOnInvoice: true, expectedVersion: 2 });
    expect(toSaveInput({ ...values, bankAccounts: [] }, 2).bankAccounts).toEqual([]);
  });
  it("formFieldFor / fieldDomId map the server paths to the card fields", () => {
    expect(formFieldFor("bankAccounts.3.bankName")).toBe("bankAccounts.3.bankName");
    expect(formFieldFor("bankAccounts.3.accountDetails")).toBe("bankAccounts.3.accountDetails");
    expect(formFieldFor("bankAccounts.1.id")).toBe("bankAccounts.1.bankName");
    expect(formFieldFor("bankAccounts")).toBe("bankAccounts");
    expect(formFieldFor("bankDetails")).toBe("bankDetails");
    expect(formFieldFor("nope")).toBeNull();
    expect(fieldDomId("bankAccounts.3.bankName")).toBe("bankAccounts-3-bank");
    expect(fieldDomId("bankAccounts.0.accountDetails")).toBe("bankAccounts-0-details");
    expect(fieldDomId("email")).toBe("email");
  });
  it("server error codes → messages", () => {
    expect(fieldErrorMessage({ path: "bankAccounts.0.bankName", code: "required" })).toBe("Enter the bank name");
    expect(fieldErrorMessage({ path: "bankAccounts.0.bankName", code: "too_long" })).toBe("Bank must be 100 characters or fewer");
    expect(fieldErrorMessage({ path: "bankAccounts.1.accountDetails", code: "duplicate" })).toBe("This bank account is already listed.");
    expect(fieldErrorMessage({ path: "bankAccounts.1.accountDetails", code: "too_long" })).toBe("Account details must be 1,000 characters or fewer");
    expect(fieldErrorMessage({ path: "bankAccounts", code: "too_many" })).toBe("Keep to 20 bank accounts or fewer");
    expect(fieldErrorMessage({ path: "bankAccounts.2.id", code: "invalid_reference" })).toContain("removed");
    expect(fieldErrorMessage({ path: "email", code: "too_long" })).toBe("This text is too long");
  });
  it("an older server's bankCode on a saved account is ignored", () => {
    const old = { ...saved("a", 1, "Bangkok Bank", "A"), bankCode: "BBL" } as CompanyProfile["bankAccounts"][number];
    expect(toFormValues(profile([old])).bankAccounts).toEqual([{ id: "a", bankName: "Bangkok Bank", accountDetails: "A", showOnInvoice: false }]);
  });
});

describe("UT-CBA-04 ProfileSection title adornment and actions", () => {
  it("renders the badge next to the title and the actions on the right of the title row", () => {
    const html = renderToStaticMarkup(
      // eslint-disable-next-line react/no-children-prop -- .ts test without JSX
      createElement(ProfileSection, { id: "company-bank-accounts", title: "Select Bank", titleAdornment: createElement("span", { "data-badge": "" }, "2"), actions: createElement("button", null, "Show all"), children: createElement("p", null, "cards") }),
    );
    expect(html).toContain('<h2 id="company-bank-accounts-title"');
    expect(html.indexOf("Select Bank</h2>")).toBeLessThan(html.indexOf("data-badge"));
    expect(html.indexOf("data-badge")).toBeLessThan(html.indexOf("Show all"));
    expect(html.indexOf("Show all")).toBeLessThan(html.indexOf("cards"));
    expect(html).toContain("justify-between");
  });
  it("other sections render as before (title with its 30 px gap, no title row)", () => {
    // eslint-disable-next-line react/no-children-prop -- .ts test without JSX
    const html = renderToStaticMarkup(createElement(ProfileSection, { id: "company-address", title: "Address", children: createElement("p", null, "fields") }));
    expect(html).toContain('<h2 id="company-address-title" class="mb-[30px] text-sm leading-5 font-medium text-[#1C252E]">Address</h2>');
    expect(html).not.toContain("justify-between");
  });
  it("a description sits under the title (Terms and Conditions, revision 2)", () => {
    // eslint-disable-next-line react/no-children-prop -- .ts test without JSX
    const html = renderToStaticMarkup(createElement(ProfileSection, { id: "company-bank", title: "Terms and Conditions", description: "Printed at the bottom of your documents.", children: createElement("p", null, "fields") }));
    expect(html).toContain('<h2 id="company-bank-title" class="text-sm leading-5 font-medium text-[#1C252E]">Terms and Conditions</h2>');
    expect(html).toContain('<p id="company-bank-description" class="mt-1 mb-6 text-sm text-gms-text-secondary">Printed at the bottom of your documents.</p>');
    expect(html.indexOf("Printed at")).toBeLessThan(html.indexOf("fields"));
  });
});
