import { Injectable } from "@nestjs/common";
import type { Tx } from "../common/persistence";
import type { FlowPrincipal } from "../approval-setting/approval-flow";
import { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";
import { CustomerStockDocument, type CustomerStockInput } from "./customer-stock-document";
import type { DocumentActor, DocumentDaybookCountsInput } from "./document-engine";
import type { MemoReceiveListInput } from "./memo-schemas";
import { LINE_PHOTO_DOCUMENTS } from "./line-photos";
import { loadMasterPrintDetail, MASTER_PRINT_SPECS, type PrintDetailResult } from "../common/print-detail";

/**
 * An auto-approved Memo Out is used once any Memo Out Return line names one of its lines (approval-setup "Effects and
 * their reversal"). Soft-deleted returns count too: their lines keep the RESTRICT foreign key to `memo_out_line`, so the
 * edit (which replaces the lines) could not proceed. Live documents are named first, oldest first. sale SA rev 2 / ADR-0069 D4
 * (SQ-SL-10): a Memo Out a Sale took stones from (`memo_out_line.sold_*` > 0) is used too, named by the newest applied Sale
 * (as Reserve, `MEMO_OUT_IN_USE {usedBy: Sale No.}`). One statement (two indexed probes).
 */
export async function memoOutUsedBy(client: Tx | typeof prisma, id: string): Promise<string | null> {
  const [row] = await client.$queryRaw<{ doc_no: string }[]>(Prisma.sql`
    SELECT doc_no FROM (
      (SELECT CASE WHEN h.deleted_at IS NOT NULL THEN h.doc_no || ' (deleted)' ELSE h.doc_no END AS doc_no, 0 AS k, (h.deleted_at IS NOT NULL) AS d, h.created_at AS t
        FROM "partner"."memo_out_return_line" l
        JOIN "partner"."memo_out_line" o ON o.id = l.memo_out_line_id
        JOIN "partner"."memo_out_return" h ON h.id = l.memo_out_return_id
        WHERE o.memo_out_id = ${id}::uuid
        ORDER BY (h.deleted_at IS NOT NULL), h.created_at
        LIMIT 1)
      UNION ALL
      (SELECT c.sale_doc_no, 1, false, c.applied_at
        FROM "partner"."memo_out_line" o
        JOIN (SELECT cl.sale_id, cl.memo_out_line_id FROM "partner"."sale_consumption_line" cl WHERE cl.memo_out_line_id IS NOT NULL
              UNION ALL SELECT ol.sale_id, ol.memo_out_line_id FROM "partner"."sale_consumption_own_line" ol WHERE ol.memo_out_line_id IS NOT NULL) u ON u.memo_out_line_id = o.id
        JOIN "partner"."sale_consumption" c ON c.sale_id = u.sale_id
        WHERE o.memo_out_id = ${id}::uuid AND (o.sold_pcs > 0 OR o.sold_weight_ct > 0)
        ORDER BY c.applied_at DESC
        LIMIT 1)
    ) used ORDER BY d, k, t LIMIT 1`);
  return row?.doc_no ?? null;
}

/**
 * memo-out SA rev 2 / ADR-0033 rev 2 (owner 2026-10-31): Document Setup key `memo-out` and the approval flow of
 * approval-setup ADR-0050. Lines picked From Stock name a Memo Stock item, and approval moves their quantity from pending
 * into Reserve. Since memo-out rev 3 every line comes From Stock (the schema refuses a line without `memoStockId`). The
 * rules live in the shared customer stock document, also used by Reserve; Memo Out Return reuses its customer party and
 * options.
 */
const memoOut = new CustomerStockDocument({
  code: "MEMO_OUT",
  entity: "MemoOut",
  table: "memo_out",
  document: "memoOut",
  transactionKey: "memo-out",
  event: "memo_out",
  model: "memoOut",
  lineModel: "memoOutLine",
  chargeModel: "memoOutCharge",
  parentKey: "memoOutId",
  approvalType: "memo-out",
  usedBy: memoOutUsedBy,
  holdType: "memo-out",
  photos: LINE_PHOTO_DOCUMENTS.memoOut,
});

export const memoOutErrors = memoOut.errors;
export const memoOutPendingShort = memoOut.pendingShort;
export { customerDocumentOptions, customerParty, type CustomerOut, type CustomerStockDetail as MemoOutDetail } from "./customer-stock-document";

@Injectable()
export class MemoOutService {
  list(input: MemoReceiveListInput) {
    return memoOut.list(input);
  }
  /** export-print SA rev 1 api-contract §3 (BE-EP-003): Daybook Report · Detail; 2 statements (headers, lines). */
  printDetail(ids: readonly string[]): Promise<PrintDetailResult> {
    return loadMasterPrintDetail(prisma, MASTER_PRINT_SPECS.memoOut, ids);
  }

  /** daybook-filters SA-DBK-09: chip counts (period + party), one grouped statement in the engine. */
  daybookCounts(input: DocumentDaybookCountsInput) {
    return memoOut.daybookCounts(input);
  }
  get(id: string, viewer: FlowPrincipal | null = null) {
    return memoOut.get(id, viewer);
  }
  nextNumber(docDate: string) {
    return memoOut.nextNumber(docDate);
  }
  create(actorId: string, input: CustomerStockInput, viewer: FlowPrincipal | null = null) {
    return memoOut.create(actorId, input, viewer);
  }
  update(actorId: string, id: string, expectedVersion: number, input: CustomerStockInput, viewer: FlowPrincipal | null = null) {
    return memoOut.update(actorId, id, expectedVersion, input, viewer);
  }
  delete(actorId: string, id: string, expectedVersion: number) {
    return memoOut.delete(actorId, id, expectedVersion);
  }
  /** transaction-soft-delete D6 / approval-setup G3. */
  restore(actorId: string, id: string, expectedVersion: number) {
    return memoOut.restore(actorId, id, expectedVersion);
  }
  submit(actor: DocumentActor, id: string, expectedVersion: number) {
    return memoOut.submit(actor, id, expectedVersion);
  }
  approve(actorId: string, id: string, expectedVersion: number) {
    return memoOut.approve(actorId, id, expectedVersion);
  }

  /** Go-live command (ADR-0050 D7): the same approve inside the caller's transaction. */
  approveWithin(tx: Tx, actorId: string, id: string, expectedVersion: number) {
    return memoOut.approveWithin(tx, actorId, id, expectedVersion);
  }
  reject(actor: DocumentActor, id: string, expectedVersion: number, reason: string) {
    return memoOut.reject(actor, id, expectedVersion, reason);
  }
  requestRevision(actor: DocumentActor, id: string, expectedVersion: number, note: string) {
    return memoOut.requestRevision(actor, id, expectedVersion, note);
  }
  options(includeCustomerId?: string) {
    return memoOut.options(includeCustomerId);
  }
}
