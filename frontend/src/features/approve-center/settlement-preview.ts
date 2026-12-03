import { toFixed } from "@/features/quotation/lib/decimal";
import { bankLine, METHOD_LABELS, money, originalCurrencyText, rowBalanceOf, settlementTotals, type PaymentRow, type SettlementRow } from "@/features/settlement/form";

/**
 * receivable FE-RC-009 (ui-spec "Approval"): the payable preview variant generalised to a settlement preview used by
 * Payable and Receivable. Party / document / amount words come from the caller; amounts arrive formatted (2 dp).
 */

export type SettlementPreviewRow = { key: string; index: number; docNo: string; outstanding: string; original: string | null; amount: string; balance: string };
export type SettlementPreviewPayment = { method: string; label: string; amount: string; detail: string | null; slip: { url: string; name: string } | null };
export type SettlementPreview = {
  /** "Vendor" / "Customer". */
  partyLabel: string;
  partyName: string;
  /** "Purchase No." / "Sale No.". */
  documentLabel: string;
  /** "Paid" / "Received". */
  amountLabel: string;
  /** Table caption noun: "purchases" / "sales". */
  documentsNoun: string;
  currency: string;
  rows: SettlementPreviewRow[];
  totals: { outstanding: string; amount: string; balance: string };
  payments: SettlementPreviewPayment[];
};

export type SettlementPreviewWords = Pick<SettlementPreview, "partyLabel" | "documentLabel" | "amountLabel" | "documentsNoun">;

export function buildSettlementPreview(words: SettlementPreviewWords, partyName: string, currency: string, rows: readonly SettlementRow[], payments: readonly PaymentRow[]): SettlementPreview {
  const totals = settlementTotals(rows);
  return {
    ...words,
    partyName,
    currency,
    rows: rows.map((row, index) => ({
      key: row.key,
      index: index + 1,
      docNo: row.docNo,
      outstanding: money(row.outstanding),
      original: originalCurrencyText(row.outstandingDoc, row.currency, row.rate, currency),
      amount: money(row.amount),
      balance: money(toFixed(rowBalanceOf(row))),
    })),
    totals: { outstanding: money(totals.outstanding), amount: money(totals.amount), balance: money(totals.balance) },
    payments: payments.map((payment) => ({
      method: payment.method,
      label: METHOD_LABELS[payment.method],
      amount: money(payment.amount),
      detail: payment.method === "BANK_TRANSFER" ? bankLine(payment) || null : payment.note.trim() || null,
      slip: payment.slip ? { url: payment.slip.url, name: payment.slip.name } : null,
    })),
  };
}

/** Assemble an already formatted preview (used by the payable block). */
export const toSettlementPreview = (
  words: SettlementPreviewWords,
  partyName: string,
  currency: string,
  rows: SettlementPreviewRow[],
  totals: SettlementPreview["totals"],
  payments: SettlementPreviewPayment[],
): SettlementPreview => ({ ...words, partyName, currency, rows, totals, payments });
