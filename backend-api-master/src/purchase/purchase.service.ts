import { Injectable } from "@nestjs/common";
import { validationException, type FieldError } from "../common/errors";
import type { Tx } from "../common/persistence";
import type { FlowPrincipal } from "../approval-setting/approval-flow";
import { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";
import { TradeDocumentEngine, type DocumentActor, type DocumentDaybookCountsInput, type DocumentEffects, type LineHook, type TradeDocumentInput } from "../trade-document/document-engine";
import { vendorDocumentOptions, vendorParty, type VendorOut } from "../trade-document/memo-out-return.service";
import { purchaseOrderLines } from "./purchase-pickers";
import { lockSourceHeaders } from "../trade-document/source-lock";
import { completeSourceLines, giveBackForPurchase, memoLineRange, purchaseOrderAvailable, takeForPurchase, type PreparedInput, type SoldPart } from "./purchase-stock";
import { purchaseErrors, purchasePendingShort } from "./purchase.errors";
import { allocGiveBacks, expandLotTakes, writePurchaseAllocs } from "./purchase-lots";
import { refuseNewItemReferences } from "../trade-document/stock-lines";
import type { LineMemoGroup, PurchaseInput, PurchaseLineSource, PurchaseListInput, PurchaseOrderLinesInput, PurchaseStatus } from "./purchase.schemas";
import { LINE_PHOTO_DOCUMENTS, withLinePhotos } from "../trade-document/line-photos";
import { activeLocationNames, checkLineLocations } from "../location-master/location-master.service";
import { loadMasterPrintDetail, MASTER_PRINT_SPECS, type PrintDetailResult } from "../common/print-detail";

/** Statuses in which the lines show their current range (`limit*` / `min*`): the purchase can still be saved. */
const LIMITED: readonly string[] = ["DRAFT", "REVISION_REQUESTED"];
type Row = Record<string, unknown>;
type Dec = Prisma.Decimal;

/**
 * The engine's shared input shape. The engine types every line as a MANUAL quotation line, but it writes `line.source`
 * as given, so Purchase lines (STOCK / PURCHASE_ORDER / MANUAL) pass through it at run time unchanged.
 */
type EngineInput = TradeDocumentInput & { vendorId: string; addressId: string };
const asEngine = (input: PurchaseInput) => input as unknown as EngineInput;

type StoredMemoStock = { receivedDocNo: string; pendingPcs: number; pendingWeightCt: Dec; soldPcs: number; soldWeightCt: Dec; purchasedPcs: number; purchasedWeightCt: Dec };
type StoredPoLine = { position: number; pcs: number; weightCt: Dec; purchasedPcs: number; purchasedWeightCt: Dec; document: { id: string; docNo: string } };

/**
 * purchase SA rev 1 / ADR-0042 (owner 2026-11-04): a vendor document shaped like Purchase Order whose lines come from
 * Memo Stock, an approved PO line or are keyed in. Document Setup key `purchase` (`PU`). With approval ON, Save checks
 * availability and moves no stock (SA default D2) and Approve cuts it under row locks (`takeForPurchase`); with approval
 * OFF, Save cuts it at once (auto-approved, ADR-0050 D4).
 */
@Injectable()
export class PurchaseService {
  /**
   * SA-PU-02/10 (ADR-0051, owner 2026-11-13): writes the source columns, keeps a saved line's id and sets the PO line's
   * stone code id after the engine's stone-code check. Only a STOCK line carries a Stock ID (the Memo Stock item's);
   * MANUAL / PURCHASE_ORDER lines store NULL until Load to Stock issues one. Purchase never takes a number from the
   * shared `memo_stock_id_counter` (Memo Receive is its only caller).
   */
  private readonly lines: LineHook<EngineInput> = {
    storedSelect: { id: true },
    assign: async (_tx, engineInput, stored) => {
      const input = engineInput as unknown as PreparedInput;
      const kept = new Set((stored ?? []).map((line) => line.id as string));
      const errors: FieldError[] = input.lines.flatMap((line, index) => (line.id && !kept.has(line.id) ? [{ path: `lines.${index}.id`, code: "unknown_line" }] : []));
      if (errors.length > 0) throw validationException(errors);
      return input.lines.map((line) => ({
        ...(line.id ? { id: line.id } : {}),
        memoStockId: line.source === "STOCK" ? (line.memoStockId ?? null) : null,
        // ADR-0055 D4: a lot line stores its key and the group size; it has no Stock ID.
        lotKey: line.source === "STOCK" && !line.memoStockId ? (line.lotKey ?? null) : null,
        stockCount: line.source === "STOCK" && !line.memoStockId && line.lotKey ? (line.stockCount ?? null) : null,
        memoGroup: line.source === "STOCK" ? line.memoGroup : null,
        purchaseOrderLineId: line.source === "PURCHASE_ORDER" ? line.purchaseOrderLineId : null,
        stockId: line.source === "STOCK" && line.memoStockId ? line.sourceStockId : null,
        ...(line.source === "PURCHASE_ORDER" ? { stoneCodeId: line.copiedStoneCodeId ?? null } : {}),
      }));
    },
    output: (line, base) => {
      const { outstandingPcs: _pcs, outstandingWeightCt: _weight, ...rest } = base;
      const memoStock = line.memoStock as StoredMemoStock | null | undefined;
      const poLine = line.purchaseOrderLine as StoredPoLine | null | undefined;
      const group = line.memoGroup as LineMemoGroup | null;
      // SA-PU-26: the row range while pending (min = the Sold part for SOLD / MERGED lines, ADR-0043).
      const range = memoStock && group ? memoLineRange(memoStock, group) : poLine ? { min: null, max: purchaseOrderAvailable(poLine) } : null;
      const limit = range?.max ?? null;
      const min = range?.min ?? null;
      const soldPartWeight = line.soldPartWeightCt as Dec | null | undefined;
      return {
        ...rest,
        source: line.source as PurchaseLineSource,
        memoStockId: (line.memoStockId as string | null) ?? null,
        memoGroup: group ?? null,
        purchaseOrderLineId: (line.purchaseOrderLineId as string | null) ?? null,
        // Owner Q-LOT-10: no Stock ID to the browser (null, then removed after FE-LOT-006).
        stockId: null,
        lotKey: (line.lotKey as string | null) ?? null,
        allocated: ((line._count as { allocs?: number } | undefined)?.allocs ?? 0) > 0,
        photoIds: [],
        memoReceive: memoStock ? { docNo: memoStock.receivedDocNo } : null,
        purchaseOrder: poLine ? { id: poLine.document.id, docNo: poLine.document.docNo, position: poLine.position } : null,
        limitPcs: limit ? limit.pcs : null,
        limitWeightCt: limit ? limit.weightCt.toFixed(3) : null,
        minPcs: min ? min.pcs : null,
        minWeightCt: min ? min.weightCt.toFixed(3) : null,
        soldPartPcs: (line.soldPartPcs as number | null | undefined) ?? null,
        soldPartWeightCt: soldPartWeight ? soldPartWeight.toFixed(3) : null,
      };
    },
    result: (assigned) => ({ stockIds: assigned.map((line) => (line.stockId as string | null) ?? null) }),
    // SA-PU-16: the sources' current availability, read with the lines (one batched primary-key query per relation).
    lineInclude: {
      _count: { select: { allocs: true } },
      memoStock: { select: { receivedDocNo: true, pendingPcs: true, pendingWeightCt: true, soldPcs: true, soldWeightCt: true, purchasedPcs: true, purchasedWeightCt: true } },
      purchaseOrderLine: { select: { position: true, pcs: true, weightCt: true, purchasedPcs: true, purchasedWeightCt: true, document: { select: { id: true, docNo: true } } } },
    },
  };

  /**
   * Effects (SA-PU-09 / ADR-0043; approval-setup "Effects and their reversal"): `takeForPurchase` locks memo_stock then
   * purchase_order_line rows in id order, guards and cuts (`PURCHASE_PENDING_SHORT` rolls back), and each MERGED line
   * records its Sold part. The reversal gives all of it back through `giveBackForPurchase` (same locks, exact inverse,
   * Sold parts cleared). A Purchase is never "used" until Load to Stock exists; the balance checks guard the reversal.
   */
  private readonly effects: DocumentEffects = {
    apply: async (tx, doc, _actorId, now) => {
      const document = await tx.purchase.findUniqueOrThrow({
        where: { id: doc.id },
        select: {
          vendorId: true, currencyCode: true,
          lines: { orderBy: { position: "asc" }, select: { id: true, source: true, memoStockId: true, lotKey: true, memoGroup: true, purchaseOrderLineId: true, pcs: true, weightCt: true, stockId: true } },
        },
      });
      const scope = { vendorId: document.vendorId, currency: document.currencyCode };
      // ADR-0055 D5 / ADR-0043 per lot: lot lines are split FIFO into per-item SOLD / IN_STOCK takes under one lock.
      const lotLines = document.lines.flatMap((line, index) => (line.source === "STOCK" && !line.memoStockId && line.lotKey && line.memoGroup
        ? [{ lineId: line.id, index, lotKey: line.lotKey, memoGroup: line.memoGroup as "SOLD" | "IN_STOCK" | "MERGED", pcs: line.pcs, weight: line.weightCt }] : []));
      const lots = await expandLotTakes(tx, scope, lotLines, purchasePendingShort);
      const takes = [...document.lines.flatMap((line, index) => (line.lotKey && !line.memoStockId ? [] : [{ ...line, index }])), ...lots.takes];
      const { soldParts, ...moved } = await takeForPurchase(tx, scope, takes, purchasePendingShort, now);
      await writeSoldParts(tx, document.lines.map((line) => line.id), [...soldParts, ...lots.soldParts]);
      // Allocation (audit, exact reversal): lot lines' split rows; legacy item lines one row per part.
      const legacyAllocs = document.lines.flatMap((line, index) => {
        if (line.source !== "STOCK" || !line.memoStockId || !line.stockId) return [];
        const merged = soldParts.find((part) => part.index === index);
        const parts = line.memoGroup === "MERGED" && merged
          ? [{ part: "SOLD" as const, pcs: merged.pcs, weight: merged.weightCt }, { part: "IN_STOCK" as const, pcs: line.pcs - merged.pcs, weight: line.weightCt.minus(merged.weightCt) }]
          : [{ part: (line.memoGroup === "SOLD" ? "SOLD" : "IN_STOCK") as "SOLD" | "IN_STOCK", pcs: line.pcs, weight: line.weightCt }];
        return parts.filter((part) => part.pcs > 0 || part.weight.gt(0)).map((part, seq) => ({ lineId: line.id, seq: seq + 1, memoStockId: line.memoStockId!, stockId: line.stockId!, ...part }));
      });
      await writePurchaseAllocs(tx, document.lines.filter((line) => line.source === "STOCK").map((line) => line.id), [...legacyAllocs, ...lots.allocs]);
      return { result: { lineCount: document.lines.length }, log: { lineCount: document.lines.length, ...moved } };
    },
    reverse: async (tx, doc, now) => {
      const lines = await tx.purchaseLine.findMany({
        where: { purchaseId: doc.id },
        orderBy: { position: "asc" },
        select: { id: true, source: true, memoStockId: true, lotKey: true, memoGroup: true, purchaseOrderLineId: true, pcs: true, weightCt: true, soldPartPcs: true, soldPartWeightCt: true },
      });
      // ADR-0055: a lot line gives back exactly its stored allocation (per item and part).
      const lotLines = lines.flatMap((line, index) => (line.lotKey && !line.memoStockId ? [{ id: line.id, index }] : []));
      const giveBacks = [...lines.flatMap((line, index) => (line.lotKey && !line.memoStockId ? [] : [{ ...line, index }])), ...(await allocGiveBacks(tx, lotLines))];
      await giveBackForPurchase(tx, giveBacks, () => purchaseErrors.inUse(null), now);
      await tx.$executeRaw`DELETE FROM "partner"."purchase_line_alloc" WHERE line_id = ANY(${lines.map((line) => line.id)}::uuid[])`;
      await tx.purchaseLine.updateMany({ where: { purchaseId: doc.id, memoGroup: "MERGED" }, data: { soldPartPcs: null, soldPartWeightCt: null } });
    },
    // ADR-0052 D9 (BE-LS-005): a Purchase is used once an applied Load to Stock took any of its lines (loaded > 0);
    // edit / delete then answer PURCHASE_IN_USE {usedBy: "Load to Stock"}. Drafts / pending loads hold nothing.
    // ADR-0061 D7 / SA-PA-14: also while a live, non-rejected payable line references it (drafts included).
    usedBy: purchaseUsedBy,
  };

  private readonly engine = new TradeDocumentEngine<EngineInput, VendorOut, PurchaseStatus>({
    document: "purchase",
    transactionKey: "purchase",
    event: "purchase",
    model: "purchase",
    lineModel: "purchaseLine",
    chargeModel: "purchaseCharge",
    parentKey: "purchaseId",
    errors: purchaseErrors,
    party: vendorParty<EngineInput>(purchaseErrors),
    approvalType: "purchase",
    effects: this.effects,
    prepare: async (tx, input, documentId) => {
      await refuseNewItemReferences(tx, "purchase", documentId, (input as unknown as PurchaseInput).lines);
      const completed = (await completeSourceLines(tx, input as unknown as PurchaseInput)) as unknown as PurchaseInput;
      // location-master SA-LM-05: typed (MANUAL) rows choose an active master name; copied rows keep theirs.
      const lines = await checkLineLocations(tx, completed.lines, (line) => line.source === "MANUAL", async () =>
        documentId ? (await tx.purchaseLine.findMany({ where: { purchaseId: documentId }, select: { location: true } })).map((line) => line.location) : []);
      return { ...completed, lines } as unknown as EngineInput;
    },
    // INV-20261111-002 F1: the named POs FOR SHARE before prepare / line writes when the Save applies effects.
    lockSources: async (tx, input) => {
      await lockSourceHeaders(tx, "purchaseOrder", (input as unknown as PurchaseInput).lines.flatMap((line) => (line.source === "PURCHASE_ORDER" && line.purchaseOrderLineId ? [line.purchaseOrderLineId] : [])));
    },
    lineHook: withLinePhotos(LINE_PHOTO_DOCUMENTS.purchase, this.lines),
    detailExtra: (row: Row) => ({
      approvedAt: row.approvedAt ? (row.approvedAt as Date).toISOString() : null,
      approvedBy: (row.approvedBy as string | null) ?? null,
      ...payableAmounts(row),
    }),
    // ADR-0061 SA-PA-21: the payable counters on every list row (purchase currency).
    listExtra: { select: { paidAmount: true, payableReservedAmount: true }, output: payableAmounts },
  });

  list(input: PurchaseListInput) {
    return this.engine.list(input);
  }
  /** export-print SA rev 1 api-contract §3 (BE-EP-003): Daybook Report · Detail; 2 statements (headers, lines). */
  printDetail(ids: readonly string[]): Promise<PrintDetailResult> {
    return loadMasterPrintDetail(prisma, MASTER_PRINT_SPECS.purchase, ids);
  }

  /** daybook-filters SA-DBK-09: chip counts (period + party), one grouped statement in the engine. */
  daybookCounts(input: DocumentDaybookCountsInput) {
    return this.engine.daybookCounts(input);
  }

  /** SA-PU-16/26: `limit*` / `min*` only while the purchase can still be changed (DRAFT / REVISION_REQUESTED). */
  async get(id: string, viewer: FlowPrincipal | null = null): Promise<PurchaseDetail> {
    const detail = (await this.engine.get(id, viewer)) as unknown as PurchaseDetail;
    if (LIMITED.includes(detail.status)) return detail;
    return { ...detail, lines: detail.lines.map((line) => ({ ...line, limitPcs: null, limitWeightCt: null, minPcs: null, minWeightCt: null })) };
  }

  nextNumber(docDate: string) {
    return this.engine.nextNumber(docDate);
  }
  create(actorId: string, input: PurchaseInput, viewer: FlowPrincipal | null = null) {
    return this.engine.create(actorId, asEngine(input), viewer) as Promise<unknown> as Promise<{ id: string; docNo: string; version: number; stockIds: (string | null)[]; status: string; autoApproved: boolean }>;
  }
  update(actorId: string, id: string, expectedVersion: number, input: PurchaseInput, viewer: FlowPrincipal | null = null) {
    return this.engine.update(actorId, id, expectedVersion, asEngine(input), viewer) as Promise<unknown> as Promise<{ id: string; version: number; stockIds: (string | null)[]; status: string; autoApproved: boolean }>;
  }
  /** SA-PU-08 / ADR-0045 D4 / ADR-0050: soft delete; an auto-approved purchase gives its stock back first. */
  delete(actorId: string, id: string, expectedVersion: number) {
    return this.engine.delete(actorId, id, expectedVersion);
  }
  /** transaction-soft-delete D6 / approval-setup G3. */
  restore(actorId: string, id: string, expectedVersion: number) {
    return this.engine.restore(actorId, id, expectedVersion);
  }
  submit(actor: DocumentActor, id: string, expectedVersion: number) {
    return this.engine.submit(actor, id, expectedVersion);
  }
  /** SA-PU-09 in one `WRITE_TX`: the guarded status update, then the stock cut above. */
  approve(actorId: string, id: string, expectedVersion: number) {
    return this.engine.approve(actorId, id, expectedVersion) as Promise<{ id: string; version: number; status: "APPROVED"; lineCount: number }>;
  }

  /** Go-live command (ADR-0050 D7): the same approve inside the caller's transaction. */
  approveWithin(tx: Tx, actorId: string, id: string, expectedVersion: number) {
    return this.engine.approveWithin(tx, actorId, id, expectedVersion);
  }
  reject(actor: DocumentActor, id: string, expectedVersion: number, reason: string) {
    return this.engine.reject(actor, id, expectedVersion, reason);
  }
  requestRevision(actor: DocumentActor, id: string, expectedVersion: number, note: string) {
    return this.engine.requestRevision(actor, id, expectedVersion, note);
  }

  /** `purchaseOrder.options` shape (stone lists with codes) plus `numbering` for Document Setup key `purchase`. */
  async options(includeVendorId?: string) {
    try {
      const [options, setup, locations] = await Promise.all([
        vendorDocumentOptions(includeVendorId),
        prisma.documentSetup.findUnique({ where: { transactionKey: "purchase" }, select: { transactionKey: true } }),
        activeLocationNames(),
      ]);
      // location-master SA-LM-04: the Location dropdown's choices (active names, ≤ 500).
      return { ...options, numbering: { configured: setup !== null }, locations };
    } catch (error) {
      throw purchaseErrors.map(error, "options");
    }
  }

  purchaseOrderLines(input: PurchaseOrderLinesInput) {
    return purchaseOrderLines(input);
  }
}

/**
 * SA-PU-25: records the Sold part each MERGED line took first (one `UPDATE … FROM (VALUES …)`, bound parameters only),
 * inside the approve transaction. `lineIds` are the purchase lines in position order.
 */
async function writeSoldParts(tx: Prisma.TransactionClient, lineIds: string[], soldParts: SoldPart[]) {
  if (soldParts.length === 0) return;
  const rows = soldParts.map((part) => Prisma.sql`(${lineIds[part.index]}::uuid, ${part.pcs}::int, ${part.weightCt.toFixed(3)}::numeric)`);
  await tx.$executeRaw(Prisma.sql`
    UPDATE "partner"."purchase_line" AS l
    SET sold_part_pcs = r.pcs, sold_part_weight_ct = r.weight
    FROM (VALUES ${Prisma.join(rows)}) AS r(id, pcs, weight)
    WHERE l.id = r.id`);
}

type EngineDetail = Awaited<ReturnType<TradeDocumentEngine<EngineInput, VendorOut, PurchaseStatus>["get"]>>;
type EngineLineOut = Omit<EngineDetail["lines"][number], "outstandingPcs" | "outstandingWeightCt" | "source" | "photoIds">;
/** api-contract `PurchaseLine` (the line hook shapes the engine output at run time). */
export type PurchaseLineOut = EngineLineOut & {
  source: PurchaseLineSource;
  memoStockId: string | null;
  memoGroup: LineMemoGroup | null;
  purchaseOrderLineId: string | null;
  /** Always null (owner 2026-11-21 Q3: Purchase hides the Stock ID; the lot key and the allocated flag replace it). */
  stockId: string | null;
  /** ADR-0055 D4: the Memo Stock lot a STOCK line names; null on MANUAL / PURCHASE_ORDER lines and on legacy item lines. */
  lotKey: string | null;
  /** ADR-0055 D5: true once the applied line has its per-Stock-ID allocation (server-side only). */
  allocated: boolean;
  /** ADR-0048: the line's photos in order (the photo hook replaces the `[]` this hook writes). */
  photoIds: string[];
  memoReceive: { docNo: string } | null;
  purchaseOrder: { id: string; docNo: string; position: number } | null;
  limitPcs: number | null;
  limitWeightCt: string | null;
  minPcs: number | null;
  minWeightCt: string | null;
  soldPartPcs: number | null;
  soldPartWeightCt: string | null;
};
/** api-contract `Purchase`. */
export type PurchaseDetail = Omit<EngineDetail, "lines"> & { lines: PurchaseLineOut[]; approvedAt: string | null; approvedBy: string | null } & ReturnType<typeof payableAmounts>;

/**
 * ADR-0061 SA-PA-21: paid (APPROVED payables), reserved (PENDING / REVISION payables) and outstanding = grand total −
 * paid − reserved, in the purchase currency.
 */
export function payableAmounts(row: Row): { paidAmount: string; payableReservedAmount: string; outstandingAmount: string } {
  const paid = row.paidAmount as Dec;
  const reserved = row.payableReservedAmount as Dec;
  return {
    paidAmount: paid.toFixed(2),
    payableReservedAmount: reserved.toFixed(2),
    outstandingAmount: (row.grandTotal as Dec).minus(paid).minus(reserved).toFixed(2),
  };
}

/** Label returned as `usedBy` when an applied Load to Stock holds a line (master does not know the load's number). */
export const PURCHASE_USED_BY_LOAD = "Load to Stock";

/** ADR-0052 D9: one indexed probe (`purchase_line_position_key` prefix); null when no line has been loaded. */
export async function purchaseUsedByLoad(client: Pick<Prisma.TransactionClient, "purchaseLine">, id: string): Promise<string | null> {
  const loaded = await client.purchaseLine.findFirst({ where: { purchaseId: id, OR: [{ loadedPcs: { gt: 0 } }, { loadedWeightCt: { gt: 0 } }] }, select: { id: true } });
  return loaded ? PURCHASE_USED_BY_LOAD : null;
}

/**
 * ADR-0061 D7 / SA-PA-14 (amends ADR-0050 D4): the Load to Stock label, else the doc no of the first live (not deleted)
 * non-rejected payable with a line on this purchase — drafts included (`payable_line_purchase_idx` probe, LIMIT 1).
 * Race-free: every payable write locks this purchase row FOR UPDATE before it writes a line, and the purchase write
 * locks the same row (guarded version update) before this probe.
 */
export async function purchaseUsedBy(client: Pick<Prisma.TransactionClient, "purchaseLine" | "$queryRaw">, id: string): Promise<string | null> {
  const load = await purchaseUsedByLoad(client, id);
  if (load) return load;
  const [row] = await client.$queryRaw<{ docNo: string }[]>`
    SELECT p."doc_no" AS "docNo"
    FROM "partner"."payable_line" l JOIN "partner"."payable" p ON p."id" = l."payable_id"
    WHERE l."purchase_id" = ${id}::uuid AND p."deleted_at" IS NULL AND p."status" <> 'REJECTED'
    ORDER BY p."doc_no" LIMIT 1`;
  return row?.docNo ?? null;
}
