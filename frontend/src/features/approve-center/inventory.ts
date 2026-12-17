import { loadToStockApi, type LoadOut } from "@/features/load-to-stock/api";
import { saleApi, type SaleOut } from "@/features/sale/api";
import { receivableApi } from "@/features/receivable/api";
import { fromReceivable, toSettlementRow as receivableSettlementRow } from "@/features/receivable/form";
import type { Receivable } from "@/features/receivable/types";
import { buildSettlementPreview } from "./settlement-preview";
import { stockTransferApi, type TransferOut } from "@/features/stock-transfer-location/api";
import { stockAdjustmentApi, type AdjustmentOut } from "@/features/stock-adjustment/api";
import { mergeSplitApi } from "@/features/merge-split/api";
import type { MsOut } from "@/features/merge-split/types";
import type { InventoryPendingItem } from "@/features/inventory/approval";
import type { PendingApprovalItem } from "./model";
import type { PreviewDetail } from "./preview";
import { sumDecimal } from "./preview";

/**
 * load-to-stock FE-LS-011 (ADR-0052 D12): Approve Center adapters for the inventory document Load to Stock. Its
 * pending rows and detail come from `backend-api-inventory` and are shaped like master's so the same table, preview
 * and review dialogs serve it.
 */

/** `LoadOut` → the preview modal's fields: one line per load row, value = the row's company-currency cost. */
export function loadToStockPreview(detail: LoadOut): PreviewDetail {
  return {
    id: detail.id,
    docNo: detail.docNo,
    status: detail.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: detail.currency,
    exchangeRate: null,
    documentNote: detail.documentNote,
    vendor: { name: detail.vendor.name },
    lines: [...detail.rows]
      .sort((a, b) => a.position - b.position)
      .map((row) => ({
        stoneCode: row.attrs.stoneCode,
        stockId: row.stockId,
        stone: row.attrs.stone,
        shape: row.attrs.shape,
        size: row.attrs.size,
        pcs: row.pcs,
        weightCt: row.weightCt,
        amount: row.costAmountBase,
        location: row.location,
      })),
    totals: { grandTotal: detail.totals.costAmountBase },
    deletedAt: detail.deleted?.at ?? null,
    revisionCount: detail.approval.revisionCount,
  };
}

/**
 * An inventory pending row in master's row shape. The row carries the document's `version` (INV-20261120-001 F1), so
 * approve, reject and revise send it as `expectedVersion` like master: a document changed after the list was read gets
 * VERSION_CONFLICT instead of being acted on unseen.
 */
/** Merge/Split Detail text, e.g. "Split · 1 → 2 stocks" (INV-20261217-002); `null` when the row carries no mode. */
export function mergeSplitDetail(item: Pick<InventoryPendingItem, "mode" | "sourceCount" | "resultCount">): string | null {
  if (!item.mode) return null;
  const label = item.mode === "SPLIT" ? "Split" : "Merge";
  if (item.sourceCount === undefined || item.resultCount === undefined) return label;
  return `${label} · ${item.sourceCount} → ${item.resultCount} ${item.resultCount === 1 ? "stock" : "stocks"}`;
}

export function toPendingItem(item: InventoryPendingItem, currency: string, type: string = "load-to-stock"): PendingApprovalItem {
  return {
    type,
    id: item.id,
    docNo: item.docNo,
    docDate: item.docDate,
    dueDate: "",
    version: item.version,
    status: "PENDING_APPROVAL",
    party: { id: "", code: "", name: (type === "merge-split" ? mergeSplitDetail(item) : null) ?? item.partyName },
    ref: "",
    // Sale (FE-SL-009) lists its grand total in the document currency; Load to Stock in the company currency.
    currency: item.currency ?? currency,
    // INV-20261217-002: Merge/Split and Transfer rows carry no value; "" shows "—" instead of a misleading "0.00".
    grandTotal: item.value ?? item.valueBase ?? "",
    lineCount: item.lineCount ?? 0,
    totalPcs: type === "stock-adjustment" ? (item.totalDiffPcs ?? item.totalPcs ?? 0) : (item.totalPcs ?? 0),
    totalWeightCt: type === "stock-adjustment" ? (item.totalDiffWeightCt ?? item.totalWeightCt ?? "0") : (item.totalWeightCt ?? "0"),
    stoneNames: [],
    moreStoneCount: 0,
    submittedAt: item.submittedAt,
    submittedBy: "",
    submittedByName: item.submittedByName,
    revisionCount: item.revisionCount ?? 0,
    lastReview: null,
    updatedAt: "",
  };
}

/** Stock Adjustment's location and signed count deltas as the shared Approve Center preview. */
export function stockAdjustmentPreview(detail: AdjustmentOut): PreviewDetail {
  const lines = [...detail.lines].sort((a, b) => a.position - b.position);
  return {
    id: detail.id,
    docNo: detail.docNo ?? "—",
    status: detail.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: "—",
    exchangeRate: null,
    documentNote: detail.note,
    location: detail.location,
    lines: lines.map((line) => ({
      stoneCode: line.attrs.stoneCode,
      stockId: line.stockId,
      stone: line.attrs.stone,
      shape: line.attrs.shape,
      size: line.attrs.size,
      pcs: line.diffPcs,
      weightCt: line.diffWeightCt,
      amount: line.diffPrice,
      location: line.attrs.location,
    })),
    totals: { grandTotal: sumDecimal(lines.map((line) => line.diffPrice), 2) },
    deletedAt: detail.deleted?.at ?? null,
    revisionCount: detail.approval.revisionCount,
  };
}

type StockAdjustmentCalls = Pick<typeof stockAdjustmentApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document adapter for backend-api-inventory Stock Adjustment. */
export function stockAdjustmentDocumentClient(calls: StockAdjustmentCalls = stockAdjustmentApi) {
  return {
    get: { query: async ({ id }: { id: string }) => stockAdjustmentPreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: { mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note) },
  };
}

/**
 * merge-split FE-MS-007 (ADR-0060): `MsOut` → the preview modal's fields. One line per new stock (result), value = its
 * company-currency cost; the location column is the result location.
 */
export function mergeSplitPreview(detail: MsOut): PreviewDetail {
  const results = [...detail.results].sort((a, b) => a.position - b.position);
  return {
    id: detail.id,
    docNo: detail.docNo ?? "—",
    status: detail.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: "",
    exchangeRate: null,
    documentNote: detail.note,
    location: [...new Set(results.map((row) => row.location).filter(Boolean))].join(", "),
    lines: results.map((row) => ({
      stoneCode: row.attrs.stoneCode,
      stockId: row.stockId,
      stone: row.attrs.stone,
      shape: row.attrs.shape,
      size: row.attrs.size,
      pcs: row.pcs,
      weightCt: row.weightCt,
      amount: row.costAmountBase,
      location: row.location,
    })),
    totals: { grandTotal: detail.totals.result.costBase },
    deletedAt: null,
    revisionCount: detail.approval.revisionCount,
  };
}

type MergeSplitCalls = Pick<typeof mergeSplitApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document client for Merge/Split (backend-api-inventory, same surface as master's). */
export function mergeSplitDocumentClient(calls: MergeSplitCalls = mergeSplitApi) {
  return {
    get: { query: async ({ id }: { id: string }) => mergeSplitPreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: { mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note) },
  };
}

type Calls = Pick<typeof loadToStockApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document client for Load to Stock (same surface as master's `DocumentClient`). */
export function loadToStockDocumentClient(calls: Calls = loadToStockApi) {
  return {
    get: { query: async ({ id }: { id: string }) => loadToStockPreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: {
      mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note),
    },
  };
}

/** sale FE-SL-009: `SaleOut` → the preview modal's fields (customer, lines in position order, grand total). */
export function salePreview(detail: SaleOut): PreviewDetail {
  return {
    id: detail.id,
    docNo: detail.docNo,
    status: detail.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: detail.currency,
    exchangeRate: detail.exchangeRate,
    documentNote: detail.documentNote,
    customer: { name: detail.customer.name },
    lines: [...detail.lines]
      .sort((a, b) => a.position - b.position)
      .map((line) => ({ stoneCode: line.stoneCode, stockId: line.stockId, stone: line.stone, shape: line.shape, size: line.size, pcs: line.pcs, weightCt: line.weightCt, amount: line.amount, location: line.location })),
    totals: { grandTotal: detail.totals.grandTotal },
    deletedAt: detail.deleted?.at ?? null,
    revisionCount: detail.approval.revisionCount,
  };
}

type SaleCalls = Pick<typeof saleApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document client for Sale (backend-api-inventory, same surface as master's). */
export function saleDocumentClient(calls: SaleCalls = saleApi) {
  return {
    get: { query: async ({ id }: { id: string }) => salePreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: {
      mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note),
    },
  };
}

/**
 * stock-transfer-location FE-STL-005 (ADR-0060 D8): `TransferOut` → the preview modal's fields. One line per row; the
 * location column shows "from → to" and the value is blank (a transfer moves stock, it has no amount).
 */
export function stockTransferPreview(detail: TransferOut): PreviewDetail {
  return {
    id: detail.id,
    docNo: detail.docNo ?? "",
    status: detail.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: "",
    exchangeRate: null,
    documentNote: detail.note,
    lines: [...detail.lines]
      .sort((a, b) => a.position - b.position)
      .map((line) => ({
        stoneCode: line.attrs.stoneCode,
        stockId: line.stockId,
        stone: line.attrs.stone,
        shape: line.attrs.shape,
        size: line.attrs.size,
        pcs: line.pcs,
        weightCt: line.weightCt,
        amount: "0",
        location: `${line.fromLocation} → ${line.toLocation}`,
      })),
    totals: { grandTotal: "0" },
    deletedAt: null,
    revisionCount: detail.approval.revisionCount,
  };
}

type TransferCalls = Pick<typeof stockTransferApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document client for Stock Transfer Location (backend-api-inventory, same surface as master's). */
export function stockTransferDocumentClient(calls: TransferCalls = stockTransferApi) {
  return {
    get: { query: async ({ id }: { id: string }) => stockTransferPreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: {
      mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note),
    },
  };
}

export const RECEIVABLE_PREVIEW_WORDS = { partyLabel: "Customer", documentLabel: "Sale No.", amountLabel: "Received", documentsNoun: "sales" } as const;

/** receivable FE-RC-009 (ADR-0062): `GET /receivable/{id}` → the preview (settlement variant: sales + payment methods). */
export function receivablePreview(detail: Receivable): PreviewDetail {
  const values = fromReceivable(detail);
  return {
    id: detail.id,
    docNo: detail.docNo,
    status: detail.flow.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: detail.currency,
    exchangeRate: null,
    documentNote: detail.documentNote,
    customer: { name: detail.customer.name },
    lines: [],
    totals: { grandTotal: detail.grandTotal },
    deletedAt: detail.deletedAt,
    revisionCount: detail.flow.revisionCount,
    settlement: buildSettlementPreview(RECEIVABLE_PREVIEW_WORDS, detail.customer.name, detail.currency, values.lines.map(receivableSettlementRow), values.payments),
  };
}

type ReceivableCalls = Pick<typeof receivableApi, "get" | "approve" | "reject" | "requestRevision">;

/** The Approve menu's per-document client for Receivable (backend-api-inventory, same surface as master's). */
export function receivableDocumentClient(calls: ReceivableCalls = receivableApi) {
  return {
    get: { query: async ({ id }: { id: string }) => receivablePreview(await calls.get(id)) },
    approve: { mutate: async ({ id, expectedVersion }: { id: string; expectedVersion: number }) => calls.approve(id, expectedVersion) },
    reject: { mutate: async ({ id, expectedVersion, reason }: { id: string; expectedVersion: number; reason: string }) => calls.reject(id, expectedVersion, reason) },
    requestRevision: {
      mutate: async ({ id, expectedVersion, note }: { id: string; expectedVersion: number; note: string }) => calls.requestRevision(id, expectedVersion, note),
    },
  };
}
