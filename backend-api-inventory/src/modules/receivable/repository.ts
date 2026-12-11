import { uuidV7 } from "@gms/storage";
import { AppError, validationError, type FieldError } from "../../platform/errors";
import { Prisma, type Tx } from "../../platform/db";
import type { Logger } from "../../platform/logger";
import { counterDeltas, Dec, lineRate, settleLine, type CounterDeltas, type LineAmount } from "./amounts";
import type { ReceivablePaymentInput } from "./schemas";

/**
 * Receivable data access (receivable SA rev 1 architecture.md "Transaction boundaries", ADR-0062 D5): numbering (Sale
 * pattern: master Document Setup row + local running number under an advisory lock), the header lock, the Sale row lock
 * `FOR NO KEY UPDATE` in id order, the per-line reference / settle checks, set-based child writes and one
 * `UPDATE … FROM (VALUES …)` per Sale counter. Every helper is a bounded number of statements whatever the line count.
 */
export const RECEIVABLE_SLIP_SOURCE = "receivable.slip";
export const SLIP_ROUTE = "/api/inventory/v1/receivable/slips";
export const DOC_NO_MAX = 40;

const money = (value: Dec) => value.toFixed(2);
const dec = (value: string | number | Dec) => new Dec(value);

// ---------- errors (error-handling.md, SA-RC-19) ----------

export const receivableErrors = {
  notFound: () => new AppError(404, "RECEIVABLE_NOT_FOUND"),
  deleted: () => new AppError(409, "RECEIVABLE_DELETED"),
  statusInvalid: (status: string) => new AppError(409, "RECEIVABLE_STATUS_INVALID", { status }),
  changed: (currentVersion?: number) => new AppError(409, "RECEIVABLE_CHANGED", currentVersion === undefined ? undefined : { currentVersion }),
  approvalOff: () => new AppError(409, "RECEIVABLE_APPROVAL_OFF"),
  reviseLimit: () => new AppError(409, "RECEIVABLE_REVISE_LIMIT"),
  referenceInvalid: (fieldErrors: FieldError[]) => new AppError(422, "RECEIVABLE_REFERENCE_INVALID", { fieldErrors: fieldErrors.slice(0, 50) }),
  exceedsOutstanding: (fieldErrors: FieldError[]) => new AppError(409, "RECEIVABLE_EXCEEDS_OUTSTANDING", { fieldErrors: fieldErrors.slice(0, 50) }),
  slipInvalid: (fieldErrors: FieldError[]) => new AppError(400, "RECEIVABLE_SLIP_INVALID", { fieldErrors: fieldErrors.slice(0, 50) }),
};

// ---------- numbering (SA-RC-16) ----------

/** Running number per numbering row: max + 1 under a transaction advisory lock (Sale pattern, ADR-0052 D10). */
export async function nextRunningNo(tx: { $queryRaw: Tx["$queryRaw"] }, numbering: { id: string; startNo: number } | null, lock: boolean): Promise<number> {
  const key = `inventory.receivable.numbering:${numbering?.id ?? "plain"}`;
  if (lock) await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;
  const rows = numbering
    ? await tx.$queryRaw<{ max: number | null }[]>`SELECT max("running_no") AS "max" FROM "inventory"."receivable" WHERE "numbering_id" = ${numbering.id}::uuid`
    : await tx.$queryRaw<{ max: number | null }[]>`SELECT max("running_no") AS "max" FROM "inventory"."receivable" WHERE "numbering_id" IS NULL`;
  const max = rows[0]?.max ?? null;
  if (!numbering) return (max ?? 0) + 1;
  return max === null ? numbering.startNo : Math.max(max + 1, numbering.startNo);
}

// ---------- header ----------

export type HeaderLock = {
  id: string; doc_no: string; status: string; version: number; auto_approved: boolean; revision_count: number; deleted_at: Date | null;
  customer_id: string; customer_name_snapshot: string; currency_code: string; grand_total: string; created_by: string;
};

/** Editable / deletable (ADR-0050 rule 2): DRAFT, REVISION_REQUESTED, or auto-approved APPROVED. */
export const isEditableStatus = (row: { status: string; auto_approved: boolean }) =>
  row.status === "DRAFT" || row.status === "REVISION_REQUESTED" || (row.status === "APPROVED" && row.auto_approved);

/**
 * Locks the receivable header FOR UPDATE (one statement) and explains a refusal in the documented order: missing →
 * `_NOT_FOUND`, deleted → `_DELETED`, status (or revise limit) → `_STATUS_INVALID` / `_REVISE_LIMIT`, stale version → `_CHANGED`.
 */
export async function lockHeader(tx: Tx, id: string, expectedVersion: number, refuse: (row: HeaderLock) => "status" | "reviseLimit" | null): Promise<HeaderLock> {
  const [row] = await tx.$queryRaw<HeaderLock[]>`
    SELECT "id", "doc_no", "status", "version", "auto_approved", "revision_count"::int AS "revision_count", "deleted_at", "customer_id", "customer_name_snapshot",
      "currency_code", "grand_total"::text AS "grand_total", "created_by"
    FROM "inventory"."receivable" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (!row) throw receivableErrors.notFound();
  if (row.deleted_at) throw receivableErrors.deleted();
  const refusal = refuse(row);
  if (refusal === "status") throw receivableErrors.statusInvalid(row.status);
  if (refusal === "reviseLimit") throw receivableErrors.reviseLimit();
  if (row.version !== expectedVersion) throw receivableErrors.changed(row.version);
  return row;
}

// ---------- Sale rows ----------

/** A locked Sale row (decimals as text). */
export type SaleRow = {
  id: string; doc_no: string; status: string; provisional: boolean; sync_state: string; customer_id: string; currency_code: string;
  exchange_rate: string | null; grand_total: string; received_amount: string; receivable_reserved_amount: string; deleted_at: Date | null;
};

/**
 * `SELECT … FOR NO KEY UPDATE` of the referenced Sales in id order (ADR-0062 D5), one statement. NO KEY: the counter update
 * touches no key, so it never blocks the key-share locks of `receivable_line_sale_id_fkey` / `sale_line` inserts.
 */
export async function lockSales(tx: Tx, ids: readonly string[]): Promise<Map<string, SaleRow>> {
  const unique = [...new Set(ids)].sort();
  if (unique.length === 0) return new Map();
  const rows = await tx.$queryRaw<SaleRow[]>`
    SELECT "id", "doc_no", "status", "provisional", "sync_state", "customer_id", "currency_code", "exchange_rate"::text AS "exchange_rate",
      "grand_total"::text AS "grand_total", "received_amount"::text AS "received_amount", "receivable_reserved_amount"::text AS "receivable_reserved_amount", "deleted_at"
    FROM "inventory"."sale" WHERE "id" = ANY(${unique}::uuid[]) ORDER BY "id" FOR NO KEY UPDATE`;
  return new Map(rows.map((row) => [row.id, row]));
}

/** SA-RC-04 reference code of a Sale for a receivable of `customerId`, or null when it may be received. */
export function referenceCode(sale: SaleRow | undefined, customerId: string): string | null {
  if (!sale || sale.provisional) return "not_found";
  if (sale.deleted_at) return "deleted";
  if (sale.status !== "APPROVED") return "not_approved";
  if (sale.customer_id !== customerId) return "other_customer";
  if (sale.sync_state !== "IDLE") return "sync_pending";
  return null;
}

/** A computed line ready to be stored. */
export type ComputedLine = { saleId: string; docNo: string; currency: string; rate: Dec; receivedAmount: Dec; receivedAmountDoc: Dec; remark: string };

/**
 * SA-RC-06 under the Sale locks: references (every failing line → `RECEIVABLE_REFERENCE_INVALID lines.N.saleId` with the
 * SA-RC-04 code, or `rate_missing`), then amounts (every line above its outstanding → `RECEIVABLE_EXCEEDS_OUTSTANDING`
 * `lines.N.receivedAmount {outstanding}`; a doc amount of 0.00 → `VALIDATION_ERROR too_small`). `own` = what this
 * receivable currently holds per Sale (added back to the outstanding).
 */
export function computeLines(
  input: readonly { saleId: string; receivedAmount: string; remark: string }[],
  locked: ReadonlyMap<string, SaleRow>,
  customerId: string,
  receivableCurrency: string,
  own: ReadonlyMap<string, Dec>,
): ComputedLine[] {
  const references: FieldError[] = [];
  const prepared = input.map((line, index) => {
    const sale = locked.get(line.saleId);
    const code = referenceCode(sale, customerId);
    if (code) {
      references.push({ path: `lines.${index}.saleId`, code });
      return null;
    }
    const rate = lineRate(sale!.currency_code, receivableCurrency, sale!.exchange_rate === null ? null : dec(sale!.exchange_rate));
    if (rate === null) {
      references.push({ path: `lines.${index}.saleId`, code: "rate_missing" });
      return null;
    }
    return { line, sale: sale!, rate };
  });
  if (references.length > 0) throw receivableErrors.referenceInvalid(references);
  const exceeds: FieldError[] = [];
  const tooSmall: FieldError[] = [];
  const lines: ComputedLine[] = [];
  prepared.forEach((entry, index) => {
    const { line, sale, rate } = entry!;
    const availDoc = dec(sale.grand_total).minus(sale.received_amount).minus(sale.receivable_reserved_amount).plus(own.get(sale.id) ?? 0);
    const received = dec(line.receivedAmount);
    const settled = settleLine(received, rate, availDoc);
    if (!settled.ok) {
      if (settled.code === "exceeds_outstanding") exceeds.push({ path: `lines.${index}.receivedAmount`, code: "exceeds_outstanding", params: { outstanding: money(settled.outstanding) } });
      else tooSmall.push({ path: `lines.${index}.receivedAmount`, code: "too_small" });
      return;
    }
    lines.push({ saleId: sale.id, docNo: sale.doc_no, currency: sale.currency_code, rate, receivedAmount: received, receivedAmountDoc: settled.receivedAmountDoc, remark: line.remark });
  });
  if (exceeds.length > 0) throw receivableErrors.exceedsOutstanding(exceeds);
  if (tooSmall.length > 0) throw validationError(tooSmall);
  return lines;
}

/**
 * One `UPDATE … FROM (VALUES …)` per counter. Before writing, the new values are checked against the locked rows (≥ 0 and
 * received + reserved ≤ grand total); a miss is a guard bug or drift → `RECEIVABLE_CHANGED` + log
 * `receivable.counter_mismatch` (never reaches the CHECK). `sale.version` / `updated_*` / `sync_state` are not touched.
 */
export async function applyDeltas(tx: Tx, deltas: CounterDeltas, locked: ReadonlyMap<string, SaleRow>, operation: string, logger: Logger) {
  const ids = new Set([...deltas.reserved.keys(), ...deltas.received.keys()]);
  for (const id of ids) {
    const sale = locked.get(id);
    if (!sale) throw new Error("applyDeltas: sale not locked");
    const reserved = dec(sale.receivable_reserved_amount).plus(deltas.reserved.get(id) ?? 0);
    const received = dec(sale.received_amount).plus(deltas.received.get(id) ?? 0);
    if (reserved.lt(0) || received.lt(0) || reserved.plus(received).gt(sale.grand_total)) {
      logger.error({ event: "receivable.counter_mismatch", operation, saleId: id });
      throw receivableErrors.changed();
    }
  }
  for (const [column, map] of [["receivable_reserved_amount", deltas.reserved], ["received_amount", deltas.received]] as const) {
    if (map.size === 0) continue;
    const values = [...map].map(([id, delta]) => Prisma.sql`(${id}::uuid, ${delta.toFixed(2)}::numeric)`);
    const target = Prisma.raw(`"${column}"`);
    await tx.$executeRaw(Prisma.sql`UPDATE "inventory"."sale" AS s SET ${target} = s.${target} + v.delta FROM (VALUES ${Prisma.join(values)}) AS v(id, delta) WHERE s."id" = v.id`);
  }
}

export { counterDeltas };

// ---------- children ----------

export type StoredLine = LineAmount & { id: string; receivedAmount: Dec; remark: string };

export async function storedLines(tx: Tx, receivableId: string): Promise<StoredLine[]> {
  const rows = await tx.$queryRaw<{ id: string; sale_id: string; received_amount: string; received_amount_doc: string; remark: string }[]>`
    SELECT "id", "sale_id", "received_amount"::text AS "received_amount", "received_amount_doc"::text AS "received_amount_doc", "remark"
    FROM "inventory"."receivable_line" WHERE "receivable_id" = ${receivableId}::uuid ORDER BY "position"`;
  return rows.map((row) => ({ id: row.id, saleId: row.sale_id, receivedAmount: dec(row.received_amount), receivedAmountDoc: dec(row.received_amount_doc), remark: row.remark }));
}

// ---------- company bank account reference (company-bank-accounts SA-CBA-07/08, ADR-0067 D5) ----------

/** The master account from `receivable/prepare` (`active: false` = soft-deleted there). */
export type PreparedBankAccount = { id: string; bankName: string; accountDetails: string; active: boolean };
/** The BANK_TRANSFER reference already stored on the receivable being updated. */
export type StoredBankReference = { bankAccountId: string | null; bankName: string | null; bankAccountDetails: string | null };
export type PaymentBankSnapshot = { bankAccountId: string; bankName: string; bankAccountDetails: string };

/** The (at most one, method unique) BANK_TRANSFER payment of an input, with its index. */
export function bankTransferOf(payments: readonly ReceivablePaymentInput[]) {
  const index = payments.findIndex((payment) => payment.method === "BANK_TRANSFER");
  return index < 0 ? null : { index, bankAccountId: (payments[index] as Extract<ReceivablePaymentInput, { method: "BANK_TRANSFER" }>).bankAccountId };
}

/**
 * SA-CBA-08 (UT-CBA-B06, same rule as master `resolveBankSnapshot`): an active account → a fresh snapshot (master label);
 * an inactive account equal to the id already stored on this receivable → the stored snapshot (kept, not refreshed);
 * missing, or inactive and not stored → null (`invalid_reference`).
 */
export function resolveBankSnapshot(account: PreparedBankAccount | null, stored: StoredBankReference | null): PaymentBankSnapshot | null {
  if (!account) return null;
  if (account.active) return { bankAccountId: account.id, bankName: account.bankName.slice(0, 100), bankAccountDetails: account.accountDetails };
  if (stored?.bankAccountId && stored.bankAccountId.toLowerCase() === account.id.toLowerCase() && stored.bankName !== null && stored.bankAccountDetails !== null) {
    return { bankAccountId: account.id, bankName: stored.bankName, bankAccountDetails: stored.bankAccountDetails };
  }
  return null;
}

/**
 * Inside the write transaction (after the header lock, before the payments are replaced): no query unless the prepared
 * account is inactive on an update (then one read of the stored BANK_TRANSFER payment). Refusal →
 * `RECEIVABLE_REFERENCE_INVALID` `payments.N.bankAccountId` / `invalid_reference`.
 */
export async function bankSnapshot(tx: Tx, payments: readonly ReceivablePaymentInput[], account: PreparedBankAccount | null, receivableId: string | null): Promise<PaymentBankSnapshot | null> {
  const transfer = bankTransferOf(payments);
  if (!transfer) return null;
  const matching = account && account.id.toLowerCase() === transfer.bankAccountId.toLowerCase() ? account : null;
  const stored = matching && !matching.active && receivableId
    ? await tx.receivable_payment.findFirst({ where: { receivable_id: receivableId, method: "BANK_TRANSFER" }, select: { bank_account_id: true, bank_name: true, bank_account_details: true } })
    : null;
  const snapshot = resolveBankSnapshot(matching, stored ? { bankAccountId: stored.bank_account_id, bankName: stored.bank_name, bankAccountDetails: stored.bank_account_details } : null);
  if (!snapshot) throw receivableErrors.referenceInvalid([{ path: `payments.${transfer.index}.bankAccountId`, code: "invalid_reference" }]);
  return snapshot;
}

/** Lines (one createMany) and payments (one createMany), positions in input order. */
export async function writeChildren(tx: Tx, receivableId: string, lines: readonly ComputedLine[], payments: readonly ReceivablePaymentInput[], bank: PaymentBankSnapshot | null) {
  await tx.receivable_line.createMany({
    data: lines.map((line, index) => ({
      id: uuidV7(), receivable_id: receivableId, position: index + 1, sale_id: line.saleId, sale_doc_no_snapshot: line.docNo.slice(0, 40), sale_currency_code: line.currency,
      exchange_rate: line.rate.toFixed(6), received_amount: money(line.receivedAmount), received_amount_doc: money(line.receivedAmountDoc), remark: line.remark,
    })),
  });
  await tx.receivable_payment.createMany({
    data: payments.map((payment, index) => ({
      id: uuidV7(), receivable_id: receivableId, position: index + 1, method: payment.method, amount: payment.amount,
      bank_name: payment.method === "BANK_TRANSFER" ? bank!.bankName : null,
      bank_account_id: payment.method === "BANK_TRANSFER" ? bank!.bankAccountId : null,
      bank_account_details: payment.method === "BANK_TRANSFER" ? bank!.bankAccountDetails : null,
      paid_at: payment.method === "BANK_TRANSFER" ? new Date(payment.paidAt) : null,
      note: payment.method === "CARD" || payment.method === "OTHER" ? payment.note : "",
      slip_file_id: payment.method === "BANK_TRANSFER" ? payment.slipFileId : null,
    })),
  });
}

/** Submit re-check: a line whose doc amount changed under the new outstanding (exact settle) is rewritten (one statement). */
export async function rewriteDocAmounts(tx: Tx, stored: readonly StoredLine[], computed: readonly ComputedLine[]) {
  const changed = stored.flatMap((line, index) => (computed[index] && !computed[index].receivedAmountDoc.eq(line.receivedAmountDoc) ? [{ id: line.id, doc: computed[index].receivedAmountDoc }] : []));
  if (changed.length === 0) return;
  const values = changed.map((line) => Prisma.sql`(${line.id}::uuid, ${money(line.doc)}::numeric)`);
  await tx.$executeRaw(Prisma.sql`UPDATE "inventory"."receivable_line" AS l SET "received_amount_doc" = v.doc FROM (VALUES ${Prisma.join(values)}) AS v(id, doc) WHERE l."id" = v.id`);
}

/**
 * SA-RC-17: each slip must be a ready `receivable.slip` file that is either already linked to THIS receivable or the
 * caller's own upload not linked to another payment → else `400 RECEIVABLE_SLIP_INVALID payments.N.slipFileId`. One query.
 */
export async function checkSlips(tx: Tx, payments: readonly { method: string; slipFileId?: string | null }[], receivableId: string | null, actorId: string) {
  const wanted = payments.flatMap((payment, index) => (payment.method === "BANK_TRANSFER" && payment.slipFileId ? [{ index, id: payment.slipFileId }] : []));
  if (wanted.length === 0) return;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT f."id" FROM "inventory"."stored_file" f
    WHERE f."id" = ANY(${wanted.map((slip) => slip.id)}::uuid[]) AND f."source_type" = ${RECEIVABLE_SLIP_SOURCE} AND f."status" = 'ready'
      AND (
        EXISTS (SELECT 1 FROM "inventory"."receivable_payment" p WHERE p."slip_file_id" = f."id" AND p."receivable_id" = ${receivableId}::uuid)
        OR (f."created_by" = ${actorId} AND NOT EXISTS (SELECT 1 FROM "inventory"."receivable_payment" p WHERE p."slip_file_id" = f."id"))
      )`;
  const ok = new Set(rows.map((row) => row.id));
  const errors: FieldError[] = wanted.filter((slip) => !ok.has(slip.id)).map((slip) => ({ path: `payments.${slip.index}.slipFileId`, code: "invalid_slip" }));
  if (errors.length > 0) throw receivableErrors.slipInvalid(errors);
}

// ---------- Sale "used" (SA-RC-14, amends ADR-0050 D4) ----------

/**
 * The first receivable (doc-no order) that references the Sale and is neither deleted nor REJECTED — drafts included — or
 * null. One statement on `receivable_line_sale_idx`. Called by the Sale module inside its tx0 after its guarded UPDATE.
 */
export async function saleReceivableUsedBy(client: { $queryRaw: Tx["$queryRaw"] }, saleId: string): Promise<string | null> {
  const rows = await client.$queryRaw<{ doc_no: string }[]>`
    SELECT r."doc_no" FROM "inventory"."receivable_line" l JOIN "inventory"."receivable" r ON r."id" = l."receivable_id"
    WHERE l."sale_id" = ${saleId}::uuid AND r."deleted_at" IS NULL AND r."status" <> 'REJECTED'
    ORDER BY r."doc_no" LIMIT 1`;
  return rows[0]?.doc_no ?? null;
}

/** The same rule as a SQL expression over a Sale alias (detail / list reads, no extra statement). */
export const usedBySql = (saleAlias: string) => Prisma.raw(`(SELECT r."doc_no" FROM "inventory"."receivable_line" rl JOIN "inventory"."receivable" r ON r."id" = rl."receivable_id"
  WHERE rl."sale_id" = ${saleAlias}."id" AND r."deleted_at" IS NULL AND r."status" <> 'REJECTED' ORDER BY r."doc_no" LIMIT 1)`);
