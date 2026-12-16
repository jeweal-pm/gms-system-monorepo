import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { ADD_BANK_ACCOUNT_ID, BANK_ACCOUNTS_DESCRIPTION, BankAccountsSection } from "@/features/company-profile/components/bank-accounts-section";
import { bankAccountDomId } from "@/features/company-profile/components/bank-account-card";
import { emptyCompanyProfileForm, type BankAccountFormValue, type CompanyProfileFormValues } from "@/features/company-profile/schema";

/** UT-CBA-05 (company-bank-accounts FE-CBA-002, UI revision 2): the Select Bank section in an RHF form, rendered to static markup. */

const DETAILS = "Silom Gems International Co., Ltd.\nAcc. no. 141-3-08765-4 · Silom Branch\nSWIFT: BKKBTHBK";
const accounts: BankAccountFormValue[] = [
  { id: "a", bankName: "Bangkok Bank", accountDetails: DETAILS, showOnInvoice: true },
  { id: "b", bankName: "Kasikornbank", accountDetails: "", showOnInvoice: false },
];

type SectionProps = Omit<ComponentProps<typeof BankAccountsSection>, "control">;
function Harness({ list, ...props }: SectionProps & { list: BankAccountFormValue[] }) {
  const form = useForm<CompanyProfileFormValues>({ defaultValues: { ...emptyCompanyProfileForm, bankAccounts: list } });
  return createElement(BankAccountsSection, { control: form.control, ...props });
}
const render = (list: BankAccountFormValue[], patch: Partial<SectionProps> = {}) =>
  renderToStaticMarkup(createElement(Harness, { list, errors: undefined, readOnly: false, ...patch }))
    .replaceAll("&#x27;", "'")
    .replaceAll("&amp;", "&");

const bodyOf = (html: string, index: number) => new RegExp(`<div id="${bankAccountDomId(index, "body")}"([^>]*)>`).exec(html)?.[1] ?? "";
const bankInput = (index: number) => new RegExp(`<input id="${bankAccountDomId(index, "bank")}"[^>]*>`);

describe("UT-CBA-05 BankAccountsSection", () => {
  it("header: title, count badge with its name, Show all | Hide all, description", () => {
    const html = render(accounts);
    expect(html).toContain(">Select Bank</h2>");
    expect(html).toContain('aria-label="2 bank accounts"');
    expect(html).toContain(">Show all</button>");
    expect(html).toContain(">Hide all</button>");
    expect(html).toContain(BANK_ACCOUNTS_DESCRIPTION);
  });
  it("cards: numbered, collapsed on load (aria-expanded false, body hidden), bank name, summary, Show", () => {
    const html = render(accounts);
    expect(html).toContain(">#1<");
    expect(html).toContain(">#2<");
    expect(html).toContain('aria-label="Bank account #1"');
    expect(html).toMatch(new RegExp(`id="${bankAccountDomId(0, "toggle")}" aria-expanded="false" aria-controls="${bankAccountDomId(0, "body")}"`));
    expect(bodyOf(html, 0)).toContain('hidden=""');
    expect(html).toContain(">Bangkok Bank</span>");
    expect(html).toContain("Acc. no. 141-3-08765-4 · Silom Branch · SWIFT: BKKBTHBK");
    expect(html).toContain("No account details yet");
    expect(html).toContain(">Show</span>");
  });
  it("'On invoice' pill only for flagged accounts; no Default control or pill anywhere (D-02)", () => {
    const html = render(accounts);
    expect(html.match(/>On invoice</g)?.length).toBe(1);
    expect(html).toContain(">Show on invoice<");
    expect(html).not.toMatch(/default/i);
  });
  it("Edit/Setup: trash per card, dashed Add; Bank is a required text box (label above, no list); Account details with counter", () => {
    const html = render(accounts);
    expect(html).toContain('aria-label="Remove bank account #1"');
    expect(html).toContain('aria-label="Remove bank account #2"');
    expect(html).toContain(`id="${ADD_BANK_ACCOUNT_ID}"`);
    expect(html).toContain("Add another bank account");
    const input = bankInput(0).exec(html)?.[0] ?? "";
    expect(input).toContain('aria-required="true"');
    expect(input).toContain('placeholder="e.g. Kasikornbank"');
    expect(input).toContain('maxLength="100"');
    expect(input).toContain('value="Bangkok Bank"');
    expect(html).toMatch(new RegExp(`<label id="${bankAccountDomId(0, "bank")}-label" for="${bankAccountDomId(0, "bank")}" class="[^"]*top-0 left-1`));
    expect(html).toContain("pt-[22px] w-full max-w-[445px]");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Select bank");
    expect(html).toContain(`id="${bankAccountDomId(0, "details")}"`);
    expect(html).toContain('placeholder="Account name, account no., branch, SWIFT code..."');
    expect(html).toContain(`>${DETAILS.length} / 1,000<`);
  });
  it("revision 2 body: 24 px between Show on invoice, Bank and Account details; design-system label colours", () => {
    const html = render(accounts);
    const body = html.slice(html.indexOf(`<div id="${bankAccountDomId(0, "body")}"`));
    expect(body).toMatch(/^<div[^>]*><div class="flex flex-col gap-6">/);
    const order = [bankAccountDomId(0, "showOnInvoice"), bankAccountDomId(0, "bank"), bankAccountDomId(0, "details")].map((id) => body.indexOf(`id="${id}"`));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toMatch(new RegExp(`<label id="${bankAccountDomId(0, "details")}-label"[^>]*class="[^"]*text-gms-text"`));
    expect(html).not.toMatch(/text-\[#1C252E\]">Account details/);
  });
  it("the header shows the typed bank name, trimmed", () => {
    const html = render([{ id: null, bankName: "  HSBC Hong Kong ", accountDetails: "Name\nAcc 9", showOnInvoice: false }]);
    expect(html).toMatch(/>HSBC Hong Kong<\/span>/);
    expect(html).toContain(">Acc 9</span>");
  });
  it("empty state: 'No bank accounts yet.', badge 0, tools hidden, 'Add bank account'", () => {
    const html = render([]);
    expect(html).toContain("No bank accounts yet.");
    expect(html).toContain('aria-label="0 bank accounts"');
    expect(html).toMatch(/class="flex items-center invisible" aria-hidden="true"/);
    expect(html).toContain("Add bank account<");
    expect(html).not.toContain("Add another bank account");
  });
  it("at 20 accounts the Add button is hidden", () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ id: `id-${index}`, bankName: "Bangkok Bank", accountDetails: `Acc ${index}`, showOnInvoice: false }));
    const html = render(many);
    expect(html).toContain('aria-label="20 bank accounts"');
    expect(html).not.toContain(ADD_BANK_ACCOUNT_ID);
  });
  it("View mode: toggles and Show all / Hide all stay; no trash, no Add; controls disabled", () => {
    const html = render(accounts, { readOnly: true });
    expect(html).toContain(bankAccountDomId(0, "toggle"));
    expect(html).toContain(">Show all</button>");
    expect(html).not.toContain("Remove bank account");
    expect(html).not.toContain(ADD_BANK_ACCOUNT_ID);
    const input = bankInput(0).exec(html)?.[0] ?? "";
    expect(input).toContain('readOnly=""');
    expect(input).toContain('disabled=""');
    expect(html).toMatch(new RegExp(`<textarea id="${bankAccountDomId(0, "details")}"[^>]*readOnly=""`));
  });
  it("a card with an error opens and shows the message; others stay closed", () => {
    const errors = [undefined, { bankName: { type: "too_small", message: "Enter the bank name" } }] as never;
    const html = render([accounts[0]!, { id: null, bankName: "", accountDetails: "", showOnInvoice: false }], { errors });
    expect(bodyOf(html, 0)).toContain('hidden=""');
    expect(bodyOf(html, 1)).not.toContain("hidden");
    expect(html).toMatch(new RegExp(`id="${bankAccountDomId(1, "toggle")}" aria-expanded="true"`));
    expect(html).toContain("Enter the bank name");
    expect(bankInput(1).exec(html)?.[0]).toContain('aria-invalid="true"');
    expect(html).toContain("New bank account");
  });
  it("a list error (too many) shows under the cards", () => {
    const html = render(accounts, { errors: { type: "too_big", message: "Keep to 20 bank accounts or fewer" } as never });
    expect(html).toContain("Keep to 20 bank accounts or fewer");
  });

  it("the #n number matches the Invoice Address number size (14 px semibold, owner 2026-12-15)", () => {
    const html = render(accounts);
    expect(html).toMatch(/<div class="pt-5 text-gms-body font-semibold text-gms-text">#(<!-- -->)?1<\/div>/);
    expect(html).not.toContain("text-base leading-6 font-semibold text-gms-text md:text-xl");
  });
});
