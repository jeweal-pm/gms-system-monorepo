import { describe, expect, it } from "vitest";
import { toFixed } from "@/features/quotation/lib/decimal";
import {
  addedToast,
  customerChangeConfirm,
  fromReceivable,
  grandTotalOf,
  outstandingToRow,
  receivedToast,
  receivableHref,
  receivableSchema,
  tableTotals,
  toReceivableInput,
  validateReceivable,
} from "@/features/receivable/form";
import { BANK_ACCOUNT_ID, bank, cash, CUSTOMER_ID, formValues, savedReceivable, tableRow, usdRow, uuid } from "./fixtures";

/** UT-RC-03 (FE-RC-004/006): `toReceivableInput` / `fromReceivable`, rows, totals and messages. */

describe("UT-RC-03 rows and totals", () => {
  it("a picked USD sale starts at Received 0.00 with the company-currency outstanding", () => {
    expect(outstandingToRow(usdRow())).toMatchObject({ saleId: uuid(2), receivedAmount: "0.00", outstanding: "40800.00", outstandingDoc: "1200.00", currency: "USD" });
    expect(addedToast(1)).toBe("Added 1 document from Outstanding Receivable");
    const totals = tableTotals([tableRow({ receivedAmount: "0.10", outstanding: "0.30" }), tableRow({ receivedAmount: "0.20", outstanding: "0.30" })]);
    expect([toFixed(totals.outstanding), toFixed(totals.received), toFixed(totals.balance)]).toEqual(["0.60", "0.30", "0.30"]);
    expect(toFixed(grandTotalOf(Array.from({ length: 50 }, () => tableRow({ receivedAmount: "0.01" }))))).toBe("0.50");
  });
  it("messages and confirms use Customer / Sale / Received", () => {
    expect(receivedToast("REGMS2609001", "40800", "THB", "Siam Jewelry")).toBe("REGMS2609001 saved · 40,800.00 THB received from Siam Jewelry.");
    expect(customerChangeConfirm.title).toBe("Change customer?");
    expect(customerChangeConfirm.body).toBe("The sales in the table will be removed.");
    expect(receivableHref("a b")).toBe("/account/receivable/a%20b");
  });
  it("validation: S-02 customer, S-04 / S-05 received, balance on payments through the resolver schema", () => {
    const result = validateReceivable(formValues({ customerId: "", lines: [tableRow({ receivedAmount: "50000" })] }));
    expect(result.issues.map((issue) => [issue.name, issue.message])).toEqual([
      ["customerId", "Choose a customer."],
      ["lines.0.receivedAmount", "Received can't be more than the outstanding 40,800.00."],
    ]);
    const parsed = receivableSchema.safeParse(formValues({ payments: [bank({ amount: "1", typed: true })] }));
    expect(parsed.success).toBe(false);
    // INV-20261204-001 P-2: the balance has its own key so it never replaces `payments.N.*` field errors.
    expect(parsed.error?.issues.map((issue) => issue.path.join("."))).toContain("paymentSplit");
  });
});

describe("UT-RC-03 input / output mapping", () => {
  it("toReceivableInput: 2 dp strings, trimmed texts, no currency, 0 methods dropped", () => {
    const input = toReceivableInput(formValues({ ref: " R1 ", documentNote: " n ", lines: [tableRow({ receivedAmount: "40800", remark: " ok " })], payments: [bank({ amount: "40800", typed: true }), cash({ amount: "0", typed: true })] }));
    expect(input).toEqual({
      docDate: "2026-12-02",
      customerId: CUSTOMER_ID,
      ref: "R1",
      documentNote: "n",
      lines: [{ saleId: uuid(1), receivedAmount: "40800.00", remark: "ok" }],
      payments: [{ method: "BANK_TRANSFER", amount: "40800.00", bankAccountId: BANK_ACCOUNT_ID, paidAt: "2026-12-01T10:30:00+07:00", slipFileId: null }],
    });
    expect(input).not.toHaveProperty("currency");
  });
  it("fromReceivable: lines by position, mixed currencies, Outstanding = outstandingNow, methods with slip", () => {
    const values = fromReceivable(savedReceivable());
    expect(values.lines.map((row) => [row.docNo, row.currency, row.outstanding, row.outstandingDoc, row.receivedAmount])).toEqual([
      ["SLGMS2609001", "THB", "20800.00", "20800.00", "20800.00"],
      ["SLGMS2609002", "USD", "40800.00", "1200.00", "20000.00"],
    ]);
    expect(values.customerId).toBe(CUSTOMER_ID);
    expect(values.payments.map((payment) => [payment.method, payment.amount, payment.bankName, payment.slip?.url])).toEqual([
      ["BANK_TRANSFER", "30800.00", "KBank", `/api/inventory/v1/receivable/slips/${uuid(31)}`],
      ["CASH", "10000.00", "", undefined],
    ]);
    expect(values.payments.map((payment) => payment.bankAccountId)).toEqual([BANK_ACCOUNT_ID, ""]);
  });
});
