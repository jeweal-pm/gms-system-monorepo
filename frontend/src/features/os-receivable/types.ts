import { z } from "zod";

/**
 * os-receivable FE-OR-004 (SA revision 1 api-contract, ADR-0063): response schemas of `/api/inventory/v1/os-receivable`.
 * Money stays a decimal string the UI only formats. Unknown keys are dropped; the status enums stay open strings so a value
 * added by a newer server still renders as plain text (data-fetching "Client rules").
 */
const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const text = z.string().nullable().optional().transform((value) => value ?? "");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/);
const count = z.number().int().min(0);

export const osReceivableRowSchema = z.object({
  saleId: z.string().min(1),
  docNo: z.string(),
  docDate: isoDate,
  dueDate: isoDate,
  ref: text,
  overdueDays: z.number().int(),
  /** OPEN / OVERDUE / SETTLED (rev 2); unknown values render as text. */
  status: z.string(),
  customerId: z.string(),
  customerCode: text,
  customerName: text,
  lineCount: count,
  firstStoneCode: text,
  extraStoneCodes: count,
  currency: z.string(),
  rate: money.nullable(),
  amountDoc: money,
  receivedDoc: money,
  pendingDoc: money,
  balanceDoc: money,
  amount: money.nullable(),
  balance: money.nullable(),
  received: money.nullable(),
  pending: money.nullable(),
  receivableCount: count,
  syncPending: z.boolean().optional().default(false),
});
export type OsReceivableRow = z.output<typeof osReceivableRowSchema>;

export const osReceivableSummarySchema = z.object({
  asOf: z.string(),
  companyCurrency: z.string().nullable(),
  /** Rev 2: + `all` (every listed row) and `settled` (fully paid rows, only with a Due range). */
  counts: z.object({ all: count, notSettled: count, overdue: count, open: count, dueIn7Days: count, settled: count }),
  totals: z.object({ amount: money, received: money, pending: money, balance: money }),
  excludedNoRate: count,
});
export type OsReceivableSummary = z.output<typeof osReceivableSummarySchema>;

export const osReceivablePageSchema = z.object({
  items: z.array(osReceivableRowSchema),
  total: count,
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  summary: osReceivableSummarySchema,
});
export type OsReceivablePage = z.output<typeof osReceivablePageSchema>;

export const osReceivableOptionsSchema = z.object({
  companyCurrency: z.string().nullable(),
  customers: z.array(z.object({ id: z.string().min(1), code: text, name: text })),
});
export type OsReceivableOptions = z.output<typeof osReceivableOptionsSchema>;
export type CustomerOption = OsReceivableOptions["customers"][number];

export const historyItemSchema = z.object({
  receivableId: z.string().min(1),
  docNo: z.string(),
  docDate: isoDate,
  status: z.string(),
  receivedAmount: money,
  receivedAmountDoc: money,
  remark: text,
});
export type SaleReceivable = z.output<typeof historyItemSchema>;

export const osReceivableHistorySchema = z.object({
  items: z.array(z.object({ saleId: z.string().min(1), receivables: z.array(historyItemSchema), truncated: z.boolean().optional().default(false) })),
});
export type OsReceivableHistory = z.output<typeof osReceivableHistorySchema>;

/** Receivables of one Sale as the expansion shows them. */
export type SaleHistory = { receivables: SaleReceivable[]; truncated: boolean };
