import { z } from "zod";

/**
 * os-payable FE-OP-004 (SA revision 1 api-contract, ADR-0064): response schemas of master tRPC `osPayable.{options,rows,payables}`.
 * Money stays a decimal string the UI only formats. Unknown keys are dropped; the status enums stay open strings so a value
 * added by a newer server still renders as plain text (data-fetching "Client rules").
 */
const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const text = z.string().nullable().optional().transform((value) => value ?? "");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/);
const count = z.number().int().min(0);

export const osPayableRowSchema = z.object({
  purchaseId: z.string().min(1),
  docNo: z.string(),
  docDate: isoDate,
  dueDate: isoDate,
  ref: text,
  overdueDays: z.number().int(),
  /** OPEN / OVERDUE / SETTLED (rev 2); unknown values render as text. */
  status: z.string(),
  vendorId: z.string(),
  vendorCode: text,
  vendorName: text,
  lineCount: count,
  firstStoneCode: text,
  extraStoneCodes: count,
  currency: z.string(),
  rate: money.nullable(),
  amountDoc: money,
  paidDoc: money,
  pendingDoc: money,
  balanceDoc: money,
  amount: money.nullable(),
  balance: money.nullable(),
  paid: money.nullable(),
  pending: money.nullable(),
  payableCount: count,
});
export type OsPayableRow = z.output<typeof osPayableRowSchema>;

export const osPayableSummarySchema = z.object({
  asOf: z.string(),
  companyCurrency: z.string().nullable(),
  /** Rev 2: + `all` (every listed row) and `settled` (fully paid rows, only with a Due range). */
  counts: z.object({ all: count, notSettled: count, overdue: count, open: count, dueIn7Days: count, settled: count }),
  totals: z.object({ amount: money, paid: money, pending: money, balance: money }),
  excludedNoRate: count,
});
export type OsPayableSummary = z.output<typeof osPayableSummarySchema>;

export const osPayablePageSchema = z.object({
  items: z.array(osPayableRowSchema),
  total: count,
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  summary: osPayableSummarySchema,
});
export type OsPayablePage = z.output<typeof osPayablePageSchema>;

export const osPayableOptionsSchema = z.object({
  companyCurrency: z.string().nullable(),
  vendors: z.array(z.object({ id: z.string().min(1), code: text, name: text })),
});
export type OsPayableOptions = z.output<typeof osPayableOptionsSchema>;
export type VendorOption = OsPayableOptions["vendors"][number];

export const historyItemSchema = z.object({
  payableId: z.string().min(1),
  docNo: z.string(),
  docDate: isoDate,
  status: z.string(),
  paidAmount: money,
  paidAmountDoc: money,
  remark: text,
});
export type PurchasePayable = z.output<typeof historyItemSchema>;

export const osPayableHistorySchema = z.object({
  items: z.array(z.object({ purchaseId: z.string().min(1), payables: z.array(historyItemSchema), truncated: z.boolean().optional().default(false) })),
});
export type OsPayableHistory = z.output<typeof osPayableHistorySchema>;

/** Payables of one Purchase as the expansion shows them. */
export type PurchaseHistory = { payables: PurchasePayable[]; truncated: boolean };
