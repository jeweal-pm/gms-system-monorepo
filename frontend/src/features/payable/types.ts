/**
 * payable SA revision 2 contract types (document/apps/backend/master/payable/api-contract.md, approved 2026-12-01).
 * Money travels as decimal strings (≤ 2 dp); every amount is in the company currency unless its name ends in `Doc`.
 */

import type { PaymentBankAccountOption } from "@/features/company-profile/bank-accounts";

export type Money = string;
export type Rate = string;
export type PaymentMethod = "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER";
export type PayableStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";

export type PayableLineInput = { purchaseId: string; paidAmount: Money; remark: string };
export type PayablePaymentInput =
  // company-bank-accounts SA revision 1 (SA-CBA-07, breaking): the chosen Company Profile account; the server writes `bankName`.
  | { method: "BANK_TRANSFER"; amount: Money; bankAccountId: string; paidAt: string; slipFileId: string | null }
  | { method: "CASH"; amount: Money }
  | { method: "CARD"; amount: Money; note: string }
  | { method: "OTHER"; amount: Money; note: string };
export type PayableInput = {
  docDate: string;
  vendorId: string;
  ref: string;
  documentNote: string;
  lines: PayableLineInput[];
  payments: PayablePaymentInput[];
};

export type PayableLine = PayableLineInput & {
  id: string;
  position: number;
  paidAmountDoc: Money;
  purchase: { id: string; docNo: string; docDate: string; dueDate: string; currency: string; rate: Rate; grandTotalDoc: Money; outstandingNow: Money };
};
export type PayableSlip = { fileId: string; contentType: "image/jpeg" | "image/png"; sizeBytes: number; url: string };
export type PayablePayment = {
  id: string;
  position: number;
  method: PaymentMethod;
  amount: Money;
  bankName: string | null;
  /** company-bank-accounts: null on legacy free-text rows. */
  bankAccountId: string | null;
  bankAccountDetails: string | null;
  paidAt: string | null;
  note: string;
  slip: PayableSlip | null;
};
export type PayableReview = { action: "REVISE" | "REJECT"; note: string; at: string; byName: string | null };
export type PayableFlow = {
  /** A `PayableStatus`; the router types it as string. */
  status: PayableStatus | (string & {});
  autoApproved: boolean;
  revisionCount: number;
  canEdit: boolean;
  canDelete: boolean;
  canSubmit: boolean;
  usedBy: null;
  review: PayableReview | null;
};
export type Payable = Omit<PayableInput, "lines" | "payments"> & {
  id: string;
  docNo: string;
  version: number;
  currency: string;
  vendor: { id: string; code: string; name: string };
  grandTotal: Money;
  lineCount: number;
  flow: PayableFlow;
  lines: PayableLine[];
  payments: PayablePayment[];
  submittedAt: string | null;
  submittedByName: string | null;
  approvedAt: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  deletedAt: string | null;
  deletedBy: string | null;
};

export type PayableOptions = {
  vendors: { id: string; code: string; name: string }[];
  /** null until Company Profile has a currency. */
  companyCurrency: string | null;
  requireApproval: boolean;
  numbering: { configured: boolean };
  /** company-bank-accounts SA-CBA-06: active Company Profile accounts in order (≤ 20). */
  bankAccounts: PaymentBankAccountOption[];
};

export type PayableListItem = {
  id: string;
  docNo: string;
  docDate: string;
  vendorName: string;
  currency: string;
  grandTotal: Money;
  lineCount: number;
  status: PayableStatus;
  reviewAction: "REVISE" | "REJECT" | null;
  reviewNote: string | null;
  updatedAt: string;
  deletedAt: string | null;
};
export type PayableListInput = { q?: string; vendorId?: string; from?: string; to?: string; deleted?: boolean; cursor?: string | null; limit?: number };
export type PayablePage<T> = { items: T[]; nextCursor: string | null; total: number };

export type OutstandingSort = "docDate" | "dueDate" | "docNo" | "grandTotal" | "outstanding";
export type PayableOutstandingInput = {
  vendorId: string;
  q?: string;
  from?: string;
  to?: string;
  sort?: OutstandingSort;
  dir?: "asc" | "desc";
  payableId?: string | null;
  cursor?: string | null;
  limit?: number;
};
export type PayableOutstandingRow = {
  purchaseId: string;
  docNo: string;
  docDate: string;
  dueDate: string;
  ref: string;
  currency: string;
  rate: Rate;
  grandTotalDoc: Money;
  outstandingDoc: Money;
  grandTotal: Money;
  outstanding: Money;
};

export type PayableWriteResult = { id: string; docNo?: string; version: number; status: PayableStatus; grandTotal: Money; autoApproved?: boolean };
