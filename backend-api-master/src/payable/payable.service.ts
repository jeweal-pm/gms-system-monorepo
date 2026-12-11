import { uuidV7 } from "@gms/storage";
import { Injectable, Logger } from "@nestjs/common";
import { validationException, type FieldError } from "../common/errors";
import { READ_TX, WRITE_TX, escapeLike, type Tx } from "../common/persistence";
import { countByStatus, daybookKeyset, daybookOrderBy, decodeDaybookCursor, docDateWhere, encodeDaybookCursor, statusWhere, type DaybookCounts } from "../common/daybook";
import { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";
import { DOC_NO_MAX, formatDocNo, nextPlainRunningNo, nextRunningNo, numberingInEffect, plainDocNo } from "../document-setup/document-numbering";
import { fromDbDate, toDbDate } from "../document-setup/document-setup.service";
import { assertDeletable, assertEditable, flowFlags, isEditableStatus, REVISE_LIMIT, saveStatus, type FlowPrincipal } from "../approval-setting/approval-flow";
import { peekApprovalSetting, readApprovalSetting } from "../approval-setting/approval-setting.service";
import { planData, type DocumentActor } from "../trade-document/document-engine";
import { emitNotificationSignals } from "../notification/notification-hub";
import { approverRecipients, creatorRecipient } from "../notification/notification-recipients";
import { recordNotification } from "../notification/notification-store";
import type { CreatorNotificationType, NotificationSignal } from "../notification/notification-types";
import { counterDeltas, Dec, holdingOf, lineRate, ownHolding, settleLine, toCompany, type CounterDeltas, type Holding, type LineAmount } from "./payable.amounts";
import { payableErrors, payableExceedsOutstanding } from "./payable.errors";
import type { OutstandingSort, PayableDaybookCountsInput, PayableInput, PayableListInput, PayableOutstandingInput, PayablePaymentInput, PayableStatus, PaymentMethod } from "./payable.schemas";
import { loadMasterPrintDetail, MASTER_PRINT_SPECS, type PrintDetailResult } from "../common/print-detail";
import { activeBankAccounts, PAYMENT_ACCOUNT_SELECT, resolveBankSnapshot, toPaymentOption, type PaymentBankSnapshot } from "../company-profile/bank-accounts";

/**
 * payable SA rev 2 / ADR-0061 (owner 2026-12-01): a payment of approved Purchases in the company currency, split over
 * at most four payment methods, with the ADR-0050 approval flow (type `payable`). Not a TradeDocumentEngine document:
 * it reuses Document Setup numbering, the `PAYABLE_*` error factory, the approval-flow helpers, notifications and the
 * ADR-0045 soft delete.
 *
 * Every mutation is one WRITE_TX (4 s / maxWait 2 s). Lock order (D5): `approval_setting` row FOR SHARE (create /
 * update / submit) → numbering lock (create) → payable header (FOR UPDATE) → purchase rows `FOR UPDATE` in id order
 * (old ∪ new, drafts too) → one `UPDATE … FROM (VALUES …)` per counter. Counters never bump `purchase.version`.
 * Notifications are recorded in the transaction and emitted after commit.
 */

const COMPANY_PROFILE_ID = 1;
const TYPE = "payable" as const;
const PENDING = "PENDING_APPROVAL";
const SUBMITTABLE: readonly string[] = ["DRAFT", "REVISION_REQUESTED"];
export const SLIP_SOURCE = "payable.slip";
export const SLIP_ROUTE = "/api/v1/payable/slips";
export const VENDOR_OPTIONS_MAX = 1000;
const NO_GRANTS: FlowPrincipal = { isSuperAdmin: false, grants: [] };

type Client = Tx | typeof prisma;

/** A locked purchase row (decimals as text, read back into Dec). */
type PurchaseRow = {
  id: string; docNo: string; status: string; vendorId: string; currencyCode: string; exchangeRate: string | null;
  grandTotal: string; paidAmount: string; reservedAmount: string; deletedAt: Date | null;
};

/** A computed line ready to be stored. */
type ComputedLine = {
  purchaseId: string; docNo: string; currency: string; rate: Dec; paidAmount: Dec; paidAmountDoc: Dec; remark: string;
};

type HeaderRow = {
  id: string; docNo: string; status: string; version: number; autoApproved: boolean; revisionCount: number; deletedAt: Date | null;
  vendorId: string; currencyCode: string; createdBy: string;
};

const money = (value: Dec) => value.toFixed(2);
const dec = (value: string | number | Dec) => new Dec(value);

export type PayableActor = DocumentActor;

@Injectable()
export class PayableService {
  private readonly logger = new Logger("Payable");

  // -------------------------------------------------------------------------------------------------------------
  // Reads

  /**
   * `payable.options` (SA-PA-15): active vendors (≤ 1,000, plus `vendorId` even when inactive), company currency, setting
   * peek, numbering; company-bank-accounts SA-CBA-06: the active company bank accounts (≤ 20, one more parallel statement).
   */
  async options(vendorId?: string) {
    try {
      const [vendors, company, requireApproval, setup, accounts] = await Promise.all([
        prisma.vendor.findMany({
          where: vendorId ? { OR: [{ active: true }, { id: vendorId }] } : { active: true },
          orderBy: [{ nameKey: "asc" }, { id: "asc" }],
          take: VENDOR_OPTIONS_MAX,
          select: { id: true, code: true, name: true },
        }),
        prisma.companyProfile.findUnique({ where: { id: COMPANY_PROFILE_ID }, select: { currencyCode: true } }),
        peekApprovalSetting(prisma, TYPE),
        prisma.documentSetup.findUnique({ where: { transactionKey: TYPE }, select: { transactionKey: true } }),
        activeBankAccounts(prisma),
      ]);
      // Contract: a string. "" only when no Company Profile exists yet (create then refuses with `currency`).
      return { vendors, companyCurrency: company?.currencyCode ?? "", requireApproval, numbering: { configured: setup !== null }, bankAccounts: accounts.map(toPaymentOption) };
    } catch (error) {
      throw payableErrors.map(error, "options");
    }
  }

  /** Preview of the number the next save would get (Document Setup key `payable`, SA-PA-16). */
  async nextNumber(docDate: string) {
    try {
      return { docNo: (await issueNumber(prisma, docDate, false)).docNo };
    } catch (error) {
      throw payableErrors.map(error, "nextNumber");
    }
  }

  /**
   * `payable.list` (SA-PA-15): keyset `(doc_date desc, created_at desc, id desc)` ≤ 50 on `payable_list_idx` (or
   * `payable_deleted_list_idx`), filters vendor / date range / deleted / `q` (doc no, vendor name, ref). Two queries:
   * the page and one count.
   */
  async list(input: PayableListInput) {
    const where: Prisma.PayableWhereInput = {
      deletedAt: input.deleted ? { not: null } : null,
      ...(input.vendorId ? { vendorId: input.vendorId } : {}),
      ...statusWhere(input.statuses),
      ...docDateWhere(input.from, input.to),
    };
    const sort = input.sort ?? "newest";
    const and: Prisma.PayableWhereInput[] = [];
    if (input.q) {
      // Contract: `q` is LIKE-escaped (Prisma `contains` passes % and _ through as wildcards; `\` is PostgreSQL's default escape).
      const contains = { contains: escapeLike(input.q), mode: "insensitive" as const };
      and.push({ OR: [{ docNo: contains }, { vendorNameSnapshot: contains }, { ref: contains }] });
    }
    if (input.cursor) and.push(daybookKeyset(sort, decodeDaybookCursor(input.cursor, sort, 300)));
    try {
      const [rows, total] = await Promise.all([
        prisma.payable.findMany({
          where: { ...where, AND: and },
          orderBy: daybookOrderBy(sort),
          take: input.limit + 1,
          select: {
            id: true, docNo: true, docDate: true, vendorNameSnapshot: true, currencyCode: true, grandTotal: true, lineCount: true,
            status: true, reviewAction: true, reviewNote: true, createdAt: true, updatedAt: true, deletedAt: true,
          },
        }),
        prisma.payable.count({ where }),
      ]);
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        items: page.map((row) => ({
          id: row.id,
          docNo: row.docNo,
          docDate: fromDbDate(row.docDate),
          vendorName: row.vendorNameSnapshot,
          currency: row.currencyCode,
          grandTotal: money(row.grandTotal),
          lineCount: row.lineCount,
          status: row.status as PayableStatus,
          reviewAction: (row.reviewAction as "REVISE" | "REJECT" | null) ?? null,
          reviewNote: row.reviewNote ?? null,
          updatedAt: row.updatedAt.toISOString(),
          deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
        })),
        nextCursor: rows.length > input.limit && last ? encodeDaybookCursor({ docDate: fromDbDate(last.docDate), createdAt: last.createdAt.toISOString(), id: last.id }, sort) : null,
        total,
      };
    } catch (error) {
      throw payableErrors.map(error, "list");
    }
  }

  /** export-print SA rev 1 api-contract §3 (BE-EP-003): Daybook Report · Detail; 2 statements (headers, lines). */
  printDetail(ids: readonly string[]): Promise<PrintDetailResult> {
    return loadMasterPrintDetail(prisma, MASTER_PRINT_SPECS.payable, ids);
  }

  /** daybook-filters SA-DBK-09: chip counts for a period and vendor; one GROUP BY over the non-deleted payables. */
  async daybookCounts(input: PayableDaybookCountsInput): Promise<DaybookCounts> {
    try {
      return await countByStatus(prisma.payable, { deletedAt: null, ...(input.vendorId ? { vendorId: input.vendorId } : {}), ...docDateWhere(input.from, input.to) });
    } catch (error) {
      throw payableErrors.map(error, "daybookCounts");
    }
  }

  /**
   * `payable.get` (SA-PA-15): header (1), lines with their purchases (2, one join), payments with slip metadata (3, one
   * join) and the setting peek (4) — four bounded queries whatever the line count. `outstandingNow` = the company-currency
   * cap the line may be raised to on edit (outstanding + this payable's own holding when it reserves / has paid).
   */
  async get(id: string, viewer: FlowPrincipal | null = null) {
    try {
      const row = await prisma.payable.findUnique({ where: { id } });
      if (!row) throw payableErrors.notFound();
      const holding = holdingOf(row.status, row.deletedAt !== null);
      const [lines, payments, requireApproval] = await Promise.all([
        prisma.$queryRaw<{
          id: string; position: number; purchaseId: string; docNo: string; currency: string; rate: string; paidAmount: string; paidAmountDoc: string;
          remark: string; docDate: string; dueDate: string; grandTotal: string; paid: string; reserved: string;
        }[]>`
          SELECT l."id", l."position"::int AS "position", l."purchase_id"::text AS "purchaseId", l."purchase_doc_no_snapshot" AS "docNo",
            l."purchase_currency_code" AS "currency", l."exchange_rate"::text AS "rate", l."paid_amount"::text AS "paidAmount",
            l."paid_amount_doc"::text AS "paidAmountDoc", l."remark",
            to_char(p."doc_date", 'YYYY-MM-DD') AS "docDate", to_char(p."due_date", 'YYYY-MM-DD') AS "dueDate",
            p."grand_total"::text AS "grandTotal", p."paid_amount"::text AS "paid", p."payable_reserved_amount"::text AS "reserved"
          FROM "partner"."payable_line" l JOIN "partner"."purchase" p ON p."id" = l."purchase_id"
          WHERE l."payable_id" = ${id}::uuid ORDER BY l."position"`,
        prisma.$queryRaw<{
          id: string; position: number; method: string; amount: string; bankName: string | null; bankAccountId: string | null; bankAccountDetails: string | null;
          paidAt: Date | null; note: string; slipFileId: string | null; contentType: string | null; sizeBytes: bigint | null;
        }[]>`
          SELECT pp."id", pp."position"::int AS "position", pp."method", pp."amount"::text AS "amount", pp."bank_name" AS "bankName",
            pp."bank_account_id"::text AS "bankAccountId", pp."bank_account_details" AS "bankAccountDetails",
            pp."paid_at" AS "paidAt", pp."note", pp."slip_file_id"::text AS "slipFileId", f."content_type" AS "contentType", f."size_bytes" AS "sizeBytes"
          FROM "partner"."payable_payment" pp LEFT JOIN "partner"."stored_files" f ON f."id" = pp."slip_file_id"
          WHERE pp."payable_id" = ${id}::uuid ORDER BY pp."position"`,
        peekApprovalSetting(prisma, TYPE),
      ]);
      const flow = flowFlags({
        doc: { status: row.status, autoApproved: row.autoApproved, revisionCount: row.revisionCount, deletedAt: row.deletedAt, reviewAction: row.reviewAction, reviewNote: row.reviewNote, reviewedAt: row.reviewedAt, reviewedByName: row.reviewedByName },
        type: TYPE, requireApproval, principal: viewer ?? NO_GRANTS, usedBy: null,
      });
      return {
        id: row.id,
        docNo: row.docNo,
        version: row.version,
        docDate: fromDbDate(row.docDate),
        vendorId: row.vendorId,
        vendor: { id: row.vendorId, code: row.vendorCodeSnapshot, name: row.vendorNameSnapshot },
        currency: row.currencyCode,
        ref: row.ref,
        documentNote: row.documentNote,
        grandTotal: money(row.grandTotal),
        lineCount: row.lineCount,
        flow: { ...flow, status: flow.status as PayableStatus, usedBy: null as null },
        lines: lines.map((line) => {
          const rate = dec(line.rate);
          const own = holding === null ? dec(0) : dec(line.paidAmountDoc);
          const availDoc = dec(line.grandTotal).minus(line.paid).minus(line.reserved).plus(own);
          return {
            id: line.id,
            position: Number(line.position),
            purchaseId: line.purchaseId,
            paidAmount: money(dec(line.paidAmount)),
            paidAmountDoc: money(dec(line.paidAmountDoc)),
            remark: line.remark,
            purchase: {
              id: line.purchaseId, docNo: line.docNo, docDate: line.docDate, dueDate: line.dueDate, currency: line.currency,
              rate: rate.toFixed(6), grandTotalDoc: money(dec(line.grandTotal)), outstandingNow: money(toCompany(availDoc.lt(0) ? dec(0) : availDoc, rate)),
            },
          };
        }),
        payments: payments.map((payment) => ({
          id: payment.id,
          position: Number(payment.position),
          method: payment.method as PaymentMethod,
          amount: money(dec(payment.amount)),
          bankName: payment.bankName,
          // company-bank-accounts SA-CBA-07: null on legacy free-text rows (bankName then holds the old text).
          bankAccountId: payment.bankAccountId,
          bankAccountDetails: payment.bankAccountDetails,
          paidAt: payment.paidAt ? payment.paidAt.toISOString() : null,
          note: payment.note,
          slip: payment.slipFileId
            ? { fileId: payment.slipFileId, contentType: payment.contentType as "image/jpeg" | "image/png", sizeBytes: Number(payment.sizeBytes ?? 0), url: `${SLIP_ROUTE}/${payment.slipFileId}` }
            : null,
        })),
        submittedAt: row.submittedAt ? row.submittedAt.toISOString() : null,
        submittedByName: row.submittedByName,
        approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
        createdBy: row.createdBy,
        updatedAt: row.updatedAt.toISOString(),
        updatedBy: row.updatedBy,
        deletedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
        deletedBy: row.deletedBy,
      };
    } catch (error) {
      throw payableErrors.map(error, "get");
    }
  }

  /**
   * Outstanding Payable picker (SA-PA-13): the vendor's APPROVED, live purchases with outstanding > 0 and a usable rate
   * (`purchase_payable_open_idx`), any currency; company values = `round(doc × rate, 2)`; with `payableId`, also that
   * payable's purchases with its own holding added back (REVISION_REQUESTED / auto-approved APPROVED). One page query
   * (limit + 1) and one count, in one read-only transaction.
   */
  async outstanding(input: PayableOutstandingInput) {
    const after = input.cursor ? decodeOutstandingCursor(input.cursor, input.sort) : null;
    const base = outstandingBase(input);
    const key = OUTSTANDING_KEYS[input.sort];
    const direction = Prisma.raw(input.dir === "asc" ? "ASC" : "DESC");
    const keyset = after
      ? Prisma.sql`WHERE (b.${Prisma.raw(key.column)}, b."id") ${Prisma.raw(input.dir === "asc" ? ">" : "<")} (${keyValue(input.sort, after.value)}, ${after.id}::uuid)`
      : Prisma.empty;
    try {
      const { rows, total } = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        const rows = await tx.$queryRaw<OutstandingDbRow[]>(Prisma.sql`
          SELECT * FROM (${base}) b ${keyset}
          ORDER BY b.${Prisma.raw(key.column)} ${direction}, b."id" ${direction}
          LIMIT ${input.limit + 1}`);
        const [count] = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int AS "total" FROM (${base}) b`);
        return { rows, total: Number(count?.total ?? 0) };
      }, READ_TX);
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        items: page.map((row) => ({
          purchaseId: row.id,
          docNo: row.docNo,
          docDate: row.docDate,
          dueDate: row.dueDate,
          ref: row.ref,
          currency: row.currency,
          rate: dec(row.rate).toFixed(6),
          grandTotalDoc: money(dec(row.grandTotalDoc)),
          outstandingDoc: money(dec(row.outstandingDoc)),
          grandTotal: money(dec(row.grandTotal)),
          outstanding: money(dec(row.outstanding)),
        })),
        nextCursor: rows.length > input.limit && last ? encodeOutstandingCursor(input.sort, key.value(last), last.id) : null,
        total,
      };
    } catch (error) {
      throw payableErrors.map(error, "outstanding");
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Writes

  /** Create (SA-PA-09): ON → DRAFT (counters unchanged); OFF → APPROVED auto-approved with `paid_amount += doc`. */
  async create(actorId: string, input: PayableInput) {
    try {
      const created = await prisma.$transaction(async (tx) => {
        const requireApproval = await readApprovalSetting(tx, TYPE);
        const plan = saveStatus(requireApproval, null);
        const vendor = await checkVendor(tx, input.vendorId, null);
        const company = await tx.companyProfile.findUnique({ where: { id: COMPANY_PROFILE_ID }, select: { currencyCode: true } });
        if (!company) throw payableErrors.referenceInvalid([{ path: "currency", code: "invalid_reference" }]);
        await checkSlips(tx, input.payments, null);
        const bank = await bankSnapshot(tx, input.payments, null);
        const { numberingId, runningNo, docNo } = await issueNumber(tx, input.docDate, true);
        if (docNo.length > DOC_NO_MAX) throw validationException([{ path: "docNo", code: "too_big" }]);
        const locked = await lockPurchases(tx, input.lines.map((line) => line.purchaseId));
        const lines = computeLines(input.lines, locked, input.vendorId, company.currencyCode, new Map());
        const id = uuidV7();
        const now = new Date();
        const grandTotal = sum(lines.map((line) => line.paidAmount));
        await tx.payable.create({
          data: {
            id, numberingId, runningNo, docNo, docDate: toDbDate(input.docDate), vendorId: vendor.id, vendorCodeSnapshot: vendor.code, vendorNameSnapshot: vendor.name,
            currencyCode: company.currencyCode, ref: input.ref, documentNote: input.documentNote, grandTotal: money(grandTotal), lineCount: lines.length,
            ...(planData(plan, false, actorId, now) as { status: string; autoApproved: boolean }),
            createdAt: now, createdBy: actorId, updatedAt: now, updatedBy: actorId,
          },
        });
        await writeChildren(tx, id, lines, input.payments, bank);
        await applyDeltas(tx, counterDeltas(null, [], holdingOf(plan.status), lines), locked, "create");
        return { id, docNo, version: 1, status: plan.status as PayableStatus, grandTotal: money(grandTotal), lineCount: lines.length };
      }, WRITE_TX);
      this.logger.log({ event: "payable.created", actorId, id: created.id, docNo: created.docNo, status: created.status, lineCount: created.lineCount });
      return { id: created.id, docNo: created.docNo, version: created.version, status: created.status, grandTotal: created.grandTotal };
    } catch (error) {
      throw payableErrors.map(error, "create");
    }
  }

  /**
   * Update (SA-PA-10): DRAFT, REVISION_REQUESTED or auto-approved APPROVED. Old ∪ new purchases locked in id order,
   * lines recomputed with the payable's own holding added back, lines / payments replaced, counters moved by
   * (old holding → new holding): DRAFT (ON) none; DRAFT (OFF) → APPROVED auto, paid += doc; REVISION reserved += new −
   * old; auto-approved paid += new − old.
   */
  async update(actorId: string, id: string, expectedVersion: number, input: PayableInput) {
    try {
      const saved = await prisma.$transaction(async (tx) => {
        const requireApproval = await readApprovalSetting(tx, TYPE);
        const stored = await lockHeader(tx, id, expectedVersion, (row) => isEditableStatus(row) ? null : "status");
        assertEditable(flowDocOf(stored), null, payableErrors);
        const plan = saveStatus(requireApproval, stored);
        const vendor = await checkVendor(tx, input.vendorId, stored.vendorId);
        await checkSlips(tx, input.payments, id);
        const bank = await bankSnapshot(tx, input.payments, id);
        const oldLines = await storedLines(tx, id);
        const locked = await lockPurchases(tx, [...oldLines.map((line) => line.purchaseId), ...input.lines.map((line) => line.purchaseId)]);
        const before = holdingOf(stored.status);
        const lines = computeLines(input.lines, locked, input.vendorId, stored.currencyCode, ownHolding(before, oldLines));
        const now = new Date();
        const grandTotal = sum(lines.map((line) => line.paidAmount));
        await tx.payable.update({
          where: { id },
          data: {
            docDate: toDbDate(input.docDate), vendorId: vendor.id, vendorCodeSnapshot: vendor.code, vendorNameSnapshot: vendor.name,
            ref: input.ref, documentNote: input.documentNote, grandTotal: money(grandTotal), lineCount: lines.length,
            ...(planData(plan, true, actorId, now) as Record<string, never>),
            version: { increment: 1 }, updatedAt: now, updatedBy: actorId,
          },
        });
        await tx.payableLine.deleteMany({ where: { payableId: id } });
        await tx.payablePayment.deleteMany({ where: { payableId: id } });
        await writeChildren(tx, id, lines, input.payments, bank);
        await applyDeltas(tx, counterDeltas(before, oldLines, holdingOf(plan.status), lines), locked, "update");
        return { status: plan.status as PayableStatus, grandTotal: money(grandTotal), lineCount: lines.length };
      }, WRITE_TX);
      const version = expectedVersion + 1;
      this.logger.log({ event: "payable.updated", actorId, id, version, status: saved.status, lineCount: saved.lineCount });
      return { id, version, status: saved.status, grandTotal: saved.grandTotal };
    } catch (error) {
      throw payableErrors.map(error, "update");
    }
  }

  /**
   * Soft delete (SA-PA-11, ADR-0045): same status rule as edit; releases what the payable holds (REVISION → reserved,
   * auto-approved → paid, DRAFT none). Lines, payments and slips stay for audit; the number is never reused. No restore.
   */
  async delete(actorId: string, id: string, expectedVersion: number) {
    try {
      const deleted = await prisma.$transaction(async (tx) => {
        const stored = await lockHeader(tx, id, expectedVersion, (row) => isEditableStatus(row) ? null : "status");
        assertDeletable(flowDocOf(stored), null, payableErrors);
        const now = new Date();
        await tx.payable.update({ where: { id }, data: { deletedAt: now, deletedBy: actorId, version: { increment: 1 }, updatedAt: now, updatedBy: actorId } });
        const oldLines = await storedLines(tx, id);
        const locked = await lockPurchases(tx, oldLines.map((line) => line.purchaseId));
        await applyDeltas(tx, counterDeltas(holdingOf(stored.status), oldLines, null, []), locked, "delete");
        return { docNo: stored.docNo, status: stored.status };
      }, WRITE_TX);
      const version = expectedVersion + 1;
      this.logger.log({ event: "payable.deleted", actorId, id, docNo: deleted.docNo, version, status: deleted.status });
      return { ok: true as const };
    } catch (error) {
      throw payableErrors.map(error, "delete");
    }
  }

  /**
   * Send to approve (SA-PA-12): DRAFT / REVISION_REQUESTED → PENDING_APPROVAL with `submitted_*`; refused while the
   * setting is OFF. The stored payable is re-validated under the purchase locks (vendor, slips, references, amounts):
   * from DRAFT it reserves (`payable_reserved_amount += doc`, each line ≤ outstanding); from REVISION_REQUESTED the
   * amounts are already reserved (references re-checked, no delta). Approvers are notified after commit.
   */
  async submit(actor: PayableActor, id: string, expectedVersion: number) {
    const now = new Date();
    const approvers = await approverRecipients(TYPE, actor.id);
    let signal: NotificationSignal | null = null;
    try {
      const docNo = await prisma.$transaction(async (tx) => {
        const requireApproval = await readApprovalSetting(tx, TYPE);
        const stored = await lockHeader(tx, id, expectedVersion, (row) => SUBMITTABLE.includes(row.status) ? null : "status");
        if (!requireApproval) throw payableErrors.approvalOff();
        await checkVendor(tx, stored.vendorId, stored.vendorId);
        const payments = await tx.payablePayment.findMany({ where: { payableId: id }, select: { method: true, slipFileId: true }, orderBy: { position: "asc" } });
        await checkSlips(tx, payments.map((payment) => ({ method: payment.method, slipFileId: payment.slipFileId })), id);
        const oldLines = await storedLines(tx, id);
        const locked = await lockPurchases(tx, oldLines.map((line) => line.purchaseId));
        const before = holdingOf(stored.status);
        const lines = computeLines(oldLines.map((line) => ({ purchaseId: line.purchaseId, paidAmount: line.paidAmount.toFixed(2), remark: line.remark })), locked, stored.vendorId, stored.currencyCode, ownHolding(before, oldLines));
        await rewriteDocAmounts(tx, oldLines, lines);
        await tx.payable.update({
          where: { id },
          data: { status: PENDING, submittedAt: now, submittedBy: actor.id, submittedByName: actor.name, version: { increment: 1 }, updatedAt: now, updatedBy: actor.id },
        });
        await applyDeltas(tx, counterDeltas(before, oldLines, "reserved", lines), locked, "submit");
        signal = await recordNotification(tx, {
          type: "approval.pending", documentType: TYPE, documentId: id, docNo: stored.docNo, actorId: actor.id, recipients: approvers,
          summary: await notificationSummary(tx, id),
        });
        return stored.docNo;
      }, WRITE_TX);
      emitNotificationSignals([signal]);
      const version = expectedVersion + 1;
      this.logger.log({ event: "payable.submitted", actorId: actor.id, id, docNo, version });
      return { id, version, status: PENDING as "PENDING_APPROVAL", submittedAt: now.toISOString() };
    } catch (error) {
      throw payableErrors.map(error, "submit");
    }
  }

  /**
   * Approve (SA-PA-12): PENDING_APPROVAL → APPROVED; purchases locked in id order; references re-checked (APPROVED, not
   * deleted) and `payable_reserved_amount ≥ line doc` (else `PAYABLE_CHANGED` + `payable.counter_mismatch`); reserved
   * moves to paid. The creator is notified after commit.
   */
  async approve(actorId: string, id: string, expectedVersion: number) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const stored = await lockHeader(tx, id, expectedVersion, (row) => row.status === PENDING ? null : "status");
        const now = new Date();
        await tx.payable.update({ where: { id }, data: { status: "APPROVED", approvedAt: now, approvedBy: actorId, version: { increment: 1 }, updatedAt: now, updatedBy: actorId } });
        const lines = await storedLines(tx, id);
        const locked = await lockPurchases(tx, lines.map((line) => line.purchaseId));
        const invalid = lines.flatMap((line, index) => {
          const purchase = locked.get(line.purchaseId);
          return !purchase || purchase.deletedAt || purchase.status !== "APPROVED" ? [{ path: `lines.${index}.purchaseId`, code: "invalid_reference" }] : [];
        });
        if (invalid.length > 0) throw payableErrors.referenceInvalid(invalid);
        await applyDeltas(tx, counterDeltas("reserved", lines, "paid", lines), locked, "approve");
        const signals = await notifyCreator(tx, stored, actorId, "document.approved");
        return { docNo: stored.docNo, signals };
      }, WRITE_TX);
      emitNotificationSignals(result.signals);
      this.logger.log({ event: "payable.approved", actorId, id, docNo: result.docNo });
      return { id, version: expectedVersion + 1, status: "APPROVED" as const };
    } catch (error) {
      throw payableErrors.map(error, "approve");
    }
  }

  /** Reject (SA-PA-12): PENDING_APPROVAL → REJECTED (final) with the reason; releases the reservation. */
  reject(actor: PayableActor, id: string, expectedVersion: number, reason: string) {
    return this.review(actor, id, expectedVersion, "REJECT", reason);
  }

  /** Revise (SA-PA-12): PENDING_APPROVAL → REVISION_REQUESTED once (`PAYABLE_REVISE_LIMIT` after); the reservation is kept. */
  requestRevision(actor: PayableActor, id: string, expectedVersion: number, note: string) {
    return this.review(actor, id, expectedVersion, "REVISE", note);
  }

  private async review(actor: PayableActor, id: string, expectedVersion: number, action: "REJECT" | "REVISE", note: string) {
    const status = action === "REJECT" ? "REJECTED" : "REVISION_REQUESTED";
    try {
      const signals = await prisma.$transaction(async (tx) => {
        const stored = await lockHeader(tx, id, expectedVersion, (row) => {
          if (row.status !== PENDING) return "status";
          if (action === "REVISE" && row.revisionCount >= REVISE_LIMIT) return "reviseLimit";
          return null;
        });
        const now = new Date();
        await tx.payable.update({
          where: { id },
          data: {
            status, reviewAction: action, reviewNote: note, reviewedAt: now, reviewedBy: actor.id, reviewedByName: actor.name,
            ...(action === "REVISE" ? { revisionCount: { increment: 1 } } : {}),
            version: { increment: 1 }, updatedAt: now, updatedBy: actor.id,
          },
        });
        if (action === "REJECT") {
          const lines = await storedLines(tx, id);
          const locked = await lockPurchases(tx, lines.map((line) => line.purchaseId));
          await applyDeltas(tx, counterDeltas("reserved", lines, null, []), locked, "reject");
        }
        return notifyCreator(tx, stored, actor.id, action === "REJECT" ? "document.rejected" : "document.revision_requested", note);
      }, WRITE_TX);
      emitNotificationSignals(signals);
      const version = expectedVersion + 1;
      // Ids and the note length only, never the note.
      this.logger.log({ event: `payable.${action === "REJECT" ? "rejected" : "revision_requested"}`, actorId: actor.id, id, version, noteLength: note.length });
      return { id, version, status: status as "REJECTED" | "REVISION_REQUESTED" };
    } catch (error) {
      throw payableErrors.map(error, action === "REJECT" ? "reject" : "requestRevision");
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Transaction helpers

/** Document Setup row in effect on the doc date (prefix + separator + running no), else code + 1, 2, 3 … (PY1) */
async function issueNumber(client: Client, docDate: string, lock: boolean) {
  const numbering = await numberingInEffect(client, TYPE, toDbDate(docDate), lock);
  if (!numbering) {
    const runningNo = await nextPlainRunningNo(client, TYPE, lock);
    return { numberingId: null, runningNo, docNo: await plainDocNo(client, TYPE, runningNo) };
  }
  const runningNo = await nextRunningNo(client, TYPE, numbering);
  return { numberingId: numbering.id, runningNo, docNo: formatDocNo(numbering, runningNo) };
}

/**
 * Locks the payable header FOR UPDATE and explains a refusal in the D8 order: missing → NOT_FOUND, deleted →
 * `_DELETED`, status (or revise limit) → `_STATUS_INVALID` / `_REVISE_LIMIT`, then a stale version → `_CHANGED`.
 */
async function lockHeader(tx: Tx, id: string, expectedVersion: number, refuse: (row: HeaderRow) => "status" | "reviseLimit" | null): Promise<HeaderRow> {
  // One statement: the header row locked FOR UPDATE with the columns the flow rules need.
  const [row] = await tx.$queryRaw<HeaderRow[]>`
    SELECT "id"::text AS "id", "doc_no" AS "docNo", "status", "version", "auto_approved" AS "autoApproved", "revision_count"::int AS "revisionCount",
      "deleted_at" AS "deletedAt", "vendor_id"::text AS "vendorId", "currency_code" AS "currencyCode", "created_by" AS "createdBy"
    FROM "partner"."payable" WHERE "id" = ${id}::uuid FOR UPDATE`;
  if (!row) throw payableErrors.notFound();
  if (row.deletedAt) throw payableErrors.deleted();
  const refusal = refuse(row);
  if (refusal === "status") throw payableErrors.statusInvalid();
  if (refusal === "reviseLimit") throw payableErrors.reviseLimit();
  if (row.version !== expectedVersion) throw payableErrors.changed();
  return row;
}

const flowDocOf = (row: HeaderRow) => ({ status: row.status, autoApproved: row.autoApproved, revisionCount: row.revisionCount, deletedAt: row.deletedAt });

/** The vendor must exist and be active; the stored vendor may stay even if it became inactive. */
async function checkVendor(tx: Tx, vendorId: string, storedVendorId: string | null) {
  const vendor = await tx.vendor.findUnique({ where: { id: vendorId }, select: { id: true, code: true, name: true, active: true } });
  if (!vendor || (!vendor.active && vendor.id !== storedVendorId)) throw payableErrors.referenceInvalid([{ path: "vendorId", code: "invalid_reference" }]);
  return vendor;
}

/** Each slip must be a ready `payable.slip` file not linked to a payment of another payable (one bounded query). */
async function checkSlips(tx: Tx, payments: readonly { method: string; slipFileId?: string | null }[], payableId: string | null) {
  const wanted = payments.flatMap((payment, index) => (payment.method === "BANK_TRANSFER" && payment.slipFileId ? [{ index, id: payment.slipFileId }] : []));
  if (wanted.length === 0) return;
  const rows = await tx.$queryRaw<{ id: string; linkedElsewhere: boolean }[]>`
    SELECT f."id"::text AS "id",
      EXISTS (SELECT 1 FROM "partner"."payable_payment" pp WHERE pp."slip_file_id" = f."id" AND (${payableId}::uuid IS NULL OR pp."payable_id" <> ${payableId}::uuid)) AS "linkedElsewhere"
    FROM "partner"."stored_files" f
    WHERE f."id" = ANY(${wanted.map((slip) => slip.id)}::uuid[]) AND f."source_type" = ${SLIP_SOURCE} AND f."status" = 'ready'`;
  const ok = new Set(rows.filter((row) => !row.linkedElsewhere).map((row) => row.id));
  const errors: FieldError[] = wanted.filter((slip) => !ok.has(slip.id)).map((slip) => ({ path: `payments.${slip.index}.slipFileId`, code: "invalid_reference" }));
  if (errors.length > 0) throw payableErrors.referenceInvalid(errors);
}

type StoredLine = LineAmount & { paidAmount: Dec; remark: string; id: string };

async function storedLines(tx: Tx, payableId: string): Promise<StoredLine[]> {
  const rows = await tx.payableLine.findMany({ where: { payableId }, orderBy: { position: "asc" }, select: { id: true, purchaseId: true, paidAmount: true, paidAmountDoc: true, remark: true } });
  return rows.map((row) => ({ id: row.id, purchaseId: row.purchaseId, paidAmount: dec(row.paidAmount), paidAmountDoc: dec(row.paidAmountDoc), remark: row.remark }));
}

/** `SELECT … FOR UPDATE` of the referenced purchases in id order (D5), one statement. */
async function lockPurchases(tx: Tx, ids: readonly string[]): Promise<Map<string, PurchaseRow>> {
  const unique = [...new Set(ids)].sort();
  if (unique.length === 0) return new Map();
  const rows = await tx.$queryRaw<PurchaseRow[]>`
    SELECT "id"::text AS "id", "doc_no" AS "docNo", "status", "vendor_id"::text AS "vendorId", "currency_code" AS "currencyCode",
      "exchange_rate"::text AS "exchangeRate", "grand_total"::text AS "grandTotal", "paid_amount"::text AS "paidAmount",
      "payable_reserved_amount"::text AS "reservedAmount", "deleted_at" AS "deletedAt"
    FROM "partner"."purchase" WHERE "id" = ANY(${unique}::uuid[]) ORDER BY "id" FOR UPDATE`;
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * SA-PA-06 under the purchase locks: references (missing / not APPROVED / deleted / other vendor → `invalid_reference`;
 * foreign without a rate → `rate_missing`, every failing line → `PAYABLE_REFERENCE_INVALID`), then amounts (every line
 * above its outstanding → `PAYABLE_EXCEEDS_OUTSTANDING {outstanding}`; a doc amount of 0.00 → `VALIDATION_ERROR too_small`).
 * `own` = what this payable currently holds per purchase (added back to the outstanding).
 */
export function computeLines(
  input: readonly { purchaseId: string; paidAmount: string; remark: string }[],
  locked: ReadonlyMap<string, PurchaseRow>,
  vendorId: string,
  payableCurrency: string,
  own: ReadonlyMap<string, Dec>,
): ComputedLine[] {
  const references: FieldError[] = [];
  const prepared = input.map((line, index) => {
    const purchase = locked.get(line.purchaseId);
    if (!purchase || purchase.deletedAt || purchase.status !== "APPROVED" || purchase.vendorId !== vendorId) {
      references.push({ path: `lines.${index}.purchaseId`, code: "invalid_reference" });
      return null;
    }
    const rate = lineRate(purchase.currencyCode, payableCurrency, purchase.exchangeRate === null ? null : dec(purchase.exchangeRate));
    if (rate === null) {
      references.push({ path: `lines.${index}.purchaseId`, code: "rate_missing" });
      return null;
    }
    return { line, purchase, rate };
  });
  if (references.length > 0) throw payableErrors.referenceInvalid(references);
  const exceeds: FieldError[] = [];
  const tooSmall: FieldError[] = [];
  const lines: ComputedLine[] = [];
  prepared.forEach((entry, index) => {
    const { line, purchase, rate } = entry!;
    const availDoc = dec(purchase.grandTotal).minus(purchase.paidAmount).minus(purchase.reservedAmount).plus(own.get(purchase.id) ?? 0);
    const paid = dec(line.paidAmount);
    const settled = settleLine(paid, rate, availDoc);
    if (!settled.ok) {
      if (settled.code === "exceeds_outstanding") exceeds.push({ path: `lines.${index}.paidAmount`, code: "exceeds_outstanding", params: { outstanding: money(settled.outstanding) } });
      else tooSmall.push({ path: `lines.${index}.paidAmount`, code: "too_small" });
      return;
    }
    lines.push({ purchaseId: purchase.id, docNo: purchase.docNo, currency: purchase.currencyCode, rate, paidAmount: paid, paidAmountDoc: settled.paidAmountDoc, remark: line.remark });
  });
  if (exceeds.length > 0) throw payableExceedsOutstanding(exceeds);
  if (tooSmall.length > 0) throw validationException(tooSmall);
  return lines;
}

/**
 * company-bank-accounts SA-CBA-07/08: the bank snapshot of the (at most one, method unique) BANK_TRANSFER payment, read in
 * the write transaction: one PK read of the account (incl. soft-deleted); only when it is deleted and this is an update,
 * one more read of the stored BANK_TRANSFER payment (before the payments are replaced). Missing, or deleted and not the
 * stored id → `PAYABLE_REFERENCE_INVALID` `payments.N.bankAccountId` / `invalid_reference`. No BANK_TRANSFER → no query.
 */
async function bankSnapshot(tx: Tx, payments: readonly PayablePaymentInput[], payableId: string | null): Promise<PaymentBankSnapshot | null> {
  const index = payments.findIndex((payment) => payment.method === "BANK_TRANSFER");
  if (index < 0) return null;
  const payment = payments[index] as Extract<PayablePaymentInput, { method: "BANK_TRANSFER" }>;
  const account = await tx.companyBankAccount.findUnique({ where: { id: payment.bankAccountId }, select: PAYMENT_ACCOUNT_SELECT });
  const stored = account?.deletedAt && payableId
    ? await tx.payablePayment.findFirst({ where: { payableId, method: "BANK_TRANSFER" }, select: { bankAccountId: true, bankName: true, bankAccountDetails: true } })
    : null;
  const snapshot = resolveBankSnapshot(account, stored);
  if (!snapshot) throw payableErrors.referenceInvalid([{ path: `payments.${index}.bankAccountId`, code: "invalid_reference" }]);
  return snapshot;
}

/** Lines (one createMany) and payments (one createMany), positions in input order. */
async function writeChildren(tx: Tx, payableId: string, lines: readonly ComputedLine[], payments: readonly PayablePaymentInput[], bank: PaymentBankSnapshot | null) {
  await tx.payableLine.createMany({
    data: lines.map((line, index) => ({
      id: uuidV7(), payableId, position: index + 1, purchaseId: line.purchaseId, purchaseDocNoSnapshot: line.docNo, purchaseCurrencyCode: line.currency,
      exchangeRate: line.rate.toFixed(6), paidAmount: money(line.paidAmount), paidAmountDoc: money(line.paidAmountDoc), remark: line.remark,
    })),
  });
  await tx.payablePayment.createMany({
    data: payments.map((payment, index) => ({
      id: uuidV7(), payableId, position: index + 1, method: payment.method, amount: payment.amount,
      bankName: payment.method === "BANK_TRANSFER" ? bank!.bankName : null,
      bankAccountId: payment.method === "BANK_TRANSFER" ? bank!.bankAccountId : null,
      bankAccountDetails: payment.method === "BANK_TRANSFER" ? bank!.bankAccountDetails : null,
      paidAt: payment.method === "BANK_TRANSFER" ? new Date(payment.paidAt) : null,
      note: payment.method === "CARD" || payment.method === "OTHER" ? payment.note : "",
      slipFileId: payment.method === "BANK_TRANSFER" ? payment.slipFileId : null,
    })),
  });
}

/** Submit re-check: a line whose doc amount changed under the new outstanding (exact settle) is rewritten (one statement). */
async function rewriteDocAmounts(tx: Tx, stored: readonly StoredLine[], computed: readonly ComputedLine[]) {
  const changed = stored.flatMap((line, index) => (computed[index] && !computed[index].paidAmountDoc.eq(line.paidAmountDoc) ? [{ id: line.id, doc: computed[index].paidAmountDoc }] : []));
  if (changed.length === 0) return;
  const values = changed.map((line) => Prisma.sql`(${line.id}::uuid, ${money(line.doc)}::numeric)`);
  await tx.$executeRaw(Prisma.sql`UPDATE "partner"."payable_line" AS l SET "paid_amount_doc" = v.doc FROM (VALUES ${Prisma.join(values)}) AS v(id, doc) WHERE l."id" = v.id`);
}

const counterLogger = new Logger("Payable");

/**
 * One `UPDATE … FROM (VALUES …)` per counter. Before writing, the new values are checked against the locked rows
 * (≥ 0 and paid + reserved ≤ grand total); a miss is a guard bug or drift → `PAYABLE_CHANGED` + log
 * `payable.counter_mismatch` (never reaches the CHECK). `purchase.version` / `updated_*` are not touched.
 */
async function applyDeltas(tx: Tx, deltas: CounterDeltas, locked: ReadonlyMap<string, PurchaseRow>, operation: string) {
  const ids = new Set([...deltas.reserved.keys(), ...deltas.paid.keys()]);
  for (const id of ids) {
    const purchase = locked.get(id);
    if (!purchase) throw new Error("applyDeltas: purchase not locked");
    const reserved = dec(purchase.reservedAmount).plus(deltas.reserved.get(id) ?? 0);
    const paid = dec(purchase.paidAmount).plus(deltas.paid.get(id) ?? 0);
    if (reserved.lt(0) || paid.lt(0) || reserved.plus(paid).gt(purchase.grandTotal)) {
      counterLogger.error({ event: "payable.counter_mismatch", operation, purchaseId: id });
      throw payableErrors.changed();
    }
  }
  for (const [column, map] of [["payable_reserved_amount", deltas.reserved], ["paid_amount", deltas.paid]] as const) {
    if (map.size === 0) continue;
    const values = [...map].map(([id, delta]) => Prisma.sql`(${id}::uuid, ${delta.toFixed(2)}::numeric)`);
    const target = Prisma.raw(`"${column}"`);
    await tx.$executeRaw(Prisma.sql`UPDATE "partner"."purchase" AS p SET ${target} = p.${target} + v.delta FROM (VALUES ${Prisma.join(values)}) AS v(id, delta) WHERE p."id" = v.id`);
  }
}

/** Display-only notification summary (vendor, grand total, company currency). */
async function notificationSummary(tx: Tx, id: string) {
  const row = await tx.payable.findUnique({ where: { id }, select: { vendorNameSnapshot: true, grandTotal: true, currencyCode: true } });
  return row ? { partyName: row.vendorNameSnapshot, amount: money(row.grandTotal), currency: row.currencyCode } : {};
}

async function notifyCreator(tx: Tx, stored: HeaderRow, actorId: string, type: CreatorNotificationType, reason?: string): Promise<NotificationSignal[]> {
  const signal = await recordNotification(tx, {
    type, documentType: TYPE, documentId: stored.id, docNo: stored.docNo, actorId,
    recipients: creatorRecipient(stored.createdBy, actorId),
    summary: { ...(await notificationSummary(tx, stored.id)), ...(reason ? { reason } : {}) },
  });
  return [signal];
}

function sum(values: readonly Dec[]): Dec {
  return values.reduce((total, value) => total.plus(value), dec(0));
}

// ---------------------------------------------------------------------------------------------------------------
// List cursor: base64url JSON {d: doc date, c: created at, i: id, v: 1} (+ o:"a" for oldest), common/daybook.ts.

export function encodeListCursor(docDate: string, createdAt: string, id: string): string {
  return encodeDaybookCursor({ docDate, createdAt, id });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalidCursor = () => validationException([{ path: "cursor", code: "invalid" }]);

function parseCursorJson(value: string): Record<string, unknown> {
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(value)) throw invalidCursor();
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw invalidCursor();
    return parsed as Record<string, unknown>;
  } catch {
    throw invalidCursor();
  }
}

/** A newest-first list cursor (the list itself decodes with its `sort`). */
export function decodeListCursor(value: string): { docDate: string; createdAt: string; id: string } {
  return decodeDaybookCursor(value, "newest", 300);
}

// ---------------------------------------------------------------------------------------------------------------
// Outstanding picker (SA-PA-13). Cursor: base64url JSON {s: sort, v: sort value, i: id, k: 2}, strictly decoded.

type OutstandingDbRow = {
  id: string; docNo: string; docDate: string; dueDate: string; ref: string; currency: string; rate: string;
  grandTotalDoc: string; outstandingDoc: string; grandTotal: string; outstanding: string;
};

const OUTSTANDING_KEYS: Record<OutstandingSort, { column: string; value: (row: OutstandingDbRow) => string }> = {
  docDate: { column: `"docDate"`, value: (row) => row.docDate },
  dueDate: { column: `"dueDate"`, value: (row) => row.dueDate },
  docNo: { column: `"docNo"`, value: (row) => row.docNo },
  grandTotal: { column: `"grandTotalNum"`, value: (row) => dec(row.grandTotal).toFixed(2) },
  outstanding: { column: `"outstandingNum"`, value: (row) => dec(row.outstanding).toFixed(2) },
};

const VALUE_SHAPE: Record<OutstandingSort, RegExp> = {
  docDate: /^\d{4}-\d{2}-\d{2}$/,
  dueDate: /^\d{4}-\d{2}-\d{2}$/,
  docNo: /^[\s\S]{1,40}$/,
  grandTotal: /^\d{1,20}\.\d{2}$/,
  outstanding: /^\d{1,20}\.\d{2}$/,
};

export function encodeOutstandingCursor(sort: OutstandingSort, value: string, id: string): string {
  return Buffer.from(JSON.stringify({ s: sort, v: value, i: id, k: 2 }), "utf8").toString("base64url");
}

export function decodeOutstandingCursor(value: string, sort: OutstandingSort): { value: string; id: string } {
  const body = parseCursorJson(value);
  const keys = Object.keys(body).sort().join(",");
  if (keys !== "i,k,s,v" || body.k !== 2 || body.s !== sort || typeof body.v !== "string" || !VALUE_SHAPE[sort].test(body.v)
    || typeof body.i !== "string" || !UUID.test(body.i)) throw invalidCursor();
  return { value: body.v, id: body.i };
}

function keyValue(sort: OutstandingSort, value: string): Prisma.Sql {
  if (sort === "docDate" || sort === "dueDate") return Prisma.sql`${value}::text`;
  if (sort === "docNo") return Prisma.sql`${value}::text`;
  return Prisma.sql`${value}::numeric`;
}

/**
 * The picker's base set (bound parameters only): the vendor's live APPROVED purchases with an outstanding > 0 on the
 * partial index predicate, joined to the company currency for the rate; foreign purchases without a rate excluded.
 * With `payableId`, that payable's purchases are included too and its own holding (REVISION_REQUESTED or
 * auto-approved APPROVED) is added back.
 */
function outstandingBase(input: PayableOutstandingInput): Prisma.Sql {
  const filters: Prisma.Sql[] = [];
  if (input.q) {
    const pattern = `%${escapeLike(input.q)}%`;
    filters.push(Prisma.sql`(p."doc_no" ILIKE ${pattern} ESCAPE '\\' OR p."ref" ILIKE ${pattern} ESCAPE '\\')`);
  }
  if (input.from) filters.push(Prisma.sql`p."doc_date" >= ${input.from}::date`);
  if (input.to) filters.push(Prisma.sql`p."doc_date" <= ${input.to}::date`);
  const extra = filters.length > 0 ? Prisma.sql`AND ${Prisma.join(filters, " AND ")}` : Prisma.empty;
  const payableId = input.payableId ?? null;
  const own = payableId
    ? Prisma.sql`(SELECT l."purchase_id", sum(CASE WHEN h."status" = 'REVISION_REQUESTED' OR (h."status" = 'APPROVED' AND h."auto_approved") THEN l."paid_amount_doc" ELSE 0 END) AS doc
        FROM "partner"."payable_line" l JOIN "partner"."payable" h ON h."id" = l."payable_id"
        WHERE l."payable_id" = ${payableId}::uuid AND h."deleted_at" IS NULL AND h."vendor_id" = ${input.vendorId}::uuid
        GROUP BY l."purchase_id")`
    : Prisma.sql`(SELECT NULL::uuid AS "purchase_id", 0::numeric AS doc WHERE false)`;
  const open = payableId
    ? Prisma.sql`(p."paid_amount" + p."payable_reserved_amount" < p."grand_total" OR o."purchase_id" IS NOT NULL)`
    : Prisma.sql`p."paid_amount" + p."payable_reserved_amount" < p."grand_total"`;
  return Prisma.sql`
    SELECT x.*, round(x."grandTotalDocNum" * x."rateNum", 2) AS "grandTotalNum", round(x."outstandingDocNum" * x."rateNum", 2) AS "outstandingNum",
      round(x."grandTotalDocNum" * x."rateNum", 2)::text AS "grandTotal", round(x."outstandingDocNum" * x."rateNum", 2)::text AS "outstanding"
    FROM (
      SELECT p."id", p."doc_no" AS "docNo", to_char(p."doc_date", 'YYYY-MM-DD') AS "docDate", to_char(p."due_date", 'YYYY-MM-DD') AS "dueDate",
        p."ref", p."currency_code" AS "currency",
        CASE WHEN p."currency_code" = c."currency_code" THEN 1::numeric ELSE p."exchange_rate" END AS "rateNum",
        (CASE WHEN p."currency_code" = c."currency_code" THEN 1::numeric ELSE p."exchange_rate" END)::text AS "rate",
        p."grand_total" AS "grandTotalDocNum", p."grand_total"::text AS "grandTotalDoc",
        (p."grand_total" - p."paid_amount" - p."payable_reserved_amount" + COALESCE(o.doc, 0)) AS "outstandingDocNum",
        (p."grand_total" - p."paid_amount" - p."payable_reserved_amount" + COALESCE(o.doc, 0))::text AS "outstandingDoc"
      FROM "partner"."purchase" p
      CROSS JOIN (SELECT "currency_code" FROM "partner"."company_profile" WHERE "id" = ${COMPANY_PROFILE_ID}) c
      LEFT JOIN ${own} o ON o."purchase_id" = p."id"
      WHERE p."vendor_id" = ${input.vendorId}::uuid AND p."status" = 'APPROVED' AND p."deleted_at" IS NULL AND ${open}
        AND (p."currency_code" = c."currency_code" OR p."exchange_rate" IS NOT NULL) ${extra}
    ) x`;
}

export type { Holding };
