/**
 * Stock Card kind registry (stock-card SA rev 1, ADR-0056 D4/D11). The ONLY place that classifies a `stock_movement.kind`
 * for the Stock Card: whether it is a card movement (and which document type / caption it belongs to) or not a movement at
 * all (Reserve moves on-hand <-> reserved; the stone stays in the vault). A module that writes a new ledger kind adds its
 * row here; UT-SC-02 fails the build until it does.
 *
 * Document types carry the caption and the Stock ID visibility rule (ADR-0055 D9 as amended 2026-11-21: hidden only on
 * Quotation, Reserve, Memo Out, Purchase and Memo Return; shown on Load to Stock, Memo Out Return and later Sale).
 */
export type KindEffect = "MOVEMENT" | "NOT_A_MOVEMENT";
export type CardKind = { documentType: string; effect: KindEffect };

export const CARD_KINDS: Readonly<Record<string, CardKind>> = {
  LOAD_IN: { documentType: "load-to-stock", effect: "MOVEMENT" },
  LOAD_ADJUST: { documentType: "load-to-stock", effect: "MOVEMENT" },
  LOAD_REVERSAL: { documentType: "load-to-stock", effect: "MOVEMENT" },
  MEMO_OUT: { documentType: "memo-out", effect: "MOVEMENT" },
  MEMO_OUT_REVERSAL: { documentType: "memo-out", effect: "MOVEMENT" },
  MEMO_OUT_RETURN: { documentType: "memo-out-return", effect: "MOVEMENT" },
  MEMO_OUT_RETURN_REVERSAL: { documentType: "memo-out-return", effect: "MOVEMENT" },
  SALE_OUT: { documentType: "sale", effect: "MOVEMENT" },
  SALE_OUT_REVERSAL: { documentType: "sale", effect: "MOVEMENT" },
  // Stock Transfer Location (ADR-0060 D4/D5): OUT on the old card (source Stock ID), IN on the new card (new Stock ID).
  TRANSFER_OUT: { documentType: "stock-transfer-location", effect: "MOVEMENT" },
  TRANSFER_IN: { documentType: "stock-transfer-location", effect: "MOVEMENT" },
  TRANSFER_OUT_REVERSAL: { documentType: "stock-transfer-location", effect: "MOVEMENT" },
  TRANSFER_IN_REVERSAL: { documentType: "stock-transfer-location", effect: "MOVEMENT" },
  ADJUST: { documentType: "stock-adjustment", effect: "MOVEMENT" },
  ADJUST_REVERSAL: { documentType: "stock-adjustment", effect: "MOVEMENT" },
  // Merge/Split (merge-split ADR D9/D10, SA-MS-09/10): OUT on each source card, IN on each new (result) stock's card.
  SPLIT_OUT: { documentType: "merge-split", effect: "MOVEMENT" },
  SPLIT_IN: { documentType: "merge-split", effect: "MOVEMENT" },
  SPLIT_REVERSAL: { documentType: "merge-split", effect: "MOVEMENT" },
  MERGE_OUT: { documentType: "merge-split", effect: "MOVEMENT" },
  MERGE_IN: { documentType: "merge-split", effect: "MOVEMENT" },
  MERGE_REVERSAL: { documentType: "merge-split", effect: "MOVEMENT" },
  // Stock Value Profit/Loss (SA rev 3 D-R3-1): a Sale return / credit note kind does not exist yet. When one is added, classify it here and
  // give it a negative sales part in the `sl` CTE of `card.ts` (`saleAmountsCte`); UT-SC-02 fails the build until it is classified.
  HOLD_RESERVE: { documentType: "reserve", effect: "NOT_A_MOVEMENT" },
  RELEASE_RESERVE: { documentType: "reserve", effect: "NOT_A_MOVEMENT" },
};

export type DocumentTypeInfo = {
  label: string;
  /** Whether the Stock ID may be shown / searched on a row of this type. */
  stockIdVisible: boolean;
  /**
   * Where date, number and account come from: the stock row (Load to Stock), `stock_hold_document` (master documents, Sale),
   * `stock_transfer` (ADR-0060 D5: Account = "→ <to location>" on OUT, "← <from location>" on IN), `stock_adjustment` (ADR-0059) or
   * `merge_split` (merge-split SA-MS-10: doc date / number, account '').
   */
  source: "STOCK" | "HOLD" | "TRANSFER" | "ADJUSTMENT" | "MERGE_SPLIT";
};

export const DOCUMENT_TYPES: Readonly<Record<string, DocumentTypeInfo>> = {
  "load-to-stock": { label: "Load to Stock", stockIdVisible: true, source: "STOCK" },
  "memo-out": { label: "Memo Out", stockIdVisible: false, source: "HOLD" },
  "memo-out-return": { label: "Memo Out Return", stockIdVisible: true, source: "HOLD" },
  reserve: { label: "Reserve", stockIdVisible: false, source: "HOLD" },
  // Own-stock Sale (ADR-0058 D9) writes SALE_OUT / SALE_OUT_REVERSAL; the others are registry-ready (rows appear when their module writes kinds).
  sale: { label: "Sale", stockIdVisible: true, source: "HOLD" },
  "stock-adjustment": { label: "Stock Adjustment", stockIdVisible: true, source: "ADJUSTMENT" },
  quotation: { label: "Quotation", stockIdVisible: false, source: "HOLD" },
  purchase: { label: "Purchase", stockIdVisible: false, source: "HOLD" },
  "memo-return": { label: "Memo Return", stockIdVisible: false, source: "HOLD" },
  "stock-transfer-location": { label: "Stock Transfer Location", stockIdVisible: true, source: "TRANSFER" },
  "merge-split": { label: "Merge/Split", stockIdVisible: true, source: "MERGE_SPLIT" },
};

/** Ledger kinds that are card movements (the fixed array passed to SQL as a parameter, never user text). */
export const MOVEMENT_KINDS: readonly string[] = Object.entries(CARD_KINDS).filter(([, kind]) => kind.effect === "MOVEMENT").map(([name]) => name).sort();
/**
 * Stock Card view (owner change 2026-12-11): the Reserve kinds also count, so a Reserve shows as OUT and the card balance is
 * on hand only. Stock Value uses the same view since stock-value rev 6 (D-R6-1); P/L still reads MOVEMENT_KINDS only.
 */
export const RESERVE_OUT_KINDS: readonly string[] = [...MOVEMENT_KINDS, ...Object.entries(CARD_KINDS).filter(([, kind]) => kind.documentType === "reserve").map(([name]) => name)].sort();
/** stock-card rev 3 name of the Stock Card view set (book movements + Reserve kinds); `RESERVE_OUT_KINDS` stays as the same array. */
export const CARD_VIEW_KINDS: readonly string[] = RESERVE_OUT_KINDS;
/**
 * Memo Out document types (sale SA rev 2, stock-card rev 3, stock-value rev 4 amendment A-1). Their kinds stay book MOVEMENTS: the owner
 * kept the Memo Out / Memo Out Return rows in Stock Value with balance = on hand + reserved, so the rev 3 "held" registry change is not
 * applied; the part a Sale From Memo Out took is moved onto the Sale row by the `soldFromMemoOut` add-back in `entriesSql` (both views).
 * Stock Value carries what is still out on memo (-(net) of these rows) at cost.
 */
export const MEMO_OUT_DOCUMENT_TYPES: readonly string[] = ["memo-out", "memo-out-return"];
/** stock-value SA rev 5 (INV-20261221-001): kinds whose `cost_delta_base` never counts in Profit/Loss (a lost stone gives no cost back). */
export const PL_NEUTRAL_KINDS: readonly string[] = ["ADJUST", "ADJUST_REVERSAL"];
export const MEMO_OUT_KINDS: readonly string[] = Object.entries(CARD_KINDS).filter(([, kind]) => MEMO_OUT_DOCUMENT_TYPES.includes(kind.documentType)).map(([name]) => name).sort();
export const HIDDEN_STOCK_ID_TYPES: readonly string[] = Object.entries(DOCUMENT_TYPES).filter(([, info]) => !info.stockIdVisible).map(([name]) => name).sort();
export const STOCK_SOURCED_TYPES: readonly string[] = Object.entries(DOCUMENT_TYPES).filter(([, info]) => info.source === "STOCK").map(([name]) => name).sort();
export const TRANSFER_SOURCED_TYPES: readonly string[] = Object.entries(DOCUMENT_TYPES).filter(([, info]) => info.source === "TRANSFER").map(([name]) => name).sort();
export const MERGE_SPLIT_SOURCED_TYPES: readonly string[] = Object.entries(DOCUMENT_TYPES).filter(([, info]) => info.source === "MERGE_SPLIT").map(([name]) => name).sort();
export const ADJUSTMENT_SOURCED_TYPES: readonly string[] = Object.entries(DOCUMENT_TYPES).filter(([, info]) => info.source === "ADJUSTMENT").map(([name]) => name).sort();

export function documentTypeLabel(documentType: string): string {
  return DOCUMENT_TYPES[documentType]?.label ?? documentType;
}

export function stockIdVisible(documentType: string): boolean {
  return DOCUMENT_TYPES[documentType]?.stockIdVisible ?? false;
}

/** `undefined` for a kind the registry does not know (excluded from the card and reported by the coverage test). */
export function classifyKind(kind: string): CardKind | undefined {
  return CARD_KINDS[kind];
}
