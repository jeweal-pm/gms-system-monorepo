import { zodResolver } from "@hookform/resolvers/zod";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DueDateRange } from "@/features/os-receivable/components/filters";
import { invalidToast, PAYABLE_LABELS, payableSchema, toSettlementRow, validatePayable } from "@/features/payable/form";
import { dec } from "@/features/quotation/lib/decimal";
import { focusText, MoneyInput } from "@/features/settlement/components/money-input";
import { PAID_DATE_WRAPPER, PaymentMethodsPanel } from "@/features/settlement/components/payment-methods-panel";
import { balanceLabel, OVER_OUTSTANDING_LABEL, rowMessage, SettlementTable } from "@/features/settlement/components/settlement-table";
import { BALANCE_ERROR_KEY, fromSavedPayments, type SettlementSavedPayment } from "@/features/settlement/form";
import { paymentErrorMap, pickerTitle } from "@/features/settlement/page-helpers";
import { rememberSlipName, resetSlipNames, SLIP_NAMES_MAX, slipNameOf } from "@/features/settlement/slip";
import { bank, formValues, tableRow } from "../payable/fixtures";

/** INV-20261204-001 (manual test 2026-12-04) P-1, P-2, P-5, P-6, P-7, P-8 on the shared settlement pieces. */

const decoded = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');
const render = (element: ReactElement) => decoded(renderToStaticMarkup(element));
const noop = () => undefined;

describe("P-1 money input: a zero amount starts empty when focused", () => {
  it("focusText: 0 / 0.00 / empty → empty, any other amount unchanged", () => {
    for (const zero of ["0", "0.00", "0.0", "", ".00"]) expect(focusText(zero)).toBe("");
    for (const amount of ["100", "0.50", "1000.00", "12.3"]) expect(focusText(amount)).toBe(amount);
  });
  it("unfocused it still shows 0.00 / thousands separators (Paid and Received rows, method amounts)", () => {
    expect(render(createElement(MoneyInput, { value: "0.00", onValueChange: noop, "aria-label": "Paid" }))).toContain('value="0.00"');
    expect(render(createElement(MoneyInput, { value: "150000.5", onValueChange: noop }))).toContain('value="150,000.50"');
  });
});

describe("P-2 every field rule shows inline on Save and the toast count matches", () => {
  // Bank account not chosen (company-bank-accounts) + Bank 50 against a Grand Total of 1,000 (short).
  const values = formValues({ lines: [tableRow({ paidAmount: "1000" })], payments: [bank({ bankAccountId: "", amount: "50", typed: true })] });
  const resolve = (names?: string[]) =>
    zodResolver(payableSchema as never)(values as never, undefined, { fields: {}, names: names as never, shouldUseNativeValidation: false }) as Promise<{ errors: Record<string, unknown> }>;

  it("the toast says 2 things", () => {
    const result = validatePayable(values);
    expect(result.issues.map((issue) => issue.name)).toEqual(["payments.0.bankAccountId"]);
    expect(result.balance?.kind).toBe("short");
    expect(invalidToast(result)).toBe("Can't save. 2 things to fix.");
  });
  for (const names of [undefined, ["docDate", "ref", "documentNote"]]) {
    it(`"Choose a bank account." reaches the Bank field next to the split error (resolver names: ${names ? "registered" : "none"})`, async () => {
      const { errors } = await resolve(names);
      const fieldErrors = paymentErrorMap(errors.payments);
      expect(fieldErrors.get("payments.0.bankAccountId")).toBe("Choose a bank account.");
      expect(errors[BALANCE_ERROR_KEY]).toMatchObject({ message: "Can't save. Payment methods are 950.00 short of the Grand Total." });
      expect(fieldErrors.size + (errors[BALANCE_ERROR_KEY] ? 1 : 0)).toBe(2);
    });
  }
  it("paymentErrorMap reads an array or an index-keyed object (with root)", () => {
    expect([...paymentErrorMap([undefined, { note: { message: "Describe the payment." } }])]).toEqual([["payments.1.note", "Describe the payment."]]);
    expect([...paymentErrorMap({ 0: { bankName: { message: "Enter the bank." } }, root: { message: "x" } })]).toEqual([["payments.0.bankName", "Enter the bank."]]);
    expect(paymentErrorMap(undefined).size).toBe(0);
  });
});

describe("P-5 Paid above Outstanding warns at once and is never 'settled'", () => {
  it("balanceLabel: left / settled / More than outstanding", () => {
    expect(balanceLabel(dec("1"), "left to pay")).toEqual({ text: "left to pay", over: false });
    expect(balanceLabel(dec("0"), "left to pay")).toEqual({ text: "settled", over: false });
    expect(balanceLabel(dec("-50000"), "left to pay")).toEqual({ text: OVER_OUTSTANDING_LABEL, over: true });
  });
  it("rowMessage: a saved message wins; over shows the over message before Save; view mode shows none", () => {
    const row = { outstanding: "100000.00", amount: "150000" };
    expect(rowMessage(undefined, row, PAYABLE_LABELS, false)).toBe("Paid can't be more than the outstanding 100,000.00.");
    expect(rowMessage("Server says no.", row, PAYABLE_LABELS, false)).toBe("Server says no.");
    expect(rowMessage(undefined, row, PAYABLE_LABELS, true)).toBeUndefined();
    expect(rowMessage(undefined, { outstanding: "100", amount: "100" }, PAYABLE_LABELS, false)).toBeUndefined();
  });
  it("the table row turns red with the message and 'More than outstanding' under the negative Balance", () => {
    const html = render(
      createElement(SettlementTable, {
        labels: PAYABLE_LABELS,
        documentHref: (id: string) => `/p/${id}`,
        rows: [toSettlementRow(tableRow({ outstanding: "100000.00", paidAmount: "150000" }))],
        companyCurrency: "THB",
        readOnly: false,
        errors: new Map(),
        onAmountChange: noop,
        onRemarkChange: noop,
        onRemove: noop,
      }),
    );
    expect(html).toContain("Paid can't be more than the outstanding 100,000.00.");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(OVER_OUTSTANDING_LABEL);
    expect(html).not.toContain(">settled<");
  });
});

describe("P-6 the slip keeps the file name chosen at upload", () => {
  afterEach(() => {
    resetSlipNames();
    vi.unstubAllGlobals();
  });
  const saved = (fileId: string, contentType = "image/png"): SettlementSavedPayment => ({
    position: 0,
    method: "BANK_TRANSFER",
    amount: "100.00",
    bankName: "KBank",
    paidAt: "2026-12-04T09:42:00+07:00",
    note: "",
    slip: { fileId, contentType, sizeBytes: 409600, url: `/slips/${fileId}` },
  });

  it("after Save the remembered name is shown; unknown slips fall back to slip.png / slip.jpg", () => {
    rememberSlipName("f-1", "slip-400kb.png");
    expect(fromSavedPayments([saved("f-1")])[0]!.slip?.name).toBe("slip-400kb.png");
    expect(fromSavedPayments([saved("f-2")])[0]!.slip?.name).toBe("slip.png");
    expect(slipNameOf("f-3", "image/jpeg")).toBe("slip.jpg");
  });
  it("names survive a reload through sessionStorage and stay bounded", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) });
    for (let n = 0; n <= SLIP_NAMES_MAX; n += 1) rememberSlipName(`f-${n}`, `slip-${n}.png`);
    resetSlipNames();
    expect(slipNameOf(`f-${SLIP_NAMES_MAX}`, "image/png")).toBe(`slip-${SLIP_NAMES_MAX}.png`);
    expect(slipNameOf("f-0", "image/png")).toBe("slip.png");
  });
  it("unreadable or blocked storage keeps working in memory", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("quota");
      },
    });
    rememberSlipName("f-9", "receipt.jpg");
    expect(slipNameOf("f-9", "image/jpeg")).toBe("receipt.jpg");
  });
});

describe("P-7 picker tooltip", () => {
  it("names the party to choose first", () => {
    expect(pickerTitle(false, "Pick this vendor's purchases still owed", "Choose a vendor first.")).toBe("Choose a vendor first.");
    expect(pickerTitle(true, "Pick this vendor's purchases still owed", "Choose a vendor first.")).toBe("Pick this vendor's purchases still owed");
  });
});

describe("P-8 date boxes show the 4-digit year", () => {
  it("Bank Date & Time: the date box has a fixed width for dd/mm/yyyy; the time box takes the rest", () => {
    const html = render(
      createElement(PaymentMethodsPanel, {
        labels: PAYABLE_LABELS,
        payments: [bank({ paidDate: "2026-12-04", paidTime: "09:42" })],
        grandTotal: dec("100"),
        currency: "THB",
        readOnly: false,
        failed: false,
        errors: new Map(),
        onChange: noop,
        onToast: noop,
      }),
    );
    expect(html).toContain(`class="relative ${PAID_DATE_WRAPPER}"`);
    expect(html).toContain('value="04/12/2026"');
    expect(html).toMatch(/type="time"[^>]*class="[^"]*min-w-0 flex-1/);
    expect(html).not.toMatch(/type="time"[^>]*class="[^"]*w-32/);
  });
  it("O/S Receivable Due range: the shared report range control (no calendar button eating the box), full year shown", () => {
    const html = render(createElement(DueDateRange, { dueFrom: "2025-01-01", dueTo: "2025-12-31", today: "", onChange: noop }));
    expect(html).toContain('value="01/01/2025"');
    expect(html).toContain('value="31/12/2025"');
    expect(html).not.toContain("w-[110px]");
  });
});
