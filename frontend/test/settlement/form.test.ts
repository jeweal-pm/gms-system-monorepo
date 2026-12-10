import { describe, expect, it } from "vitest";
import { dec, toFixed } from "@/features/quotation/lib/decimal";
import { PAYABLE_LABELS } from "@/features/payable/form";
import { RECEIVABLE_LABELS } from "@/features/receivable/form";
import {
  addedToastText,
  DEFAULT_FILTERS,
  emptyPayment,
  fromSavedPayments,
  invalidToast,
  outstandingQuery,
  partyChangeConfirm,
  RANGE_ERROR,
  rowBalanceOf,
  settledToast,
  settlementTotals,
  splitStatus,
  splitText,
  toPaymentInputs,
  typeAmount,
  validateSettlement,
  visibleRows,
} from "@/features/settlement/form";
import { SlipUploadError, slipFileError, SLIP_INVALID } from "@/features/settlement/slip";

/** UT-RC-01 (FE-RC-002): the shared settlement rules with both label sets. */

const bank = () => ({ ...emptyPayment("BANK_TRANSFER", new Date("2026-12-01T03:30:00Z")), bankAccountId: "acc-1", bankName: "KBank" });

describe("UT-RC-01 shared totals and split texts", () => {
  it("totals are exact decimals in domain-neutral names", () => {
    const rows = [{ outstanding: "0.30", amount: "0.10" }, { outstanding: "0.30", amount: "0.20" }];
    expect(toFixed(rowBalanceOf(rows[0]!))).toBe("0.20");
    const totals = settlementTotals(rows);
    expect([toFixed(totals.outstanding), toFixed(totals.amount), toFixed(totals.balance)]).toEqual(["0.60", "0.30", "0.30"]);
  });
  it("short / over texts use the domain's amount word: Paid vs Received", () => {
    const payments = typeAmount([bank()], "BANK_TRANSFER", "30000");
    const short = splitStatus(payments, dec("40800"));
    if (short.kind === "none") throw new Error("expected short");
    expect(splitText(short, payments, PAYABLE_LABELS.amount).body).toBe(" still to split. Paid in the table is 10,800.00 more than the payment methods.");
    const received = splitText(short, payments, RECEIVABLE_LABELS.amount);
    expect(received.body).toBe(" still to split. Received in the table is 10,800.00 more than the payment methods.");
    expect(received.hint).toBe("or lower Received in the table");
    expect(received.action?.label).toBe("Add 10,800.00 to Bank / Mobile Transfer");
    const over = splitStatus(typeAmount([bank()], "BANK_TRANSFER", "30800"), dec("20800"));
    if (over.kind === "none") throw new Error("expected over");
    expect(splitText(over, payments, RECEIVABLE_LABELS.amount).hint).toBe("or raise Received in the table");
  });
  it("toasts and confirms per domain", () => {
    expect(addedToastText(1, RECEIVABLE_LABELS.dialogTitle)).toBe("Added 1 document from Outstanding Receivable");
    expect(addedToastText(2, PAYABLE_LABELS.dialogTitle)).toBe("Added 2 documents from Outstanding Payable");
    expect(settledToast("REGMS2609001", "40800", "THB", "received from", "Siam Jewelry")).toBe("REGMS2609001 saved · 40,800.00 THB received from Siam Jewelry.");
    expect(partyChangeConfirm("customer", "sales")).toMatchObject({ title: "Change customer?", body: "The sales in the table will be removed.", cancelLabel: "Keep customer", confirmLabel: "Change customer" });
  });
});

describe("UT-RC-01 shared validation (S-01…S-09)", () => {
  const values = (patch: Partial<Parameters<typeof validateSettlement>[0]> = {}) => ({ docDate: "2026-12-02", partyId: "c", lines: [{ outstanding: "100.00", amount: "100.00", remark: "" }], payments: [bank()], ...patch });
  it("party / lines / amount messages and field names come from the labels", () => {
    const result = validateSettlement(values({ partyId: "", lines: [{ outstanding: "100.00", amount: "0", remark: "" }, { outstanding: "100.00", amount: "150", remark: "" }] }), RECEIVABLE_LABELS);
    expect(result.issues).toEqual([
      { name: "customerId", message: "Choose a customer." },
      { name: "lines.0.receivedAmount", message: "Enter the amount received." },
      { name: "lines.1.receivedAmount", message: "Received can't be more than the outstanding 100.00." },
    ]);
    expect(validateSettlement(values({ lines: [] }), RECEIVABLE_LABELS).issues).toEqual([{ name: "lines", message: "Add at least one sale from Outstanding Receivable." }]);
    expect(validateSettlement(values({ partyId: "" }), PAYABLE_LABELS).issues[0]).toEqual({ name: "vendorId", message: "Choose a vendor." });
  });
  it("bank fields, balance and the error-count toast", () => {
    const result = validateSettlement(values({ payments: [{ ...bank(), bankAccountId: "", amount: "60", typed: true }] }), RECEIVABLE_LABELS);
    expect(result.issues).toEqual([{ name: "payments.0.bankAccountId", message: "Choose a bank account." }]);
    expect(result.balance).toEqual({ kind: "short", difference: "40.00" });
    expect(invalidToast(result)).toBe("Can't save. 2 things to fix.");
    expect(invalidToast({ issues: [], balance: { kind: "over", difference: "5" } })).toBe("Can't save. Payment methods are 5.00 over the Grand Total.");
  });
});

describe("UT-RC-01 payments mapping and dialog helpers", () => {
  it("toPaymentInputs drops 0 methods; fromSavedPayments keeps the order and slip", () => {
    const inputs = toPaymentInputs([{ ...bank(), amount: "100", typed: true }, { ...emptyPayment("CASH"), amount: "0", typed: true }], dec("100"));
    expect(inputs).toEqual([{ method: "BANK_TRANSFER", amount: "100.00", bankAccountId: "acc-1", paidAt: "2026-12-01T10:30:00+07:00", slipFileId: null }]);
    const rows = fromSavedPayments([
      { position: 1, method: "CASH", amount: "5", bankName: null, paidAt: null, note: "", slip: null },
      { position: 0, method: "BANK_TRANSFER", amount: "95", bankName: "KBank", paidAt: "2026-12-01T03:30:00.000Z", note: "", slip: { fileId: "f", contentType: "image/png", sizeBytes: 10, url: "/x/f" } },
    ]);
    expect(rows.map((row) => [row.method, row.amount, row.typed, row.paidTime, row.slip?.name])).toEqual([
      ["BANK_TRANSFER", "95.00", true, "10:30", "slip.png"],
      ["CASH", "5.00", true, "", undefined],
    ]);
  });
  it("outstandingQuery trims the search, keeps the sort, refuses an invalid range; visibleRows dedupes by id", () => {
    expect(outstandingQuery(DEFAULT_FILTERS)).toEqual({ sort: "docDate", dir: "desc", limit: 50 });
    expect(outstandingQuery({ ...DEFAULT_FILTERS, q: `  ${"x".repeat(120)} ` })?.q).toBe("x".repeat(100));
    expect(outstandingQuery({ ...DEFAULT_FILTERS, from: "2026-02-01", to: "2026-01-01" })).toBeNull();
    expect(RANGE_ERROR).toContain("366 days");
    const pages = [{ items: [{ id: "a" }, { id: "b" }] }, { items: [{ id: "b" }, { id: "c" }] }];
    expect(visibleRows(pages, new Set(["a"]), (row) => row.id).map((row) => row.id)).toEqual(["b", "c"]);
  });
  it("slip rules: JPEG / PNG up to 5 MB", () => {
    expect(slipFileError({ type: "image/png", size: 10 })).toBeNull();
    expect(slipFileError({ type: "application/pdf", size: 10 })).toBe(SLIP_INVALID);
    expect(slipFileError({ type: "image/jpeg", size: 5 * 1024 * 1024 + 1 })).toBe(SLIP_INVALID);
    expect(new SlipUploadError("x", true).inline).toBe(true);
  });
});
