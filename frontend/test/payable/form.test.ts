import { describe, expect, it } from "vitest";
import { dec, toFixed } from "@/features/quotation/lib/decimal";
import {
  addMethod,
  applySplitAction,
  balanceToast,
  bangkokNow,
  bankLine,
  effectivePayments,
  fileSizeText,
  fillMethod,
  FOLLOW_HELPER,
  fromPaidAtIso,
  fromPayable,
  grandTotalOf,
  invalidToast,
  MANY_METHODS_HINT,
  methodsHelper,
  methodsLocked,
  originalCurrencyText,
  outstandingToRow,
  overdueDays,
  addedToast,
  paidToast,
  payableSchema,
  rateText,
  removeMethod,
  rowBalance,
  splitStatus,
  splitText,
  tableTotals,
  toPaidAtIso,
  toPayableInput,
  typeAmount,
  TYPED_HELPER,
  unusedMethods,
  validatePayable,
} from "@/features/payable/form";
import { BANK_ACCOUNT_ID, bank, cash, formValues, outstandingRow, savedPayable, tableRow, usdRow } from "./fixtures";

const GT = (value: string) => dec(value);

describe("UT-PA-01 totals (decimal-safe)", () => {
  it("Balance, Σ rows and Grand Total use exact decimals", () => {
    const rows = [tableRow({ outstanding: "0.30", paidAmount: "0.10" }), tableRow({ outstanding: "0.30", paidAmount: "0.20" })];
    expect(toFixed(rowBalance(rows[0]!))).toBe("0.20");
    const totals = tableTotals(rows);
    expect([toFixed(totals.outstanding), toFixed(totals.paid), toFixed(totals.balance)]).toEqual(["0.60", "0.30", "0.30"]);
    expect(toFixed(grandTotalOf(rows))).toBe("0.30");
  });
  it("50 rows of 0.01 sum to exactly 0.50; already-converted foreign rows add as company currency", () => {
    expect(toFixed(grandTotalOf(Array.from({ length: 50 }, () => tableRow({ paidAmount: "0.01" }))))).toBe("0.50");
    expect(toFixed(grandTotalOf([outstandingToRow(usdRow())].map((row) => ({ ...row, paidAmount: row.outstanding }))))).toBe("40800.00");
  });
  it("picked rows start at Paid 0.00 with the company-currency outstanding; toast counts documents", () => {
    const row = outstandingToRow(usdRow());
    expect(row).toMatchObject({ paidAmount: "0.00", outstanding: "40800.00", outstandingDoc: "1200.00", currency: "USD" });
    expect(addedToast(1)).toBe("Added 1 document from Outstanding Payable");
    expect(addedToast(3)).toBe("Added 3 documents from Outstanding Payable");
  });
  it("original-currency line, rate text and overdue days", () => {
    expect(originalCurrencyText("1200.00", "USD", "34.000000", "THB")).toBe("1,200.00 USD @ 34.00");
    expect(originalCurrencyText("1200.00", "THB", "1.000000", "THB")).toBeNull();
    expect(rateText("35.125000")).toBe("35.125");
    expect(overdueDays("2026-11-28", "2026-12-01")).toBe(3);
    expect(overdueDays("2026-12-05", "2026-12-01")).toBe(0);
  });
});

describe("UT-PA-02 split status and exact texts (designs 15 / 20)", () => {
  it("locked at Grand Total 0; one method follows; typed stops following", () => {
    expect(methodsLocked(GT("0"))).toBe(true);
    expect(effectivePayments([bank()], GT("40800"))[0]!.amount).toBe("40800.00");
    expect(splitStatus([bank()], GT("40800"))).toEqual({ kind: "none" });
    expect(methodsHelper([bank()])).toBe(FOLLOW_HELPER);
    const typed = typeAmount([bank()], "BANK_TRANSFER", "30000");
    expect(methodsHelper(typed)).toBe(TYPED_HELPER);
  });
  it("short: GT 40,800 / Bank 30,000 → 10,800.00 still to split", () => {
    const payments = typeAmount([bank()], "BANK_TRANSFER", "30000");
    const status = splitStatus(payments, GT("40800"));
    expect(status).toMatchObject({ kind: "short", difference: "10800.00" });
    if (status.kind === "none") throw new Error("expected short");
    const text = splitText(status, payments);
    expect(`${text.lead}${text.body}`).toBe("10,800.00 still to split. Paid in the table is 10,800.00 more than the payment methods.");
    expect(text.action?.label).toBe("Add 10,800.00 to Bank / Mobile Transfer");
    expect(text.hint).toBe("or lower Paid in the table");
    expect(balanceToast("short", status.difference)).toBe("Can't save. Payment methods are 10,800.00 short of the Grand Total.");
  });
  it("over: GT 20,800 / Bank 30,800 → 10,000.00 more than the Grand Total", () => {
    const payments = typeAmount([bank()], "BANK_TRANSFER", "30800");
    const status = splitStatus(payments, GT("20800"));
    if (status.kind !== "over") throw new Error("expected over");
    const text = splitText(status, payments);
    expect(`${text.lead}${text.body}`).toBe("10,000.00 more than the Grand Total. The payment methods add up to 30,800.00, the Grand Total is 20,800.00.");
    expect(text.action?.label).toBe("Use the Grand Total (20,800.00)");
    expect(text.hint).toBe("or raise Paid in the table");
    expect(status.ratio).toBe(1);
    expect(balanceToast("over", status.difference)).toBe("Can't save. Payment methods are 10,000.00 over the Grand Total.");
  });
  it("two or more methods: the link becomes the Type-or-Fill hint", () => {
    const payments = [bank({ amount: "10000", typed: true }), cash({ amount: "5000", typed: true })];
    const status = splitStatus(payments, GT("20800"));
    if (status.kind === "none") throw new Error("expected short");
    expect(splitText(status, payments)).toMatchObject({ action: null, hint: MANY_METHODS_HINT });
  });
});

describe("UT-PA-03 Fill, Add {d} to, Use the Grand Total, add / remove methods", () => {
  it("Fill adds the remaining difference and never goes below 0", () => {
    const payments = [bank({ amount: "10800", typed: true }), cash({ amount: "0" })];
    expect(fillMethod(payments, "CASH", GT("20800"))[1]!.amount).toBe("10000.00");
    const over = [bank({ amount: "30000", typed: true }), cash({ amount: "5000", typed: true })];
    expect(fillMethod(over, "CASH", GT("20800"))[1]!.amount).toBe("0.00");
  });
  it("Add {d} sets the single method to the Grand Total; Use the Grand Total too", () => {
    const short = typeAmount([bank()], "BANK_TRANSFER", "30000");
    expect(applySplitAction(short, "add", GT("40800"))[0]!.amount).toBe("40800.00");
    const over = typeAmount([bank()], "BANK_TRANSFER", "30800");
    expect(applySplitAction(over, "use-grand-total", GT("20800"))[0]!.amount).toBe("20800.00");
  });
  it("Add method lists only unused methods; adding freezes the following amount; removing back to one follows again", () => {
    expect(unusedMethods([bank()])).toEqual(["CASH", "CARD", "OTHER"]);
    const two = addMethod([bank()], "CASH", GT("20800"));
    expect(two.map((p) => [p.method, p.amount])).toEqual([["BANK_TRANSFER", "20800.00"], ["CASH", "0.00"]]);
    expect(addMethod(two, "CASH", GT("20800"))).toHaveLength(2);
    const all = ["CARD", "OTHER"].reduce((list, method) => addMethod(list, method as "CARD" | "OTHER", GT("20800")), two);
    expect(unusedMethods(all)).toEqual([]);
    const back = removeMethod(two, "CASH");
    expect(back).toHaveLength(1);
    expect(back[0]!.typed).toBe(false);
    expect(unusedMethods(back)).toContain("CASH");
  });
});

describe("UT-PA-04 validation S-01…S-09 and the error-count toast", () => {
  it("a valid form has no issues", () => {
    expect(validatePayable(formValues())).toEqual({ issues: [], balance: null });
  });
  it("S-01…S-03", () => {
    const { issues } = validatePayable(formValues({ docDate: "", vendorId: "", lines: [] }));
    expect(issues.map((i) => i.message)).toEqual(["Choose the document date.", "Choose a vendor.", "Add at least one purchase from Outstanding Payable."]);
  });
  it("S-04 Paid 0 and S-05 Paid > Outstanding", () => {
    expect(validatePayable(formValues({ lines: [tableRow({ paidAmount: "0.00" })] })).issues).toContainEqual({ name: "lines.0.paidAmount", message: "Enter the amount paid." });
    expect(validatePayable(formValues({ lines: [tableRow({ paidAmount: "40800.01" })] })).issues).toContainEqual({ name: "lines.0.paidAmount", message: "Paid can't be more than the outstanding 40,800.00." });
  });
  it("S-07 Bank 1–100 and Date & Time; S-08 Describe; S-09 a 0 method is not checked", () => {
    // company-bank-accounts: an account must be chosen; a legacy text alone is not enough; a removed account is refused once the options are known.
    expect(validatePayable(formValues({ payments: [bank({ bankAccountId: "" })] })).issues).toContainEqual({ name: "payments.0.bankAccountId", message: "Choose a bank account." });
    expect(validatePayable(formValues({ payments: [bank()] }), new Set([BANK_ACCOUNT_ID])).issues).toEqual([]);
    expect(validatePayable(formValues({ payments: [bank()] }), new Set(["other"])).issues).toContainEqual({ name: "payments.0.bankAccountId", message: "Choose a bank account." });
    expect(validatePayable(formValues({ payments: [bank({ paidTime: "" })] })).issues).toContainEqual({ name: "payments.0.paidAt", message: "Enter the date and time." });
    const other = validatePayable(formValues({ payments: [bank({ amount: "20800", typed: true }), { ...cash(), method: "OTHER", amount: "20000", typed: true, note: "" }] }));
    expect(other.issues).toContainEqual({ name: "payments.1.note", message: "Describe the payment." });
    const zeroBank = validatePayable(formValues({ payments: [bank({ bankAccountId: "", amount: "0", typed: true }), cash({ amount: "40800", typed: true })] }));
    expect(zeroBank).toEqual({ issues: [], balance: null });
  });
  it("toast: balance alone uses its own text; otherwise counts things to fix", () => {
    const balanceOnly = validatePayable(formValues({ payments: [bank({ amount: "30000", typed: true })] }));
    expect(invalidToast(balanceOnly)).toBe("Can't save. Payment methods are 10,800.00 short of the Grand Total.");
    expect(invalidToast(validatePayable(formValues({ lines: [tableRow({ paidAmount: "" })] })))).toBe("Can't save. 1 thing to fix.");
    expect(invalidToast(validatePayable(formValues({ vendorId: "", lines: [tableRow({ paidAmount: "" })] })))).toBe("Can't save. 2 things to fix.");
  });
  it("the resolver schema reports the same paths", () => {
    const result = payableSchema.safeParse(formValues({ lines: [tableRow({ paidAmount: "" })] }));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toContain("lines.0.paidAmount");
  });
});

describe("input / output mapping", () => {
  it("toPayableInput: following amount, methods at 0 dropped, decimal strings, ISO paidAt with offset", () => {
    const values = formValues({ payments: [bank(), cash({ amount: "0" })] });
    // Two methods: the bank amount was frozen by Add method; here it is typed explicitly.
    values.payments = [bank({ amount: "40800", typed: true }), cash({ amount: "0", typed: true })];
    const input = toPayableInput(values);
    expect(input.lines).toEqual([{ purchaseId: values.lines[0]!.purchaseId, paidAmount: "40800.00", remark: "" }]);
    expect(input.payments).toEqual([{ method: "BANK_TRANSFER", amount: "40800.00", bankAccountId: BANK_ACCOUNT_ID, paidAt: "2026-12-01T10:30:00+07:00", slipFileId: null }]);
    expect(Object.keys(input)).not.toContain("currency");
    expect(toPayableInput(formValues()).payments[0]!.amount).toBe("40800.00");
  });
  it("Date & Time helpers are Asia/Bangkok", () => {
    expect(bangkokNow(new Date("2026-12-01T20:15:00Z"))).toEqual({ date: "2026-12-02", time: "03:15" });
    expect(toPaidAtIso("2026-12-01", "10:30")).toBe("2026-12-01T10:30:00+07:00");
    expect(fromPaidAtIso("2026-12-01T03:30:00.000Z")).toEqual({ date: "2026-12-01", time: "10:30" });
  });
  it("fromPayable orders lines / payments by position and derives the original outstanding", () => {
    const values = fromPayable(savedPayable());
    expect(values.lines.map((l) => l.docNo)).toEqual(["PUGMS2609001", "PUGMS2609002"]);
    expect(values.lines[1]!.outstandingDoc).toBe("1200.00");
    expect(values.payments.map((p) => p.method)).toEqual(["BANK_TRANSFER", "CASH"]);
    expect(values.payments[0]).toMatchObject({ bankAccountId: BANK_ACCOUNT_ID, bankName: "KBank", paidDate: "2026-12-01", paidTime: "10:30", typed: true });
    expect(values.payments[0]!.slip?.fileId).toBeTruthy();
    expect(bankLine(values.payments[0]!)).toBe("KBank · 2026-12-01 10:30");
    // A legacy free-text payment (no account): no id, the old text stays for display.
    const legacy = savedPayable();
    legacy.payments[0] = { ...legacy.payments[0]!, bankAccountId: null, bankAccountDetails: null, bankName: "SCB old" };
    expect(fromPayable(legacy).payments[0]).toMatchObject({ bankAccountId: "", bankName: "SCB old" });
  });
  it("toasts and sizes", () => {
    expect(paidToast("PAGMS2609001", "40800", "THB", "Aom Gems")).toBe("PAGMS2609001 saved · 40,800.00 THB paid to Aom Gems.");
    expect(fileSizeText(451_584)).toBe("441 KB");
    expect(outstandingRow(1).currency).toBe("THB");
  });
});
