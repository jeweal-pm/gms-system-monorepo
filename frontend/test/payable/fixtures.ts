import type { PaymentBankAccountOption } from "@/features/company-profile/bank-accounts";
import type { Payable, PayableOutstandingRow } from "@/features/payable/types";
import { emptyPayable, emptyPayment, type PayableFormValues, type PayableRow, type PaymentRow } from "@/features/payable/form";

/** Typed fixtures from the SA rev 2 contract (payable testing.md). */

export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** company-bank-accounts: the Company Profile account a Bank method chooses (options `bankAccounts`). */
export const BANK_ACCOUNT_ID = uuid(700);
export const BANK_ACCOUNTS: PaymentBankAccountOption[] = [
  { id: BANK_ACCOUNT_ID, bankName: "KBank", accountDetails: "Silom Gems Co., Ltd.\nAcc. no. 052-1-23456-7" },
  { id: uuid(701), bankName: "Bangkok Bank", accountDetails: "Silom Gems Co., Ltd.\nAcc. no. 141-3-08765-4 · Silom Branch" },
];
export const VENDOR_ID = uuid(900);
export const PAYABLE_ID = uuid(800);

export function outstandingRow(n: number, patch: Partial<PayableOutstandingRow> = {}): PayableOutstandingRow {
  return {
    purchaseId: uuid(n),
    docNo: `PUGMS26090${String(n).padStart(2, "0")}`,
    docDate: "2026-10-01",
    dueDate: "2026-10-31",
    ref: "",
    currency: "THB",
    rate: "1.000000",
    grandTotalDoc: "40800.00",
    outstandingDoc: "40800.00",
    grandTotal: "40800.00",
    outstanding: "40800.00",
    ...patch,
  };
}

/** A USD purchase: 1,200.00 USD @ 34.00 = 40,800.00 THB. */
export const usdRow = (n = 2) => outstandingRow(n, { currency: "USD", rate: "34.000000", grandTotalDoc: "1200.00", outstandingDoc: "1200.00", grandTotal: "40800.00", outstanding: "40800.00" });

export function tableRow(patch: Partial<PayableRow> = {}): PayableRow {
  return {
    key: "row-1",
    purchaseId: uuid(1),
    docNo: "PUGMS2609001",
    docDate: "2026-10-01",
    dueDate: "2026-10-31",
    currency: "THB",
    rate: "1.000000",
    outstanding: "40800.00",
    outstandingDoc: "40800.00",
    paidAmount: "0.00",
    remark: "",
    ...patch,
  };
}

export const bank = (patch: Partial<PaymentRow> = {}): PaymentRow => ({ ...emptyPayment("BANK_TRANSFER", new Date("2026-12-01T03:30:00Z")), bankAccountId: BANK_ACCOUNT_ID, bankName: "KBank", ...patch });
export const cash = (patch: Partial<PaymentRow> = {}): PaymentRow => ({ ...emptyPayment("CASH"), ...patch });

export function formValues(patch: Partial<PayableFormValues> = {}): PayableFormValues {
  return { ...emptyPayable("THB"), docDate: "2026-12-01", vendorId: VENDOR_ID, lines: [tableRow({ paidAmount: "40800.00" })], payments: [bank()], ...patch };
}

export function savedPayable(patch: Partial<Payable> = {}): Payable {
  return {
    id: PAYABLE_ID,
    docNo: "PAGMS2609001",
    version: 3,
    docDate: "2026-12-01",
    vendorId: VENDOR_ID,
    ref: "",
    documentNote: "",
    currency: "THB",
    vendor: { id: VENDOR_ID, code: "V001", name: "Aom Gems" },
    grandTotal: "40800.00",
    lineCount: 2,
    flow: { status: "APPROVED", autoApproved: true, revisionCount: 0, canEdit: true, canDelete: true, canSubmit: false, usedBy: null, review: null },
    lines: [
      {
        id: uuid(11),
        position: 1,
        purchaseId: uuid(2),
        paidAmount: "20000.00",
        remark: "",
        paidAmountDoc: "588.24",
        purchase: { id: uuid(2), docNo: "PUGMS2609002", docDate: "2026-10-02", dueDate: "2026-10-31", currency: "USD", rate: "34.000000", grandTotalDoc: "1200.00", outstandingNow: "40800.00" },
      },
      {
        id: uuid(10),
        position: 0,
        purchaseId: uuid(1),
        paidAmount: "20800.00",
        remark: "first lot",
        paidAmountDoc: "20800.00",
        purchase: { id: uuid(1), docNo: "PUGMS2609001", docDate: "2026-10-01", dueDate: "2026-10-31", currency: "THB", rate: "1.000000", grandTotalDoc: "20800.00", outstandingNow: "20800.00" },
      },
    ],
    payments: [
      { id: uuid(21), position: 0, method: "BANK_TRANSFER", amount: "30800.00", bankName: "KBank", bankAccountId: BANK_ACCOUNT_ID, bankAccountDetails: BANK_ACCOUNTS[0]!.accountDetails, paidAt: "2026-12-01T03:30:00.000Z", note: "", slip: { fileId: uuid(31), contentType: "image/jpeg", sizeBytes: 451_584, url: `/api/v1/payable/slips/${uuid(31)}` } },
      { id: uuid(22), position: 1, method: "CASH", amount: "10000.00", bankName: null, bankAccountId: null, bankAccountDetails: null, paidAt: null, note: "", slip: null },
    ],
    submittedAt: null,
    submittedByName: null,
    approvedAt: "2026-12-01T03:31:00.000Z",
    createdAt: "2026-12-01T03:31:00.000Z",
    createdBy: uuid(50),
    updatedAt: "2026-12-01T03:31:00.000Z",
    updatedBy: uuid(50),
    deletedAt: null,
    deletedBy: null,
    ...patch,
  };
}
