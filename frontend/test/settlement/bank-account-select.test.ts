import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { dec } from "@/features/quotation/lib/decimal";
import { bankAccountChoicesOf } from "@/features/settlement/bank-account-choices";
import { BankAccountSelect, COMPANY_PROFILE_HREF, type BankAccountChoices } from "@/features/settlement/components/bank-account-select";
import { PaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import {
  bankLine,
  emptyPayment,
  fromSavedPayments,
  PAYMENT_MESSAGES,
  preselectBankAccount,
  toPaymentInputs,
  validateSettlement,
} from "@/features/settlement/form";
import { RECEIVABLE_LABELS } from "@/features/receivable/form";
import { receivableOptionsSchema } from "@/features/receivable/types";
import { BANK_ACCOUNT_ID, BANK_ACCOUNTS, bank } from "../receivable/fixtures";

/** UT-CBA-06 / UT-CBA-07 (company-bank-accounts FE-CBA-004): the shared Bank select and the settlement form rules. */

const noop = () => undefined;
const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const ready = (patch: Partial<BankAccountChoices> = {}): BankAccountChoices => ({ accounts: BANK_ACCOUNTS, status: "ready", onRetry: noop, canOpenCompanyProfile: true, ...patch });
const select = (props: Partial<ComponentProps<typeof BankAccountSelect>> = {}) =>
  decoded(
    renderToStaticMarkup(
      createElement(BankAccountSelect, { id: "payable-BANK_TRANSFER-bankAccount", name: "payments.0.bankAccountId", value: "", legacyText: "", choices: ready(), inputClass: "box", onChange: noop, ...props }),
    ),
  );

describe("UT-CBA-06 BankAccountSelect", () => {
  it("options in Company Profile order, labelled '{Bank} · {summary}', placeholder 'Select bank account'", () => {
    const html = select();
    expect(html).toContain('<label for="payable-BANK_TRANSFER-bankAccount">Bank<span class="text-gms-danger"> *</span></label>');
    expect(html).toContain('name="payments.0.bankAccountId"');
    expect(html).toContain(">Select bank account</option>");
    expect(html.indexOf("KBank · Acc. no. 052-1-23456-7")).toBeLessThan(html.indexOf("Bangkok Bank · Acc. no. 141-3-08765-4 · Silom Branch"));
    expect(html).not.toContain("Previously entered");
  });
  it("revision 2: free-text bank names label the options; an older server's bankCode is tolerated, never needed", () => {
    const details = ["Silom Gems", "Acc 9"].join("\n");
    const accounts = [{ id: "x1", bankName: "HSBC Hong Kong", accountDetails: details }, { id: "x2", bankName: "Krungsri", accountDetails: "", bankCode: "BAY" }];
    const html = select({ choices: ready({ accounts }) });
    expect(html).toContain(">HSBC Hong Kong · Acc 9</option>");
    expect(html).toContain(">Krungsri</option>");
    expect(html).not.toContain("BAY");
    const parsed = receivableOptionsSchema.parse({ customers: [], companyCurrency: "THB", requireApproval: false, numbering: { configured: true }, bankAccounts: accounts });
    expect(parsed.bankAccounts).toEqual([{ id: "x1", bankName: "HSBC Hong Kong", accountDetails: details }, { id: "x2", bankName: "Krungsri", accountDetails: "" }]);
  });
  it("a chosen account is selected and its full text shows under the select", () => {
    const html = select({ value: BANK_ACCOUNT_ID });
    expect(html).toMatch(new RegExp(`<option value="${BANK_ACCOUNT_ID}" selected="">`));
    expect(html).toContain('<p class="mt-1 text-xs leading-4 break-words">KBank · Acc. no. 052-1-23456-7</p>');
  });
  it("legacy free text or a removed account: empty select + 'Previously entered: {text}'", () => {
    const legacy = select({ value: "", legacyText: "KBank old" });
    expect(legacy).toContain("Previously entered: KBank old");
    const removed = select({ value: "gone", legacyText: "SCB · Acc 9" });
    expect(removed).toContain("Previously entered: SCB · Acc 9");
    expect(removed).not.toContain('selected=""><');
    expect(removed).toMatch(/<option value="" disabled="" selected="">Select bank account<\/option>/);
  });
  it("no accounts: disabled 'No bank accounts' + hint; the Company Profile link (new tab) only with company-profile:VIEW", () => {
    const withLink = select({ choices: ready({ accounts: [] }) });
    expect(withLink).toMatch(/<select[^>]*disabled=""/);
    expect(withLink).toContain(">No bank accounts</option>");
    expect(withLink).toContain(`<a href="${COMPANY_PROFILE_HREF}" target="_blank" rel="noopener noreferrer"`);
    expect(withLink).toContain(">Company Profile</a>");
    const noLink = select({ choices: ready({ accounts: [], canOpenCompanyProfile: false }) });
    expect(noLink).toContain("Add bank accounts in Company Profile.");
    expect(noLink).not.toContain("<a ");
  });
  it("options failing: disabled, 'Couldn't load bank accounts.' + Retry; loading: 'Loading…'", () => {
    const failed = select({ choices: ready({ accounts: [], status: "error" }) });
    expect(failed).toContain("Couldn't load bank accounts.");
    expect(failed).toContain(">Retry</button>");
    expect(failed).toMatch(/<select[^>]*disabled=""/);
    expect(select({ choices: ready({ accounts: [], status: "loading" }) })).toContain(">Loading…</option>");
  });
  it("field error: message, aria-invalid, described by the error", () => {
    const html = select({ error: PAYMENT_MESSAGES.bank });
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="payable-BANK_TRANSFER-bankAccount-error"');
    expect(html).toContain(">Choose a bank account.</span>");
  });
  it("in the panel: locked Grand Total 0 keeps the select disabled; view mode keeps the stored '{bank} · date time' line", () => {
    const panel = (props: Partial<ComponentProps<typeof PaymentMethodsPanel>>) =>
      decoded(renderToStaticMarkup(createElement(PaymentMethodsPanel, { labels: RECEIVABLE_LABELS, payments: [bank()], grandTotal: dec("0"), currency: "THB", readOnly: false, failed: false, errors: new Map(), onChange: noop, onToast: noop, bankAccounts: ready(), ...props })));
    expect(panel({})).toMatch(/<select id="receivable-BANK_TRANSFER-bankAccount"[^>]*disabled=""/);
    const open = panel({ grandTotal: dec("100") });
    expect(open).not.toMatch(/<select id="receivable-BANK_TRANSFER-bankAccount"[^>]*disabled=""/);
    const view = panel({ payments: [bank({ amount: "100", typed: true })], grandTotal: dec("100"), readOnly: true });
    expect(view).toContain("KBank · 2026-12-01 10:30");
    expect(view).not.toContain("<select");
  });
  it("bankAccountChoicesOf: status from the options read; ids only once loaded", () => {
    const loaded = bankAccountChoicesOf({ data: { bankAccounts: BANK_ACCOUNTS }, isPending: false, isError: false, refetch: noop }, true);
    expect(loaded.choices.status).toBe("ready");
    expect([...(loaded.ids ?? [])]).toEqual(BANK_ACCOUNTS.map((account) => account.id));
    expect(bankAccountChoicesOf({ data: undefined, isPending: true, isError: false, refetch: noop }, false)).toMatchObject({ ids: null, choices: { status: "loading", accounts: [] } });
    expect(bankAccountChoicesOf({ data: undefined, isPending: false, isError: true, refetch: noop }, false).choices.status).toBe("error");
    expect(bankAccountChoicesOf({ data: {}, isPending: false, isError: false, refetch: noop }, false).ids?.size).toBe(0);
  });
});

describe("UT-CBA-07 settlement form: bankAccountId", () => {
  const values = (payments = [bank({ amount: "100", typed: true })]) => ({ docDate: "2026-12-02", partyId: "c", lines: [{ outstanding: "100.00", amount: "100.00", remark: "" }], payments });
  it("a new Bank method starts without an account", () => {
    expect(emptyPayment("BANK_TRANSFER")).toMatchObject({ bankAccountId: "", bankName: "" });
  });
  it("rule: 'Choose a bank account.' when none is chosen or the chosen one is no longer offered; a 0 method is not checked", () => {
    expect(validateSettlement(values([bank({ amount: "100", typed: true, bankAccountId: "" })]), RECEIVABLE_LABELS).issues).toEqual([{ name: "payments.0.bankAccountId", message: "Choose a bank account." }]);
    expect(validateSettlement(values(), RECEIVABLE_LABELS).issues).toEqual([]);
    expect(validateSettlement(values(), RECEIVABLE_LABELS, new Set([BANK_ACCOUNT_ID])).issues).toEqual([]);
    expect(validateSettlement(values(), RECEIVABLE_LABELS, new Set(["another"])).issues).toEqual([{ name: "payments.0.bankAccountId", message: "Choose a bank account." }]);
    const zero = values([bank({ amount: "0", typed: true, bankAccountId: "" }), { ...emptyPayment("CASH"), amount: "100", typed: true }]);
    expect(validateSettlement(zero, RECEIVABLE_LABELS).issues).toEqual([]);
  });
  it("payload sends bankAccountId (never the bank text)", () => {
    const [input] = toPaymentInputs([bank({ amount: "100", typed: true })], dec("100"));
    expect(input).toEqual({ method: "BANK_TRANSFER", amount: "100.00", bankAccountId: BANK_ACCOUNT_ID, paidAt: "2026-12-01T10:30:00+07:00", slipFileId: null });
    expect(input).not.toHaveProperty("bankName");
  });
  it("saved payments: the account id, or '' for a legacy row that keeps its text; bankLine unchanged", () => {
    const rows = fromSavedPayments([
      { position: 0, method: "BANK_TRANSFER", amount: "100", bankName: "KBank", bankAccountId: BANK_ACCOUNT_ID, bankAccountDetails: "x", paidAt: "2026-12-01T03:30:00.000Z", note: "", slip: null },
    ]);
    expect(rows[0]).toMatchObject({ bankAccountId: BANK_ACCOUNT_ID, bankName: "KBank" });
    const legacy = fromSavedPayments([{ position: 0, method: "BANK_TRANSFER", amount: "100", bankName: "KBank old", bankAccountId: null, paidAt: "2026-12-01T03:30:00.000Z", note: "", slip: null }]);
    expect(legacy[0]).toMatchObject({ bankAccountId: "", bankName: "KBank old" });
    expect(bankLine(legacy[0]!)).toBe("KBank old · 2026-12-01 10:30");
  });
  it("preselect: the only account fills a new Bank method; not with 0 or 2+ accounts, a chosen one, or a legacy text", () => {
    const fresh = [emptyPayment("BANK_TRANSFER"), emptyPayment("CASH")];
    expect(preselectBankAccount(fresh, ["only"])[0]!.bankAccountId).toBe("only");
    expect(preselectBankAccount(fresh, ["only"])[1]).toEqual(fresh[1]);
    expect(preselectBankAccount(fresh, [])[0]!.bankAccountId).toBe("");
    expect(preselectBankAccount(fresh, ["a", "b"])[0]!.bankAccountId).toBe("");
    expect(preselectBankAccount([{ ...fresh[0]!, bankAccountId: "chosen" }], ["only"])[0]!.bankAccountId).toBe("chosen");
    expect(preselectBankAccount([{ ...fresh[0]!, bankName: "KBank old" }], ["only"])[0]!.bankAccountId).toBe("");
  });
});
