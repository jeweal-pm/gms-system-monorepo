import { fromPayable, toSettlementRow } from "@/features/payable/form";
import type { Payable } from "@/features/payable/types";
import type { PreviewDetail } from "./preview";
import { buildSettlementPreview, toSettlementPreview, type SettlementPreview, type SettlementPreviewPayment } from "./settlement-preview";

/**
 * payable FE-PA-014 (ui-spec "Approve Center preview"): the payable variant of the Approve Center preview. `payable.get`
 * is mapped to the shared `PreviewDetail` (so the modal's status, version and revise rules work unchanged) plus a
 * `payable` block. Since receivable FE-RC-009 it is built with the shared settlement preview and rendered by the shared
 * settlement preview body (`toSettlementPreview`).
 */

export type PayablePreviewRow = { key: string; index: number; docNo: string; outstanding: string; original: string | null; paid: string; balance: string };
export type PayablePreviewPayment = SettlementPreviewPayment;
export type PayablePreview = {
  vendorName: string;
  currency: string;
  rows: PayablePreviewRow[];
  totals: { outstanding: string; paid: string; balance: string };
  payments: PayablePreviewPayment[];
};

export const PAYABLE_PREVIEW_WORDS = { partyLabel: "Vendor", documentLabel: "Purchase No.", amountLabel: "Paid", documentsNoun: "purchases" } as const;

export function payablePreview(detail: Payable): PreviewDetail & { payable: PayablePreview } {
  const values = fromPayable(detail);
  const shared = buildSettlementPreview(PAYABLE_PREVIEW_WORDS, detail.vendor.name, detail.currency, values.lines.map(toSettlementRow), values.payments);
  return {
    id: detail.id,
    docNo: detail.docNo,
    status: detail.flow.status,
    version: detail.version,
    docDate: detail.docDate,
    currency: detail.currency,
    exchangeRate: null,
    documentNote: detail.documentNote,
    vendor: { name: detail.vendor.name },
    lines: [],
    totals: { grandTotal: detail.grandTotal },
    deletedAt: detail.deletedAt,
    revisionCount: detail.flow.revisionCount,
    payable: {
      vendorName: shared.partyName,
      currency: shared.currency,
      rows: shared.rows.map(({ amount, ...row }) => ({ ...row, paid: amount })),
      totals: { outstanding: shared.totals.outstanding, paid: shared.totals.amount, balance: shared.totals.balance },
      payments: shared.payments,
    },
  };
}

/** The payable block in the shared settlement preview's names. */
export const payableAsSettlement = (preview: PayablePreview): SettlementPreview =>
  toSettlementPreview(PAYABLE_PREVIEW_WORDS, preview.vendorName, preview.currency, preview.rows.map(({ paid, ...row }) => ({ ...row, amount: paid })), { outstanding: preview.totals.outstanding, amount: preview.totals.paid, balance: preview.totals.balance }, preview.payments);

type Versioned = { id: string; expectedVersion: number };
/** `payable.get / approve / reject / requestRevision` on the master client (SA rev 2). */
export type PayableReviewClient = {
  get: { query(input: { id: string }): Promise<Payable> };
  approve: { mutate(input: Versioned): Promise<unknown> };
  reject: { mutate(input: Versioned & { reason: string }): Promise<unknown> };
  requestRevision: { mutate(input: Versioned & { note: string }): Promise<unknown> };
};

/** The Approve menu's adapter: `get` returns the preview shape; the review calls pass through (read at call time). */
export function payableDocumentClient(client: PayableReviewClient | undefined) {
  const target = () => {
    if (!client) throw new Error("payable router unavailable");
    return client;
  };
  return {
    get: { query: async (input: { id: string }) => payablePreview(await target().get.query(input)) },
    approve: { mutate: (input: Versioned) => target().approve.mutate(input) },
    reject: { mutate: (input: Versioned & { reason: string }) => target().reject.mutate(input) },
    requestRevision: { mutate: (input: Versioned & { note: string }) => target().requestRevision.mutate(input) },
  };
}
