import { z } from "zod";
import { dec, toFixed, type Dec } from "@/features/quotation/lib/decimal";
import {
  addedToastText,
  addSettlementIssues,
  amountsTotal,
  emptyPayment,
  fromSavedPayments,
  invalidToast as settlementInvalidToast,
  money,
  newRowKey,
  outstandingDocOf,
  partyChangeConfirm,
  PAYMENT_MESSAGES,
  rowBalanceOf,
  settledToast,
  settlementTotals,
  splitText as settlementSplitText,
  toPaymentInputs,
  todayIso,
  validateSettlement,
  SETTLEMENT_MAX_LINES,
  SETTLEMENT_NOTE_MAX,
  type PaymentRow,
  type SettlementLabels,
  type SettlementRow,
  type SettlementValidation,
  type SplitStatus,
  type SplitText,
} from "@/features/settlement/form";
import type { Payable, PayableInput, PayableOutstandingRow } from "./types";

/**
 * payable UI rev 2 (FE-PA-005): form values, totals, the payment split rules and Save validation. Since receivable
 * FE-RC-002 the domain-neutral rules live in `features/settlement/form.ts`; this module keeps the payable names and texts
 * (`PAYABLE_LABELS`) and re-exports the moved symbols so existing imports keep working.
 */

export {
  addMethod,
  applySplitAction,
  balanceToast,
  bangkokNow,
  bankLine,
  effectivePayments,
  emptyPayment,
  fileSizeText,
  fillMethod,
  FOLLOW_HELPER,
  followsGrandTotal,
  fromPaidAtIso,
  MANY_METHODS_HINT,
  METHOD_LABELS,
  methodsHelper,
  methodsLocked,
  methodsTotal,
  money,
  NOTE_MAX,
  originalCurrencyText,
  overdueDays,
  PAYMENT_METHODS,
  preselectBankAccount,
  rateText,
  REF_MAX,
  REMARK_MAX,
  removeMethod,
  splitStatus,
  toPaidAtIso,
  typeAmount,
  TYPED_HELPER,
  unusedMethods,
} from "@/features/settlement/form";
export type { FieldIssue, PaymentRow, SlipRef, SplitStatus, SplitText } from "@/features/settlement/form";

export const PAYABLE_HREF = "/account/payable";
export const payableHref = (id: string) => `${PAYABLE_HREF}/${encodeURIComponent(id)}`;
export const PAYABLE_NOTE_MAX = SETTLEMENT_NOTE_MAX;
export const PAYABLE_MAX_LINES = SETTLEMENT_MAX_LINES;

export const LOCKED_NOTICE = "Payment Methods open once the Grand Total is more than 0. Choose the vendor, then add Purchase No. lines with Outstanding Payable.";
export const EMPTY_TABLE_TEXT = "Choose a Vendor above, then Outstanding Payable lists what is still open.";
export const CHOOSE_VENDOR_FIRST = "Choose a vendor first.";

export const MESSAGES = {
  docDate: PAYMENT_MESSAGES.docDate,
  vendor: "Choose a vendor.",
  noLines: "Add at least one purchase from Outstanding Payable.",
  paid: "Enter the amount paid.",
  paidOver: (outstanding: string) => `Paid can't be more than the outstanding ${money(outstanding)}.`,
  bank: PAYMENT_MESSAGES.bank,
  paidAt: PAYMENT_MESSAGES.paidAt,
  describe: PAYMENT_MESSAGES.describe,
  noteLong: PAYMENT_MESSAGES.noteLong,
  remarkLong: PAYMENT_MESSAGES.remarkLong,
  duplicateMethod: PAYMENT_MESSAGES.duplicateMethod,
} as const;

/** Every payable word of the shared settlement UI. */
export const PAYABLE_LABELS: SettlementLabels = {
  idPrefix: "payable",
  partyField: "vendorId",
  amountField: "paidAmount",
  amount: "Paid",
  documentNo: "Purchase No.",
  tableCaption: "Purchases paid",
  balanceLeft: "left to pay",
  emptyTable: EMPTY_TABLE_TEXT,
  lockedNotice: LOCKED_NOTICE,
  dialogTitle: "Outstanding Payable",
  searchPlaceholder: "Search purchase no.",
  loadError: "Couldn't load outstanding purchases.",
  emptyText: "No outstanding purchases for this vendor.",
  filteredEmptyText: "No purchase matches.",
  messages: { party: MESSAGES.vendor, noLines: MESSAGES.noLines, amount: MESSAGES.paid, amountOver: MESSAGES.paidOver },
};

/** One purchase row picked from Outstanding Payable. */
export type PayableRow = {
  key: string;
  purchaseId: string;
  docNo: string;
  docDate: string;
  dueDate: string;
  currency: string;
  rate: string;
  /** Company currency: what is still owed before this payable (Paid cap). */
  outstanding: string;
  /** Purchase currency, for the "1,200.00 USD @ 34.00" line. */
  outstandingDoc: string;
  paidAmount: string;
  remark: string;
};

export type PayableFormValues = {
  id?: string;
  docNo?: string;
  version?: number;
  status?: string;
  docDate: string;
  vendorId: string;
  currency: string;
  ref: string;
  documentNote: string;
  lines: PayableRow[];
  payments: PaymentRow[];
};

/** A payable row in the shared table's names. */
export const toSettlementRow = ({ purchaseId, paidAmount, ...row }: PayableRow): SettlementRow => ({ ...row, documentId: purchaseId, amount: paidAmount });

export function emptyPayable(currency = ""): PayableFormValues {
  return { docDate: todayIso(), vendorId: "", currency, ref: "", documentNote: "", lines: [], payments: [emptyPayment("BANK_TRANSFER")] };
}

/** OK in Outstanding Payable: a picked purchase becomes a row with its outstanding and Paid 0.00. */
export function outstandingToRow(row: PayableOutstandingRow): PayableRow {
  return {
    key: newRowKey("pa"),
    purchaseId: row.purchaseId,
    docNo: row.docNo,
    docDate: row.docDate,
    dueDate: row.dueDate,
    currency: row.currency,
    rate: row.rate,
    outstanding: row.outstanding,
    outstandingDoc: row.outstandingDoc,
    paidAmount: "0.00",
    remark: "",
  };
}

export const addedToast = (count: number) => addedToastText(count, PAYABLE_LABELS.dialogTitle);

// ---------- totals ----------

export const rowBalance = (row: Pick<PayableRow, "outstanding" | "paidAmount">): Dec => rowBalanceOf({ outstanding: row.outstanding, amount: row.paidAmount });

export type PayableTotals = { outstanding: Dec; paid: Dec; balance: Dec };
export function tableTotals(rows: readonly Pick<PayableRow, "outstanding" | "paidAmount">[]): PayableTotals {
  const totals = settlementTotals(rows.map((row) => ({ outstanding: row.outstanding, amount: row.paidAmount })));
  return { outstanding: totals.outstanding, paid: totals.amount, balance: totals.balance };
}

export const grandTotalOf = (rows: readonly Pick<PayableRow, "paidAmount">[]): Dec => amountsTotal(rows.map((row) => row.paidAmount));

/** Exact texts of designs 15 (short) and 20 (over) with "Paid". */
export const splitText = (status: Exclude<SplitStatus, { kind: "none" }>, payments: readonly PaymentRow[]): SplitText => settlementSplitText(status, payments, PAYABLE_LABELS.amount);

// ---------- validation (S-01…S-09) ----------

export type PayableValidation = SettlementValidation;

/** `bankAccountIds`: the accounts offered now (company-bank-accounts); null while `payable.options` is not loaded. */
export function validatePayable(values: PayableFormValues, bankAccountIds: ReadonlySet<string> | null = null): PayableValidation {
  return validateSettlement(
    { docDate: values.docDate, partyId: values.vendorId, lines: values.lines.map((row) => ({ outstanding: row.outstanding, amount: row.paidAmount, remark: row.remark })), payments: values.payments },
    PAYABLE_LABELS,
    bankAccountIds,
  );
}

/** The failed-Save toast: the balance toast alone, else "Can't save. N thing(s) to fix." (balance counted as one). */
export const invalidToast = (result: PayableValidation): string => settlementInvalidToast(result);

/** react-hook-form resolver schema: the same rules as `validatePayable`, the balance on `payments`. */
export const payableSchemaFor = (bankAccountIds: () => ReadonlySet<string> | null) =>
  z.custom<PayableFormValues>().superRefine((values, ctx) => addSettlementIssues(validatePayable(values, bankAccountIds()), (issue) => ctx.addIssue(issue)));
export const payableSchema = payableSchemaFor(() => null);

// ---------- input / output mapping ----------

/** Form → `PayableInput`: methods at 0 dropped, decimal strings at 2 dp, one entry per method. */
export function toPayableInput(values: PayableFormValues): PayableInput {
  return {
    docDate: values.docDate,
    vendorId: values.vendorId,
    ref: values.ref.trim(),
    documentNote: values.documentNote.trim(),
    lines: values.lines.map((row) => ({ purchaseId: row.purchaseId, paidAmount: toFixed(dec(row.paidAmount)), remark: row.remark.trim() })),
    payments: toPaymentInputs(values.payments, grandTotalOf(values.lines)),
  };
}

/** A saved payable → form values (methods as saved, all typed). */
export function fromPayable(detail: Payable): PayableFormValues {
  return {
    id: detail.id,
    docNo: detail.docNo,
    version: detail.version,
    status: detail.flow.status,
    docDate: detail.docDate,
    vendorId: detail.vendor.id,
    currency: detail.currency,
    ref: detail.ref,
    documentNote: detail.documentNote,
    lines: [...detail.lines]
      .sort((a, b) => a.position - b.position)
      .map((line) => ({
        key: line.id,
        purchaseId: line.purchaseId,
        docNo: line.purchase.docNo,
        docDate: line.purchase.docDate,
        dueDate: line.purchase.dueDate,
        currency: line.purchase.currency,
        rate: line.purchase.rate,
        outstanding: line.purchase.outstandingNow,
        outstandingDoc: outstandingDocOf(line.purchase.outstandingNow, line.purchase.rate),
        paidAmount: toFixed(dec(line.paidAmount)),
        remark: line.remark,
      })),
    payments: fromSavedPayments(detail.payments),
  };
}

/** Success toast of a Save that posted the payment (approval off): "{docNo} saved · {GT} {CUR} paid to {vendor}." */
export const paidToast = (docNo: string, grandTotal: string, currency: string, vendor: string) => settledToast(docNo, grandTotal, currency, "paid to", vendor);

export const vendorChangeConfirm = partyChangeConfirm("vendor", "purchases");
