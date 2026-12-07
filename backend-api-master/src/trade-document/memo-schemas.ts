import { z } from "zod";
import { Prisma } from "../generated/prisma/client";
import { lineAmount, lineGross } from "../quotation/quotation.calculate";
import { LINES_MAX, decimal, lineInputSchema, tradeDocumentFields, tradeDocumentRules } from "../quotation/quotation.schemas";
import { documentListFields } from "./document-engine";
import { refineDaybookList } from "../common/daybook";
import { DOC_STATUSES } from "../approval/approval.schemas";
import { lotKeySchema } from "./lot-key";

/**
 * Inputs of memo out and memo out return (both customer + shipping/invoice address since memo-out-return rev 4), ADR-0033:
 * the quotation trade-document fields and rules. Photos are not available on these documents yet, so a line
 * can't carry photo ids.
 */
const uuid = z.uuid();
// ADR-0048 (owner 2026-11-11): Reserve, Memo Out, Memo Return and Memo Out Return lines take up to 5 photos, as Quotation.
const memoLineSchema = lineInputSchema.extend({ photoIds: lineInputSchema.shape.photoIds });
const memoFields = { ...tradeDocumentFields, lines: z.array(memoLineSchema).min(1).max(LINES_MAX) };
const versioned = { id: uuid, expectedVersion: z.number().int().min(1) };

/**
 * memo-out SA revision 2 (SA-MO-12/13, owner 2026-10-31): a line may name a Memo Stock item (From Stock). Such a stock
 * line needs pcs or weight > 0 and a Sale Price > 0 (Q-MO-10/11), and an item appears once per document. The server
 * checks pending and copies the item fields on save. Since memo-out rev 3 every line needs `memoStockId` (no manual
 * lines); manual lines stored before it stay readable and cut nothing.
 */
// lot-based-stock (ADR-0055 D4): a new pick names its lot (`lotKey`, prefix M = Memo Stock, O = our stock); item ids stay
// accepted for lines already on the stored document (Q-LOT-09).
const memoOutLineSchema = memoLineSchema.extend({ memoStockId: uuid.nullish(), ownStockId: uuid.nullish(), lotKey: lotKeySchema.nullish() });
const memoOutFields = { ...memoFields, lines: z.array(memoOutLineSchema).min(1).max(LINES_MAX), customerId: uuid, shippingAddressId: uuid, invoiceAddressId: uuid };
type MemoOutValues = Omit<Parameters<typeof tradeDocumentRules>[0], "lines"> & { lines: z.output<typeof memoOutLineSchema>[] };
function memoOutRules(value: MemoOutValues, ctx: z.RefinementCtx) {
  tradeDocumentRules(value, ctx);
  const issue = (path: (string | number)[], code: string) => ctx.addIssue({ code: "custom", path, params: { code }, message: code });
  const seen = new Set<string>();
  value.lines.forEach((line, index) => {
    // memo-out rev 3 (owner 2026-10-31, Q-MOR-13): every row comes from From Stock; rows can't be keyed in by hand.
    // ADR-0052 D20: exactly one of Memo Stock (`memoStockId`) or our stock (`ownStockId`).
    if (line.memoStockId && line.ownStockId) return issue(["lines", index, "ownStockId"], "invalid");
    if (line.lotKey && (line.memoStockId || line.ownStockId)) return issue(["lines", index, "reference"], "invalid");
    const item = line.memoStockId ?? line.ownStockId ?? line.lotKey;
    if (!item) return issue(["lines", index, "memoStockId"], "required");
    const key = `${line.memoStockId ? "m" : line.ownStockId ? "o" : "l"}:${item}`;
    if (seen.has(key)) issue(["lines", index, line.memoStockId ? "memoStockId" : line.ownStockId ? "ownStockId" : "reference"], "duplicate");
    seen.add(key);
    if (line.pcs <= 0 && Number(line.weightCt) <= 0) issue(["lines", index, "pcs"], "required");
    if (Number(line.unitPrice) <= 0) issue(["lines", index, "unitPrice"], "required");
  });
}
export const createMemoOutSchema = z.object(memoOutFields).strict().superRefine(memoOutRules);
export const updateMemoOutSchema = z.object({ ...memoOutFields, ...versioned }).strict().superRefine(memoOutRules);
export type MemoOutInput = z.output<typeof createMemoOutSchema>;

/**
 * memo-out-return UI rev 3 (owner 2026-10-28): a line carries its Outstanding quantity; pcs / weightCt are the
 * Return quantity (the only part the user edits) and may not exceed it.
 */
const returnLineSchema = memoLineSchema.extend({ outstandingPcs: z.number().int().min(0).max(999_999), outstandingWeightCt: decimal(5, 3) });
/**
 * memo-out-return SA rev 2 (owner 2026-10-31, SA-MOR-11/13/16): the customer + Shipping / Invoice address of Memo Out,
 * and each line names the approved Memo Out From Stock line it brings back, once per document, with pcs or weight > 0.
 * The server copies the item fields, price and Outstanding from that line on save.
 */
const memoOutReturnLineSchema = returnLineSchema.extend({ memoOutLineId: uuid });
const memoOutReturnFields = { ...memoFields, lines: z.array(memoOutReturnLineSchema).min(1).max(LINES_MAX), customerId: uuid, shippingAddressId: uuid, invoiceAddressId: uuid };
type ReturnValues = Omit<Parameters<typeof tradeDocumentRules>[0], "lines"> & { lines: z.output<typeof returnLineSchema>[] };
function returnRules(value: ReturnValues, ctx: z.RefinementCtx) {
  tradeDocumentRules(value, ctx);
  value.lines.forEach((line, index) => {
    const issue = (field: string) => ctx.addIssue({ code: "custom", path: ["lines", index, field], params: { code: "exceeds_outstanding" }, message: "exceeds_outstanding" });
    if (line.pcs > line.outstandingPcs) issue("pcs");
    if (Number(line.weightCt) > Number(line.outstandingWeightCt)) issue("weightCt");
  });
}
function memoOutReturnRules(value: Omit<ReturnValues, "lines"> & { lines: z.output<typeof memoOutReturnLineSchema>[] }, ctx: z.RefinementCtx) {
  returnRules(value, ctx);
  const seen = new Set<string>();
  value.lines.forEach((line, index) => {
    const issue = (field: string, code: string) => ctx.addIssue({ code: "custom", path: ["lines", index, field], params: { code }, message: code });
    if (seen.has(line.memoOutLineId)) issue("memoOutLineId", "duplicate");
    seen.add(line.memoOutLineId);
    if (line.pcs <= 0 && Number(line.weightCt) <= 0) issue("pcs", "required");
  });
}
export const createMemoOutReturnSchema = z.object(memoOutReturnFields).strict().superRefine(memoOutReturnRules);
export const updateMemoOutReturnSchema = z.object({ ...memoOutReturnFields, ...versioned }).strict().superRefine(memoOutReturnRules);
export type MemoOutReturnInput = z.output<typeof createMemoOutReturnSchema>;

export const memoVersionedIdSchema = z.object(versioned).strict();
export const memoNextNumberSchema = z.object({ docDate: z.iso.date() }).strict();

/**
 * memo-receive SA rev 1 / ADR-0034: the vendor fields of memo out return, lines without stone code id and location
 * (SA-MR-07). A line may carry the `id` of a saved line so it keeps its Stock ID (SA-MR-04). SA rev 2 (SA-MR-17): up to
 * 5 distinct photo ids per line in order, the quotation rule (the first is the main photo). Server discount bounds
 * (SA-MR-09): line % ≤ 100 (shared rule), line amount discount ≤ the line gross, document amount discount ≤ subtotal.
 */
const receiveLineSchema = memoLineSchema.omit({ stoneCodeId: true, location: true }).extend({ id: uuid.optional(), photoIds: lineInputSchema.shape.photoIds });
const memoReceiveFields = { ...memoFields, lines: z.array(receiveLineSchema).min(1).max(LINES_MAX), vendorId: uuid, addressId: uuid };
type ReceiveValues = z.output<z.ZodObject<typeof memoReceiveFields>>;
/**
 * SA-MR-09 discount bounds (also Purchase Order SA-PO-07): a line amount discount ≤ the line gross and a document
 * amount discount ≤ the subtotal, so totals are never negative.
 */
export function discountBoundRules(value: Pick<ReceiveValues, "lines" | "discount">, ctx: z.RefinementCtx) {
  const issue = (path: (string | number)[], code: string) => ctx.addIssue({ code: "custom", path, params: { code }, message: code });
  value.lines.forEach((line, index) => {
    if (line.discount.type === "AMOUNT" && new Prisma.Decimal(line.discount.value).greaterThan(lineGross(line))) issue(["lines", index, "discount", "value"], "exceeds_gross");
  });
  if (value.discount.type === "AMOUNT") {
    const subtotal = value.lines.reduce((total, line) => total.plus(lineAmount(line)), new Prisma.Decimal(0));
    if (new Prisma.Decimal(value.discount.value).greaterThan(subtotal)) issue(["discount", "value"], "exceeds_subtotal");
  }
}
function receiveRules(value: ReceiveValues, ctx: z.RefinementCtx) {
  tradeDocumentRules(value as unknown as Parameters<typeof tradeDocumentRules>[0], ctx);
  discountBoundRules(value, ctx);
  const issue = (path: (string | number)[], code: string) => ctx.addIssue({ code: "custom", path, params: { code }, message: code });
  const ids = value.lines.flatMap((line) => (line.id ? [line.id] : []));
  if (new Set(ids).size !== ids.length) {
    const seen = new Set<string>();
    value.lines.forEach((line, index) => {
      if (!line.id) return;
      if (seen.has(line.id)) issue(["lines", index, "id"], "duplicate");
      seen.add(line.id);
    });
  }
}
export const createMemoReceiveSchema = z.object({ ...memoReceiveFields, lines: z.array(receiveLineSchema.omit({ id: true }).strict()).min(1).max(LINES_MAX) })
  .strict().superRefine((value, ctx) => receiveRules(value, ctx));
export const updateMemoReceiveSchema = z.object({ ...memoReceiveFields, ...versioned }).strict().superRefine(receiveRules);
export type MemoReceiveInput = z.output<typeof updateMemoReceiveSchema> extends infer U ? Omit<U, "id" | "expectedVersion"> : never;
export type MemoReceiveLineInput = z.output<typeof receiveLineSchema>;

/** List status filter (ADR-0046 D2 + ADR-0050 DRAFT): every status the approval documents can hold. */
export const MEMO_RECEIVE_STATUSES = DOC_STATUSES;
export type MemoReceiveStatus = (typeof MEMO_RECEIVE_STATUSES)[number];
/** daybook-filters SA-DBK-03/07: `statuses` / `sort` from `documentListFields`; range ≤ 366 days; `status` + `statuses` → conflict. */
export const memoReceiveListSchema = z.object({ ...documentListFields, status: z.enum(MEMO_RECEIVE_STATUSES).optional() }).strict().superRefine(refineDaybookList);
export type MemoReceiveListInput = z.output<typeof memoReceiveListSchema>;

/**
 * Memo return (memo-return SA rev 2, owner 2026-10-29): each line names the Memo Stock item it sends back. The server
 * copies the item fields, price and Outstanding (= pending) from that item on save; the user keys in only the Return
 * pcs / weightCt (≤ Outstanding) and the item note. Pending is reduced when the memo return is approved (Q-MR-15).
 */
// lot-based-stock (ADR-0055 D4): a Memo Stock lot (`lotKey`, prefix M) or, for a line already stored, its item.
const memoReturnLineSchema = returnLineSchema.extend({ memoStockId: uuid.nullish(), lotKey: lotKeySchema.nullish() });
const memoReturnFields = { ...memoFields, lines: z.array(memoReturnLineSchema).min(1).max(LINES_MAX), vendorId: uuid, addressId: uuid };
function memoReturnRules(value: Omit<ReturnValues, "lines"> & { lines: z.output<typeof memoReturnLineSchema>[] }, ctx: z.RefinementCtx) {
  returnRules(value, ctx);
  const seen = new Set<string>();
  value.lines.forEach((line, index) => {
    const issue = (field: string, code: string) => ctx.addIssue({ code: "custom", path: ["lines", index, field], params: { code }, message: code });
    if (line.memoStockId && line.lotKey) return issue("reference", "invalid");
    if (line.lotKey && !line.lotKey.startsWith("M")) return issue("reference", "invalid");
    const key = line.memoStockId ?? line.lotKey;
    if (!key) return issue("memoStockId", "required");
    if (seen.has(key)) issue(line.memoStockId ? "memoStockId" : "reference", "duplicate");
    seen.add(key);
  });
}
export const createMemoReturnSchema = z.object(memoReturnFields).strict().superRefine(memoReturnRules);
export const updateMemoReturnSchema = z.object({ ...memoReturnFields, ...versioned }).strict().superRefine(memoReturnRules);
export type MemoReturnInput = z.output<typeof createMemoReturnSchema>;
/** Memo return and memo out (SA-MO-11) statuses are the memo receive ones: PENDING_APPROVAL → APPROVED. */
export const memoReturnListSchema = memoReceiveListSchema;
export const memoOutListSchema = memoReceiveListSchema;
/** Reserve (reserve SA rev 1, SA-RS-04/06): the Memo Out revision 2 input — customer, addresses, From Stock lines. */
export const createReserveSchema = createMemoOutSchema;
export const updateReserveSchema = updateMemoOutSchema;
export const reserveListSchema = memoReceiveListSchema;

/** Date-range rule shared by the outstanding picker input: from ≤ to, range ≤ 366 days. */
const DAY_MS = 86_400_000;
function dateRange(value: { from?: string; to?: string }, ctx: z.RefinementCtx) {
  if (value.from && value.to) {
    const days = (Date.parse(value.to) - Date.parse(value.from)) / DAY_MS;
    if (days < 0) ctx.addIssue({ code: "custom", path: ["to"], params: { code: "before_from" }, message: "before_from" });
    else if (days > 366) ctx.addIssue({ code: "custom", path: ["to"], params: { code: "range_too_long" }, message: "range_too_long" });
  }
}
/**
 * memoOutReturn.outstanding (SA-MOR-15): a customer's approved Memo Out From Stock lines not fully returned, in one
 * currency, for the Memo Out Return "Memo Outstanding" dialog. `from` / `to` filter the Memo Out Doc Date (≤ 366 days);
 * `excludeReturnId` leaves out the lines already in the return being edited.
 */
export const memoOutOutstandingSchema = z.object({
  customerId: uuid,
  currency: z.string().regex(/^[A-Z]{3}$/),
  q: z.string().trim().max(100).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  excludeReturnId: uuid.optional(),
  cursor: z.string().max(200).nullish(),
  direction: z.enum(["forward", "backward"]).optional(),
  limit: z.number().int().min(1).max(50).default(50),
}).strict().superRefine(dateRange);
export type MemoOutOutstandingInput = z.output<typeof memoOutOutstandingSchema>;
