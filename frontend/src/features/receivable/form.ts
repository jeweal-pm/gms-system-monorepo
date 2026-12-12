import { z } from "zod";
import { dec, toFixed, type Dec } from "@/features/quotation/lib/decimal";
import {
  addedToastText,
  addSettlementIssues,
  amountsTotal,
  emptyPayment,
  fromSavedPayments,
  money,
  newRowKey,
  outstandingDocOf,
  partyChangeConfirm,
  rowBalanceOf,
  settledToast,
  settlementTotals,
  toPaymentInputs,
  todayIso,
  validateSettlement,
  type PaymentRow,
  type SettlementLabels,
  type SettlementRow,
  type SettlementValidation,
} from "@/features/settlement/form";
import type { Receivable, ReceivableInput, ReceivableOutstandingRow } from "./types";

/**
 * receivable UI rev 1 (FE-RC-004/006): the form of one receipt run from one customer in the company currency, on the
 * shared settlement rules (FE-RC-002) with the Receivable words (Customer, Sale, Received; ui-spec "Copy", Q-RC-12…15).
 */

export const RECEIVABLE_HREF = "/account/receivable";
export const receivableHref = (id: string) => `${RECEIVABLE_HREF}/${encodeURIComponent(id)}`;
/** Sale numbers in view mode open the Sale (`/sale/sale/{id}`). */
export const saleDocumentHref = (id: string) => `/sale/sale/${encodeURIComponent(id)}`;

export const RECEIVABLE_LOCKED_NOTICE = "Payment Methods open once the Grand Total is more than 0. Choose the customer, then add Sale No. lines with Outstanding Receivable.";
export const RECEIVABLE_EMPTY_TABLE_TEXT = "Choose a Customer above, then Outstanding Receivable lists what is still open.";
export const CHOOSE_CUSTOMER_FIRST = "Choose a customer first.";

export const RECEIVABLE_MESSAGES = {
  customer: "Choose a customer.",
  noLines: "Add at least one sale from Outstanding Receivable.",
  received: "Enter the amount received.",
  receivedOver: (outstanding: string) => `Received can't be more than the outstanding ${money(outstanding)}.`,
} as const;

/** Every receivable word of the shared settlement UI. */
export const RECEIVABLE_LABELS: SettlementLabels = {
  idPrefix: "receivable",
  partyField: "customerId",
  amountField: "receivedAmount",
  amount: "Received",
  documentNo: "Sale No.",
  tableCaption: "Sales received",
  balanceLeft: "left to receive",
  emptyTable: RECEIVABLE_EMPTY_TABLE_TEXT,
  lockedNotice: RECEIVABLE_LOCKED_NOTICE,
  dialogTitle: "Outstanding Receivable",
  searchPlaceholder: "Search sale no.",
  loadError: "Couldn't load outstanding sales.",
  emptyText: "No outstanding sales for this customer.",
  filteredEmptyText: "No sale matches.",
  messages: { party: RECEIVABLE_MESSAGES.customer, noLines: RECEIVABLE_MESSAGES.noLines, amount: RECEIVABLE_MESSAGES.received, amountOver: RECEIVABLE_MESSAGES.receivedOver },
};

/** One sale row picked from Outstanding Receivable. */
export type ReceivableRow = {
  key: string;
  saleId: string;
  docNo: string;
  docDate: string;
  dueDate: string;
  currency: string;
  rate: string;
  /** Company currency: what is still open before this receivable (Received cap). */
  outstanding: string;
  /** Sale currency, for the "1,200.00 USD @ 34.00" line. */
  outstandingDoc: string;
  receivedAmount: string;
  remark: string;
};

export type ReceivableFormValues = {
  id?: string;
  docNo?: string;
  version?: number;
  status?: string;
  docDate: string;
  customerId: string;
  currency: string;
  ref: string;
  documentNote: string;
  lines: ReceivableRow[];
  payments: PaymentRow[];
};

export const toSettlementRow = ({ saleId, receivedAmount, ...row }: ReceivableRow): SettlementRow => ({ ...row, documentId: saleId, amount: receivedAmount });

export function emptyReceivable(currency = ""): ReceivableFormValues {
  return { docDate: todayIso(), customerId: "", currency, ref: "", documentNote: "", lines: [], payments: [emptyPayment("BANK_TRANSFER")] };
}

/** OK in Outstanding Receivable: a picked sale becomes a row with its outstanding and Received 0.00. */
export function outstandingToRow(row: ReceivableOutstandingRow): ReceivableRow {
  return {
    key: newRowKey("rc"),
    saleId: row.saleId,
    docNo: row.docNo,
    docDate: row.docDate,
    dueDate: row.dueDate,
    currency: row.currency,
    rate: row.rate,
    outstanding: row.outstanding,
    outstandingDoc: row.outstandingDoc,
    receivedAmount: "0.00",
    remark: "",
  };
}

export const addedToast = (count: number) => addedToastText(count, RECEIVABLE_LABELS.dialogTitle);

export const rowBalance = (row: Pick<ReceivableRow, "outstanding" | "receivedAmount">): Dec => rowBalanceOf({ outstanding: row.outstanding, amount: row.receivedAmount });
export function tableTotals(rows: readonly Pick<ReceivableRow, "outstanding" | "receivedAmount">[]) {
  const totals = settlementTotals(rows.map((row) => ({ outstanding: row.outstanding, amount: row.receivedAmount })));
  return { outstanding: totals.outstanding, received: totals.amount, balance: totals.balance };
}
export const grandTotalOf = (rows: readonly Pick<ReceivableRow, "receivedAmount">[]): Dec => amountsTotal(rows.map((row) => row.receivedAmount));

/** `bankAccountIds`: the accounts offered now (company-bank-accounts); null while the options are not loaded. */
export function validateReceivable(values: ReceivableFormValues, bankAccountIds: ReadonlySet<string> | null = null): SettlementValidation {
  return validateSettlement(
    { docDate: values.docDate, partyId: values.customerId, lines: values.lines.map((row) => ({ outstanding: row.outstanding, amount: row.receivedAmount, remark: row.remark })), payments: values.payments },
    RECEIVABLE_LABELS,
    bankAccountIds,
  );
}

export const receivableSchemaFor = (bankAccountIds: () => ReadonlySet<string> | null) =>
  z.custom<ReceivableFormValues>().superRefine((values, ctx) => addSettlementIssues(validateReceivable(values, bankAccountIds()), (issue) => ctx.addIssue(issue)));
export const receivableSchema = receivableSchemaFor(() => null);

/** Form → `ReceivableInput` (no currency: the server stores the company currency). */
export function toReceivableInput(values: ReceivableFormValues): ReceivableInput {
  return {
    docDate: values.docDate,
    customerId: values.customerId,
    ref: values.ref.trim(),
    documentNote: values.documentNote.trim(),
    lines: values.lines.map((row) => ({ saleId: row.saleId, receivedAmount: toFixed(dec(row.receivedAmount)), remark: row.remark.trim() })),
    payments: toPaymentInputs(values.payments, grandTotalOf(values.lines)),
  };
}

/** A saved receivable → form values (lines by position; Outstanding = what the line may be raised to on edit). */
export function fromReceivable(detail: Receivable): ReceivableFormValues {
  return {
    id: detail.id,
    docNo: detail.docNo,
    version: detail.version,
    status: detail.flow.status,
    docDate: detail.docDate,
    customerId: detail.customer.id,
    currency: detail.currency,
    ref: detail.ref,
    documentNote: detail.documentNote,
    lines: [...detail.lines]
      .sort((a, b) => a.position - b.position)
      .map((line) => ({
        key: line.id,
        saleId: line.saleId,
        docNo: line.sale.docNo,
        docDate: line.sale.docDate,
        dueDate: line.sale.dueDate,
        currency: line.sale.currency,
        rate: line.sale.rate,
        outstanding: line.sale.outstandingNow,
        outstandingDoc: outstandingDocOf(line.sale.outstandingNow, line.sale.rate),
        receivedAmount: toFixed(dec(line.receivedAmount)),
        remark: line.remark,
      })),
    payments: fromSavedPayments(detail.payments),
  };
}

/** Success toast (approval off): "{docNo} saved · {GT} {CUR} received from {customer}." */
export const receivedToast = (docNo: string, grandTotal: string, currency: string, customer: string) => settledToast(docNo, grandTotal, currency, "received from", customer);

export const customerChangeConfirm = partyChangeConfirm("customer", "sales");
