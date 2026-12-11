import { uuidV7 } from "@gms/storage";
import { AppError, sqlState, validationError } from "../../platform/errors";
import { WRITE_TX, type Db, type Tx } from "../../platform/db";
import type { Logger } from "../../platform/logger";
import type { MasterApi, ReceivablePrepared } from "../../platform/master-api";
import type { Principal } from "../../platform/auth/principal";
import { readSettingForShare } from "../../platform/approval/settings";
import type { NotificationHub } from "../../platform/notification/hub";
import { recordNotification, type NotificationSignal, type NotificationType } from "../../platform/notification/store";
import { formatDocNo } from "../sale/repository";
import { counterDeltas, Dec, holdingOf, ownHolding } from "./amounts";
import {
  applyDeltas, bankSnapshot, bankTransferOf, checkSlips, computeLines, DOC_NO_MAX, isEditableStatus, lockHeader, lockSales, nextRunningNo, receivableErrors, referenceCode,
  rewriteDocAmounts, storedLines, writeChildren, type HeaderLock,
} from "./repository";
import type { ReceivableInput, ReceivableStatus } from "./schemas";

/**
 * Receivable writes (receivable SA rev 1 SA-RC-08…12, ADR-0062 D1/D4/D5/D6). Not a saga document: every write is ONE local
 * `WRITE_TX` (4 s / maxWait 2 s); master is only read BEFORE it (customer `prepare`, numbering resolve on create), so no
 * HTTP call runs while a transaction is open (≤ 2 master calls per save).
 *
 * Lock order (D5): `approval_setting` row FOR SHARE (create / update / submit) → numbering advisory lock (create) →
 * receivable header FOR UPDATE → referenced Sale rows `FOR NO KEY UPDATE` in id order (old ∪ new, drafts too) → one
 * `UPDATE … FROM (VALUES …)` per counter. Sale writers lock their own Sale row first and then only read `receivable_line`;
 * a SYNCING / provisional Sale is refused here, so no cycle and no lost update. Counters never bump `sale.version`.
 * Notifications are recorded in the transaction and emitted after commit. Logs carry ids, doc no, status and counts only.
 */
export type ReceivableServiceDeps = { db: Db; master: MasterApi; logger: Logger; hub: NotificationHub; approvers(leaf: string): Promise<string[]> };
export type ReceivableWriteResult = { id: string; docNo?: string; version: number; status: ReceivableStatus; grandTotal?: string; submittedAt?: string };

const TYPE = "receivable" as const;
const PENDING = "PENDING_APPROVAL";
const SUBMITTABLE: readonly string[] = ["DRAFT", "REVISION_REQUESTED"];
const money = (value: Dec) => value.toFixed(2);
const sum = (values: readonly Dec[]) => values.reduce((total, value) => total.plus(value), new Dec(0));

/** Save status (ADR-0050 rule 1): ON create / DRAFT → DRAFT; OFF create / DRAFT → APPROVED auto; REVISION stays; auto-approved stays. */
export function saveStatus(requireApproval: boolean, current: { status: string; auto_approved: boolean } | null): { status: ReceivableStatus; autoApproved: boolean } {
  if (current === null || current.status === "DRAFT") return requireApproval ? { status: "DRAFT", autoApproved: false } : { status: "APPROVED", autoApproved: true };
  if (current.status === "REVISION_REQUESTED") return { status: "REVISION_REQUESTED", autoApproved: false };
  if (current.status === "APPROVED" && current.auto_approved) return { status: "APPROVED", autoApproved: true };
  throw new TypeError(`saveStatus: status ${current.status} is not editable`);
}

/** The customer of a save (SA-RC-09/10): it must exist and be active, or be the stored (now inactive) customer. */
function customerOf(prepared: ReceivablePrepared, storedCustomerId: string | null) {
  const customer = prepared.customer;
  if (!customer || (!customer.active && customer.id !== storedCustomerId)) throw receivableErrors.referenceInvalid([{ path: "customerId", code: "invalid_reference" }]);
  return customer;
}

/** Unique violation on the running number → `_CHANGED` (retry); a CHECK violation is a guard bug → logged, 500. */
function mapWriteError(error: unknown, logger: Logger, operation: string): unknown {
  if (error instanceof AppError) return error;
  const state = sqlState(error);
  const code = typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
  if (state === "23505" || code === "P2002") return receivableErrors.changed();
  if (state === "23514") {
    logger.error({ event: "receivable.check_violation", operation });
    return new AppError(500, "INTERNAL_ERROR");
  }
  return error;
}

export class ReceivableService {
  constructor(private readonly deps: ReceivableServiceDeps) {}

  private async run<T>(operation: string, work: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.deps.db.$transaction(work, WRITE_TX);
    } catch (error) {
      throw mapWriteError(error, this.deps.logger, operation);
    }
  }

  /** POST /receivable (ADD, SA-RC-09): ON → DRAFT (counters unchanged); OFF → APPROVED auto-approved with `received_amount += doc`. */
  async create(principal: Principal, input: ReceivableInput, requestId: string): Promise<ReceivableWriteResult> {
    const prepared = await this.deps.master.receivablePrepare(input.customerId, { requestId }, bankTransferOf(input.payments)?.bankAccountId);
    const customer = customerOf(prepared, null);
    const companyCurrency = prepared.companyCurrency;
    if (!companyCurrency) throw receivableErrors.referenceInvalid([{ path: "currency", code: "invalid_reference" }]);
    const { numbering, code } = await this.deps.master.numbering(input.docDate, true, { requestId }, TYPE);
    const id = uuidV7();
    const created = await this.run("create", async (tx) => {
      const requireApproval = await readSettingForShare(tx, TYPE);
      const plan = saveStatus(requireApproval, null);
      await checkSlips(tx, input.payments, null, principal.userId);
      const bank = await bankSnapshot(tx, input.payments, prepared.bankAccount, null);
      const runningNo = await nextRunningNo(tx, numbering, true);
      const docNo = formatDocNo(numbering, runningNo, code);
      if (docNo.length > DOC_NO_MAX) throw validationError([{ path: "docNo", code: "too_big" }]);
      const locked = await lockSales(tx, input.lines.map((line) => line.saleId));
      const lines = computeLines(input.lines, locked, customer.id, companyCurrency, new Map());
      const grandTotal = sum(lines.map((line) => line.receivedAmount));
      const now = new Date();
      await tx.receivable.create({
        data: {
          id, numbering_id: numbering?.id ?? null, running_no: runningNo, doc_no: docNo, status: plan.status, auto_approved: plan.autoApproved,
          doc_date: new Date(`${input.docDate}T00:00:00Z`), customer_id: customer.id, customer_code_snapshot: customer.code.slice(0, 120), customer_name_snapshot: customer.name.slice(0, 200),
          currency_code: companyCurrency, ref: input.ref, document_note: input.documentNote, grand_total: money(grandTotal), line_count: lines.length,
          ...(plan.status === "APPROVED" ? { approved_at: now, approved_by: principal.userId } : {}),
          created_at: now, created_by: principal.userId, updated_at: now, updated_by: principal.userId,
        },
      });
      await writeChildren(tx, id, lines, input.payments, bank);
      await applyDeltas(tx, counterDeltas(null, [], holdingOf(plan.status), lines), locked, "create", this.deps.logger);
      return { docNo, status: plan.status, grandTotal: money(grandTotal), lineCount: lines.length };
    });
    this.deps.logger.info({ event: "receivable.created", requestId, actorId: principal.userId, id, docNo: created.docNo, version: 1, status: created.status, lineCount: created.lineCount });
    return { id, docNo: created.docNo, version: 1, status: created.status, grandTotal: created.grandTotal };
  }

  /**
   * PUT /receivable/{id} (EDIT, SA-RC-10): DRAFT, REVISION_REQUESTED or auto-approved APPROVED. Old ∪ new Sales locked in id
   * order, lines recomputed with the receivable's own holding added back, lines / payments replaced, counters moved by
   * (old holding → new holding): DRAFT (ON) none; DRAFT (OFF) → APPROVED auto, received += doc; REVISION reserved += new −
   * old; auto-approved received += new − old. The company currency never changes.
   */
  async update(principal: Principal, id: string, input: ReceivableInput, expectedVersion: number, requestId: string): Promise<ReceivableWriteResult> {
    const [current] = await this.deps.db.$queryRaw<{ customer_id: string }[]>`SELECT "customer_id" FROM "inventory"."receivable" WHERE "id" = ${id}::uuid`;
    if (!current) throw receivableErrors.notFound();
    const prepared = await this.deps.master.receivablePrepare(input.customerId, { requestId }, bankTransferOf(input.payments)?.bankAccountId);
    const saved = await this.run("update", async (tx) => {
      const requireApproval = await readSettingForShare(tx, TYPE);
      const stored = await lockHeader(tx, id, expectedVersion, (row) => (isEditableStatus(row) ? null : "status"));
      const customer = customerOf(prepared, stored.customer_id);
      const plan = saveStatus(requireApproval, stored);
      await checkSlips(tx, input.payments, id, principal.userId);
      const bank = await bankSnapshot(tx, input.payments, prepared.bankAccount, id);
      const oldLines = await storedLines(tx, id);
      const locked = await lockSales(tx, [...oldLines.map((line) => line.saleId), ...input.lines.map((line) => line.saleId)]);
      const before = holdingOf(stored.status);
      const lines = computeLines(input.lines, locked, customer.id, stored.currency_code, ownHolding(before, oldLines));
      const grandTotal = sum(lines.map((line) => line.receivedAmount));
      const now = new Date();
      await tx.receivable.update({
        where: { id },
        data: {
          doc_date: new Date(`${input.docDate}T00:00:00Z`), customer_id: customer.id, customer_code_snapshot: customer.code.slice(0, 120), customer_name_snapshot: customer.name.slice(0, 200),
          ref: input.ref, document_note: input.documentNote, grand_total: money(grandTotal), line_count: lines.length,
          status: plan.status, auto_approved: plan.autoApproved,
          ...(plan.status === "APPROVED" && stored.status === "DRAFT" ? { approved_at: now, approved_by: principal.userId } : {}),
          version: { increment: 1 }, updated_at: now, updated_by: principal.userId,
        },
      });
      await tx.receivable_line.deleteMany({ where: { receivable_id: id } });
      await tx.receivable_payment.deleteMany({ where: { receivable_id: id } });
      await writeChildren(tx, id, lines, input.payments, bank);
      await applyDeltas(tx, counterDeltas(before, oldLines, holdingOf(plan.status), lines), locked, "update", this.deps.logger);
      return { status: plan.status, grandTotal: money(grandTotal), lineCount: lines.length };
    });
    const version = expectedVersion + 1;
    this.deps.logger.info({ event: "receivable.updated", requestId, actorId: principal.userId, id, version, status: saved.status, lineCount: saved.lineCount });
    return { id, version, status: saved.status, grandTotal: saved.grandTotal };
  }

  /**
   * POST /receivable/{id}/delete (DELETE, SA-RC-11, ADR-0045): same status rule as edit; releases what the receivable holds
   * (REVISION → reserved, auto-approved → received, DRAFT none). Lines, payments and slips stay; the number is never reused.
   * No Restore (SQ-RC-10).
   */
  async remove(principal: Principal, id: string, expectedVersion: number, requestId: string): Promise<ReceivableWriteResult> {
    const deleted = await this.run("delete", async (tx) => {
      const stored = await lockHeader(tx, id, expectedVersion, (row) => (isEditableStatus(row) ? null : "status"));
      const now = new Date();
      await tx.receivable.update({ where: { id }, data: { deleted_at: now, deleted_by: principal.userId, version: { increment: 1 }, updated_at: now, updated_by: principal.userId } });
      const oldLines = await storedLines(tx, id);
      const locked = await lockSales(tx, oldLines.map((line) => line.saleId));
      await applyDeltas(tx, counterDeltas(holdingOf(stored.status), oldLines, null, []), locked, "delete", this.deps.logger);
      return stored;
    });
    const version = expectedVersion + 1;
    this.deps.logger.info({ event: "receivable.deleted", requestId, actorId: principal.userId, id, docNo: deleted.doc_no, version, status: deleted.status });
    return { id, version, status: deleted.status as ReceivableStatus };
  }

  /**
   * POST /receivable/{id}/submit (ADD or EDIT, SA-RC-12): DRAFT / REVISION_REQUESTED → PENDING_APPROVAL; refused while the
   * setting is OFF (`RECEIVABLE_APPROVAL_OFF`). The stored receivable is re-validated (one master `prepare` before the tx;
   * slips, references and amounts under the Sale locks): from DRAFT it reserves (each line ≤ outstanding); from
   * REVISION_REQUESTED the amounts are already reserved (no delta unless an exact settle moved a doc amount).
   */
  async submit(principal: Principal, id: string, expectedVersion: number, requestId: string): Promise<ReceivableWriteResult> {
    const [current] = await this.deps.db.$queryRaw<{ customer_id: string }[]>`SELECT "customer_id" FROM "inventory"."receivable" WHERE "id" = ${id}::uuid`;
    if (!current) throw receivableErrors.notFound();
    const prepared = await this.deps.master.receivablePrepare(current.customer_id, { requestId });
    const approvers = await this.deps.approvers(TYPE).catch(() => [] as string[]);
    const submittedAt = new Date();
    let signal: NotificationSignal | null = null;
    const docNo = await this.run("submit", async (tx) => {
      const requireApproval = await readSettingForShare(tx, TYPE);
      const stored = await lockHeader(tx, id, expectedVersion, (row) => (SUBMITTABLE.includes(row.status) ? null : "status"));
      if (!requireApproval) throw receivableErrors.approvalOff();
      customerOf(prepared, stored.customer_id);
      const payments = await tx.receivable_payment.findMany({ where: { receivable_id: id }, select: { method: true, slip_file_id: true }, orderBy: { position: "asc" } });
      await checkSlips(tx, payments.map((payment) => ({ method: payment.method, slipFileId: payment.slip_file_id })), id, principal.userId);
      const oldLines = await storedLines(tx, id);
      const locked = await lockSales(tx, oldLines.map((line) => line.saleId));
      const before = holdingOf(stored.status);
      const lines = computeLines(oldLines.map((line) => ({ saleId: line.saleId, receivedAmount: line.receivedAmount.toFixed(2), remark: line.remark })), locked, stored.customer_id, stored.currency_code, ownHolding(before, oldLines));
      await rewriteDocAmounts(tx, oldLines, lines);
      await tx.receivable.update({
        where: { id },
        data: { status: PENDING, submitted_at: submittedAt, submitted_by: principal.userId, submitted_by_name: principal.displayName, version: { increment: 1 }, updated_at: submittedAt, updated_by: principal.userId },
      });
      await applyDeltas(tx, counterDeltas(before, oldLines, "reserved", lines), locked, "submit", this.deps.logger);
      signal = await this.notify(tx, stored, principal.userId, "approval.pending", approvers);
      return stored.doc_no;
    });
    this.deps.hub.emit([signal!]);
    const version = expectedVersion + 1;
    this.deps.logger.info({ event: "receivable.submitted", requestId, actorId: principal.userId, id, docNo, version });
    return { id, version, status: PENDING, submittedAt: submittedAt.toISOString() };
  }

  /**
   * POST /receivable/{id}/approve (APPROVE + VIEW): PENDING_APPROVAL → APPROVED; Sales locked in id order; references
   * re-checked and `receivable_reserved_amount ≥ line doc` (else `RECEIVABLE_CHANGED` + `receivable.counter_mismatch`);
   * reserved moves to received. The creator is notified after commit.
   */
  async approve(principal: Principal, id: string, expectedVersion: number, requestId: string): Promise<ReceivableWriteResult> {
    let signal: NotificationSignal | null = null;
    const docNo = await this.run("approve", async (tx) => {
      const stored = await lockHeader(tx, id, expectedVersion, (row) => (row.status === PENDING ? null : "status"));
      const now = new Date();
      await tx.receivable.update({ where: { id }, data: { status: "APPROVED", approved_at: now, approved_by: principal.userId, version: { increment: 1 }, updated_at: now, updated_by: principal.userId } });
      const lines = await storedLines(tx, id);
      const locked = await lockSales(tx, lines.map((line) => line.saleId));
      const invalid = lines.flatMap((line, index) => {
        const code = referenceCode(locked.get(line.saleId), stored.customer_id);
        return code ? [{ path: `lines.${index}.saleId`, code }] : [];
      });
      if (invalid.length > 0) throw receivableErrors.referenceInvalid(invalid);
      await applyDeltas(tx, counterDeltas("reserved", lines, "received", lines), locked, "approve", this.deps.logger);
      signal = await this.notify(tx, stored, principal.userId, "document.approved", [stored.created_by]);
      return stored.doc_no;
    });
    this.deps.hub.emit([signal!]);
    this.deps.logger.info({ event: "receivable.approved", requestId, actorId: principal.userId, id, docNo, version: expectedVersion + 1 });
    return { id, version: expectedVersion + 1, status: "APPROVED" };
  }

  /**
   * Reject (reason, final; releases the reservation) / Revise (note, once → `RECEIVABLE_REVISE_LIMIT`; keeps the
   * reservation), each one guarded update + a notification to the creator in one transaction.
   */
  async review(principal: Principal, id: string, expectedVersion: number, action: "REVISE" | "REJECT", note: string, requestId: string): Promise<ReceivableWriteResult> {
    const status = action === "REJECT" ? "REJECTED" : "REVISION_REQUESTED";
    let signal: NotificationSignal | null = null;
    await this.run(action === "REJECT" ? "reject" : "request_revision", async (tx) => {
      const stored = await lockHeader(tx, id, expectedVersion, (row) => {
        if (row.status !== PENDING) return "status";
        if (action === "REVISE" && row.revision_count >= 1) return "reviseLimit";
        return null;
      });
      const now = new Date();
      await tx.receivable.update({
        where: { id },
        data: {
          status, review_action: action, review_note: note, reviewed_at: now, reviewed_by: principal.userId, reviewed_by_name: principal.displayName,
          ...(action === "REVISE" ? { revision_count: { increment: 1 } } : {}),
          version: { increment: 1 }, updated_at: now, updated_by: principal.userId,
        },
      });
      if (action === "REJECT") {
        const lines = await storedLines(tx, id);
        const locked = await lockSales(tx, lines.map((line) => line.saleId));
        await applyDeltas(tx, counterDeltas("reserved", lines, null, []), locked, "reject", this.deps.logger);
      }
      signal = await this.notify(tx, stored, principal.userId, action === "REJECT" ? "document.rejected" : "document.revision_requested", [stored.created_by], note);
    });
    this.deps.hub.emit([signal!]);
    const version = expectedVersion + 1;
    // Ids and the note length only, never the note.
    this.deps.logger.info({ event: action === "REJECT" ? "receivable.rejected" : "receivable.revision_requested", requestId, actorId: principal.userId, id, version, noteLength: note.length });
    return { id, version, status };
  }

  /** Display-only summary (customer, grand total, company currency) read from the locked header; the actor is never a recipient. */
  private notify(tx: Tx, stored: HeaderLock, actorId: string, type: NotificationType, recipients: readonly string[], reason?: string) {
    return recordNotification(tx, {
      type, documentType: TYPE, documentId: stored.id, docNo: stored.doc_no, actorId, recipients,
      summary: { partyName: stored.customer_name_snapshot, amount: new Dec(stored.grand_total).toFixed(2), currency: stored.currency_code, ...(reason ? { reason } : {}) },
    });
  }
}
