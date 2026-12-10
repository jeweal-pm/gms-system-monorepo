import { z } from "zod";

/**
 * receivable FE-RC-003: response schemas of the inventory contract (SA revision 1, approved 2026-12-02,
 * `document/apps/backend/inventory/receivable/api-contract.md`). Money is a decimal string (company currency unless the
 * name ends in `Doc`); unknown keys are dropped so the server may add fields.
 */

const money = z.string().regex(/^-?\d+(\.\d+)?$/);
const text = z.string().nullable().optional().transform((value) => value ?? "");

export const RECEIVABLE_STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
export const receivableStatusSchema = z.enum(RECEIVABLE_STATUSES);
export type ReceivableStatus = z.infer<typeof receivableStatusSchema>;
export const paymentMethodSchema = z.enum(["BANK_TRANSFER", "CASH", "CARD", "OTHER"]);

const party = z.object({ id: z.string(), code: z.string(), name: z.string() });

/** `GET /receivable/options` */
export const receivableOptionsSchema = z.object({
  customers: z.array(party.extend({ active: z.boolean().optional() })),
  companyCurrency: z.string().nullable(),
  requireApproval: z.boolean(),
  numbering: z.object({ configured: z.boolean() }),
  // company-bank-accounts SA-CBA-06 (revision 2: free-text bank, no code; an older server's `bankCode` is dropped):
  // active Company Profile accounts in order; [] from an older server.
  bankAccounts: z.array(z.object({ id: z.string(), bankName: z.string(), accountDetails: z.string() })).optional().default([]),
});
export type ReceivableOptions = z.infer<typeof receivableOptionsSchema>;

export const nextNumberSchema = z.object({ docNo: z.string() });

/** `GET /receivable/outstanding` rows. */
export const outstandingRowSchema = z.object({
  saleId: z.string(),
  docNo: z.string(),
  docDate: z.string(),
  dueDate: text,
  ref: text,
  currency: z.string(),
  rate: money,
  grandTotalDoc: money,
  outstandingDoc: money,
  grandTotal: money,
  outstanding: money,
});
export type ReceivableOutstandingRow = z.infer<typeof outstandingRowSchema>;
export const outstandingPageSchema = z.object({ items: z.array(outstandingRowSchema), nextCursor: z.string().nullable(), total: z.number().int() });

/** `GET /receivable` rows. */
export const listItemSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  docDate: z.string(),
  customerName: text,
  currency: z.string(),
  grandTotal: money,
  lineCount: z.number().int(),
  status: receivableStatusSchema,
  reviewAction: z.enum(["REVISE", "REJECT"]).nullable(),
  reviewNote: z.string().nullable(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type ReceivableListItem = z.infer<typeof listItemSchema>;
export const listPageSchema = z.object({ items: z.array(listItemSchema), nextCursor: z.string().nullable(), total: z.number().int().optional() });

const lineSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  saleId: z.string(),
  receivedAmount: money,
  remark: text,
  receivedAmountDoc: money,
  sale: z.object({
    id: z.string(),
    docNo: z.string(),
    docDate: z.string(),
    dueDate: text,
    currency: z.string(),
    rate: money,
    grandTotalDoc: money,
    outstandingNow: money,
  }),
});

const paymentSchema = z.object({
  id: z.string(),
  position: z.number().int(),
  method: paymentMethodSchema,
  amount: money,
  bankName: z.string().nullable(),
  // company-bank-accounts: null on legacy free-text rows.
  bankAccountId: z.string().nullable().optional().transform((value) => value ?? null),
  bankAccountDetails: z.string().nullable().optional().transform((value) => value ?? null),
  paidAt: z.string().nullable(),
  note: text,
  slip: z.object({ fileId: z.string(), contentType: z.enum(["image/jpeg", "image/png"]), sizeBytes: z.number().int(), url: z.string() }).nullable(),
});

const flowSchema = z.object({
  status: receivableStatusSchema,
  autoApproved: z.boolean(),
  revisionCount: z.number().int(),
  canEdit: z.boolean(),
  canDelete: z.boolean(),
  canSubmit: z.boolean(),
  canRestore: z.boolean().optional(),
  usedBy: z.null().optional(),
  review: z.object({ action: z.enum(["REVISE", "REJECT"]), note: z.string(), at: z.string(), byName: z.string().nullable() }).nullable(),
});

/** `GET /receivable/{id}` */
export const receivableSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  version: z.number().int(),
  docDate: z.string(),
  customerId: z.string(),
  customer: party,
  currency: z.string(),
  ref: text,
  documentNote: text,
  grandTotal: money,
  lineCount: z.number().int(),
  flow: flowSchema,
  lines: z.array(lineSchema),
  payments: z.array(paymentSchema),
  submittedAt: z.string().nullable(),
  submittedByName: z.string().nullable(),
  approvedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  deletedBy: z.string().nullable(),
});
export type Receivable = z.infer<typeof receivableSchema>;

/** Create / update / submit / approve / review / delete results. */
export const writeResultSchema = z.object({
  id: z.string(),
  docNo: z.string().optional(),
  version: z.number().int(),
  status: receivableStatusSchema,
  grandTotal: money.optional(),
  submittedAt: z.string().optional(),
});
export type ReceivableWriteResult = z.infer<typeof writeResultSchema>;

export const slipIdSchema = z.object({ id: z.string() });

// ---------- inputs (contract `ReceivableInput`) ----------

export type ReceivableLineInput = { saleId: string; receivedAmount: string; remark: string };
export type ReceivablePaymentInput =
  // company-bank-accounts SA revision 1 (breaking): the chosen account; the server writes the `bankName` snapshot.
  | { method: "BANK_TRANSFER"; amount: string; bankAccountId: string; paidAt: string; slipFileId: string | null }
  | { method: "CASH"; amount: string }
  | { method: "CARD"; amount: string; note: string }
  | { method: "OTHER"; amount: string; note: string };
export type ReceivableInput = { docDate: string; customerId: string; ref: string; documentNote: string; lines: ReceivableLineInput[]; payments: ReceivablePaymentInput[] };

export type ReceivableOutstandingInput = {
  customerId: string;
  q?: string;
  from?: string;
  to?: string;
  sort?: "docDate" | "dueDate" | "docNo" | "grandTotal" | "outstanding";
  dir?: "asc" | "desc";
  receivableId?: string;
  limit?: number;
};
