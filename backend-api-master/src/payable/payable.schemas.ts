import { z } from "zod";
import { balanceOf } from "./payable.amounts";
import { daybookCountsSchema, daybookListFields, refineDaybookRange } from "../common/daybook";

/**
 * payable SA rev 2 api-contract "Input rules" (SA-PA-06/07/13/15): strict objects; money strings with ≤ 2 decimals
 * (company currency); 1–50 lines with distinct purchases; 1–4 payments, each method at most once, with per-method
 * fields (a field of another method → `not_allowed`); the balance rule (Σ payments = Σ lines → else `payments` /
 * `short` | `over` with `params.difference`) runs here, before any database read. No `currency` input.
 */
export const LINES_MAX = 50;
export const PAYMENTS_MAX = 4;
export const PAGE_MAX = 50;
export const RANGE_DAYS_MAX = 366;
export const PAYMENT_METHODS = ["BANK_TRANSFER", "CASH", "CARD", "OTHER"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYABLE_STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
export type PayableStatus = (typeof PAYABLE_STATUSES)[number];

export const MONEY = /^\d{1,16}(\.\d{1,2})?$/;
const money = z.string().regex(MONEY);
const custom = (ctx: z.RefinementCtx, path: (string | number)[], code: string, params?: Record<string, string>) =>
  ctx.addIssue({ code: "custom", path, message: code, params: { code, ...(params ? { params } : {}) } });

const lineSchema = z.object({
  purchaseId: z.uuid(),
  paidAmount: money,
  remark: z.string().max(250).default(""),
}).strict();

/**
 * One object for every method (so a field of another method is reported as `not_allowed`, not as an unknown key).
 * company-bank-accounts SA-CBA-07 (breaking): BANK_TRANSFER takes `bankAccountId` (a Company Profile account); the client
 * never sends the bank label any more, so `bankName` is `not_allowed` for every method (the server writes the snapshot).
 */
const paymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  amount: money,
  bankAccountId: z.string().optional(),
  bankName: z.unknown().optional(),
  paidAt: z.string().optional(),
  slipFileId: z.uuid().nullable().optional(),
  note: z.string().optional(),
}).strict();

const FIELDS: Record<PaymentMethod, readonly string[]> = {
  BANK_TRANSFER: ["bankAccountId", "paidAt", "slipFileId"],
  CASH: [],
  CARD: ["note"],
  OTHER: ["note"],
};
const OPTIONAL_FIELDS = ["bankAccountId", "bankName", "paidAt", "slipFileId", "note"] as const;
const isoWithOffset = z.iso.datetime({ offset: true });
const uuid = z.uuid();

export type PayablePaymentInput =
  | { method: "BANK_TRANSFER"; amount: string; bankAccountId: string; paidAt: string; slipFileId: string | null }
  | { method: "CASH"; amount: string }
  | { method: "CARD"; amount: string; note: string }
  | { method: "OTHER"; amount: string; note: string };

export const payableInputFields = {
  docDate: z.iso.date(),
  vendorId: z.uuid(),
  ref: z.string().max(100).default(""),
  documentNote: z.string().max(500).default(""),
  // Bounded by the 256 KB JSON body; the 50 / 4 limits are reported as `too_many` by the refinement.
  lines: z.array(lineSchema),
  payments: z.array(paymentSchema),
};

type RawInput = { lines: z.output<typeof lineSchema>[]; payments: z.output<typeof paymentSchema>[] };

/** Line / payment / balance rules shared by create and update (issues only; the transform shapes the payments). */
function refineDocument(value: RawInput, ctx: z.RefinementCtx) {
  if (value.lines.length === 0) custom(ctx, ["lines"], "required");
  if (value.lines.length > LINES_MAX) return custom(ctx, ["lines"], "too_many");
  if (value.payments.length > PAYMENTS_MAX) return custom(ctx, ["payments"], "too_many");
  const seenPurchases = new Set<string>();
  value.lines.forEach((line, index) => {
    if (seenPurchases.has(line.purchaseId)) custom(ctx, ["lines", index, "purchaseId"], "duplicate");
    seenPurchases.add(line.purchaseId);
    if (Number(line.paidAmount) <= 0) custom(ctx, ["lines", index, "paidAmount"], "required");
  });
  if (value.payments.length === 0) custom(ctx, ["payments"], "required");
  const seenMethods = new Set<string>();
  value.payments.forEach((payment, index) => {
    if (seenMethods.has(payment.method)) custom(ctx, ["payments", index, "method"], "duplicate");
    seenMethods.add(payment.method);
    if (Number(payment.amount) <= 0) custom(ctx, ["payments", index, "amount"], "required");
    const allowed = FIELDS[payment.method];
    for (const field of OPTIONAL_FIELDS) {
      if (payment[field] !== undefined && !allowed.includes(field)) custom(ctx, ["payments", index, field], "not_allowed");
    }
    if (payment.method === "BANK_TRANSFER") {
      const account = payment.bankAccountId ?? "";
      if (account === "") custom(ctx, ["payments", index, "bankAccountId"], "required");
      else if (!uuid.safeParse(account).success) custom(ctx, ["payments", index, "bankAccountId"], "invalid");
      if (!payment.paidAt) custom(ctx, ["payments", index, "paidAt"], "required");
      else if (!isoWithOffset.safeParse(payment.paidAt).success) custom(ctx, ["payments", index, "paidAt"], "invalid");
    }
    if (payment.method === "CARD" && (payment.note ?? "").length > 200) custom(ctx, ["payments", index, "note"], "too_long");
    if (payment.method === "OTHER") {
      const note = payment.note?.trim() ?? "";
      if (note === "") custom(ctx, ["payments", index, "note"], "required");
      else if (note.length > 200) custom(ctx, ["payments", index, "note"], "too_long");
    }
  });
  if (value.lines.length > 0 && value.payments.length > 0) {
    const balance = balanceOf(value.lines.map((line) => line.paidAmount), value.payments.map((payment) => payment.amount));
    if (balance) custom(ctx, ["payments"], balance.code, { difference: balance.difference });
  }
}

function shapePayment(payment: z.output<typeof paymentSchema>): PayablePaymentInput {
  switch (payment.method) {
    case "BANK_TRANSFER": return { method: "BANK_TRANSFER", amount: payment.amount, bankAccountId: (payment.bankAccountId ?? "").toLowerCase(), paidAt: payment.paidAt ?? "", slipFileId: payment.slipFileId ?? null };
    case "CASH": return { method: "CASH", amount: payment.amount };
    case "CARD": return { method: "CARD", amount: payment.amount, note: payment.note ?? "" };
    case "OTHER": return { method: "OTHER", amount: payment.amount, note: (payment.note ?? "").trim() };
  }
}

function shape<T extends RawInput>(value: T) {
  return { ...value, payments: value.payments.map(shapePayment) };
}

export const createPayableSchema = z.object(payableInputFields).strict().superRefine(refineDocument).transform(shape);
export const updatePayableSchema = z.object({ id: z.uuid(), expectedVersion: z.number().int().min(1), ...payableInputFields }).strict()
  .superRefine(refineDocument).transform(shape);

export type PayableInput = z.output<typeof createPayableSchema>;
export type UpdatePayableInput = z.output<typeof updatePayableSchema>;

export const payableVersionedIdSchema = z.object({ id: z.uuid(), expectedVersion: z.number().int().min(1) }).strict();
export const payableIdSchema = z.object({ id: z.uuid() }).strict();
export const payableNextNumberSchema = z.object({ docDate: z.iso.date() }).strict();
export const payableOptionsSchema = z.object({ vendorId: z.uuid().optional() }).strict();

/** `from` ≤ `to` (`to` / `before_from`), ≤ 366 days (`range_too_long`): the shared Daybook rule (daybook-filters SA-DBK-07). */
const refineRange = refineDaybookRange;

const pageFields = {
  cursor: z.string().max(300).nullish(),
  /** Sent by tRPC useInfiniteQuery; ignored. */
  direction: z.enum(["forward", "backward"]).optional(),
  limit: z.number().int().min(1).max(PAGE_MAX).default(PAGE_MAX),
};

export const payableListSchema = z.object({
  q: z.string().trim().max(100).optional(),
  vendorId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  deleted: z.boolean().default(false),
  ...pageFields,
  /** daybook-filters SA-DBK-03/04: status chips and newest / oldest (payable has no legacy single `status`). */
  ...daybookListFields(PAYABLE_STATUSES),
}).strict().superRefine(refineRange);
export type PayableListInput = z.output<typeof payableListSchema>;
/** daybook-filters SA-DBK-09: `payable.daybookCounts` (party = `vendorId`). */
export const payableDaybookCountsSchema = daybookCountsSchema("vendorId");
export type PayableDaybookCountsInput = z.output<typeof payableDaybookCountsSchema>;

export const OUTSTANDING_SORTS = ["docDate", "dueDate", "docNo", "grandTotal", "outstanding"] as const;
export type OutstandingSort = (typeof OUTSTANDING_SORTS)[number];

export const payableOutstandingSchema = z.object({
  vendorId: z.uuid(),
  q: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sort: z.enum(OUTSTANDING_SORTS).default("docDate"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  payableId: z.uuid().nullish(),
  ...pageFields,
}).strict().superRefine(refineRange);
export type PayableOutstandingInput = z.output<typeof payableOutstandingSchema>;
