import type { SaleOut } from "@/features/sale/types";
import type { SaleMemoOutLineRef, SaleReserveLineRef } from "@/features/sale/form";
import type { FromStockItem } from "@/features/trade-document/from-stock-api";

/** Typed fixtures for the sale tests (contract shapes; no mock store, Q-PU-01 rule). */

export const ID = "11111111-1111-4111-8111-111111111111";
export const CUSTOMER_B = "33333333-3333-4333-8333-333333333333";
export const STOCK = "22222222-2222-4222-8222-222222222222";
/** A Memo Stock lot key (Sale From Stock picks lots; inventory takes `lotKey`). */
export const LOT = `ML${"a".repeat(32)}`;
export const RESERVE_LINE = "44444444-4444-4444-8444-444444444444";
export const MEMO_OUT_LINE = "55555555-5555-4555-8555-555555555555";

/** `GET /sale/memo-out-lines` row (sale SA rev 2 `MemoOutLineRef`): 3 sent, 1 returned, 0 sold → 2 outstanding. */
export const memoOutLine = (patch: Partial<SaleMemoOutLineRef> = {}): SaleMemoOutLineRef => ({
  memoOutLineId: MEMO_OUT_LINE, memoOutId: ID, memoOutNo: "MO-26120004", memoOutDate: "2026-12-01", dueDate: "2026-12-20",
  stockKind: "OWN_STOCK", stockId: "260021", lotKey: "", stockCount: null, priceUnit: "PER_CT", photoIds: [],
  sentPcs: 3, sentWeightCt: "2.100", returnedPcs: 1, returnedWeightCt: "0.700", soldPcs: 0, soldWeightCt: "0.000", outstandingPcs: 2, outstandingWeightCt: "1.400",
  unitPrice: "1000.0000", netUnitPrice: "950.5000",
  stoneCode: "SP-RD", stone: "Sapphire", shape: "Round", size: "5 mm", color: "Blue", clarity: "VS", cutting: "Good", quality: "AA",
  lot: "L-2612-001", location: "Bangkok", cerType: "GRS", cerNo: "GRS-77",
  ...patch,
});

export const reserveLine = (patch: Partial<SaleReserveLineRef> = {}): SaleReserveLineRef => ({
  reserveLineId: RESERVE_LINE, reserveId: ID, reserveNo: "RS-26110001", reserveDate: "2026-11-02", dueDate: "2026-11-30",
  memoStockId: STOCK, stockId: "260003", priceUnit: "PER_CT", netUnitPrice: "12500.4567", openPcs: 2, openWeightCt: "1.36", openAmount: "17000.62",
  stoneCode: "TM-OV", stone: "Tourmaline", shape: "Oval", size: "7.2×5.4 mm", color: "Red", clarity: "VVS", cutting: "Excellent", quality: "AAA",
  lot: "L-2607-007", location: "Memo", cerType: "GIA", cerNo: "GRS2024-081233",
  ...patch,
});

export const stockItem = (patch: Partial<FromStockItem> = {}): FromStockItem => ({
  lotKey: LOT, source: "MEMO_STOCK", merged: false, stoneCode: "", lot: "L-2607-009", location: "Memo", itemNote: "", stone: "Sapphire", shape: "Round", size: "5 mm", color: "Blue", clarity: "VS",
  cutting: "Good", quality: "AA", cerType: "GRS", cerNo: "GRS-1", refCount: 1, pendingPcs: 3, pendingWeightCt: "2.100",
  priceUnit: "PER_PCS", unitPrice: "900.00", netUnitPrice: "900.0000", currency: "THB", amount: "2700.00", vendor: { id: ID, code: "V001", name: "Aom" },
  ref: { type: "MEMO_RECEIVE" as const, id: ID, docNo: "MR-26100012", docDate: "2026-10-29" },
  ...patch,
});

/** A saved From Memo Out line (`GET /sale/{id}`, sale SA rev 2): cap = outstanding + this sale's own quantity. */
export const memoOutLineOut = (): SaleOut["lines"][number] => ({
  id: "line-3", position: 3, source: "MEMO_OUT", reserveLineId: null, memoOutLineId: MEMO_OUT_LINE, memoOutPrice: "950.50", memoStockId: "", stockId: "260021", lotKey: "", allocated: false,
  sourceDoc: { type: "MEMO_OUT", id: ID, docNo: "MO-26120004" },
  stoneCode: "SP-RD", stone: "Sapphire", shape: "Round", size: "5 mm", color: "Blue", clarity: "VS", cutting: "Good", quality: "AA", lot: "L-2612-001", location: "Bangkok", cerType: "GRS", cerNo: "GRS-77",
  priceUnit: "PER_CT", pcs: 1, weightCt: "0.700", capPcs: 2, capWeightCt: "1.400", reservePrice: null, unitPrice: "990.00", discount: { type: "NONE", value: "0" }, discountAmount: "0.00", amount: "693.00", itemNote: "", photoIds: [],
});

/** `GET /sale/{id}` (verified contract): one From Reserve line and one From Stock line, Draft. */
export const saleOut = (patch: Partial<SaleOut> = {}): SaleOut => ({
  id: ID, docNo: "SL-1001", status: "DRAFT", version: 3, docDate: "2026-11-20", dueDate: "2026-11-30",
  customerId: ID, customer: { code: "C008", name: "Al Noor" }, shippingAddressId: ID, invoiceAddressId: CUSTOMER_B,
  currency: "USD", exchangeRate: "35.5", ref: "PO-9", documentNote: "Paid",
  discount: { type: "NONE", value: "0" }, tax: { enabled: true, rate: "7.0000", includeInPrice: false }, labor: null, serviceCharges: [{ type: "SHIPPING", amount: "10.00" }],
  lines: [
    { id: "line-2", position: 2, source: "STOCK", reserveLineId: null, memoStockId: "", stockId: "", lotKey: LOT, allocated: true, memoOutLineId: "", memoOutPrice: null, sourceDoc: { type: "MEMO_RECEIVE", id: ID, docNo: "MR-26100012" },
      stoneCode: "", stone: "Sapphire", shape: "Round", size: "5 mm", color: "Blue", clarity: "VS", cutting: "Good", quality: "AA", lot: "L-9", location: "Memo", cerType: "", cerNo: "",
      priceUnit: "PER_PCS", pcs: 1, weightCt: "0.700", capPcs: 3, capWeightCt: "2.100", reservePrice: null, unitPrice: "950.00", discount: { type: "AMOUNT", value: "5" }, discountAmount: "5.00", amount: "945.00", itemNote: "", photoIds: ["p1"] },
    { id: "line-1", position: 1, source: "RESERVE", reserveLineId: RESERVE_LINE, memoStockId: STOCK, stockId: "260014", lotKey: "", allocated: false, memoOutLineId: "", memoOutPrice: null, sourceDoc: { type: "RESERVE", id: ID, docNo: "RS-1001" },
      stoneCode: "", stone: "South Sea Pearl", shape: "Round", size: "11.0 mm", color: "Golden", clarity: "", cutting: "", quality: "AAA", lot: "KPW", location: "Memo", cerType: "", cerNo: "",
      priceUnit: "PER_PCS", pcs: 2, weightCt: "16.800", capPcs: 40, capWeightCt: "336.000", reservePrice: "100.0000", unitPrice: "100.00", discount: { type: "NONE", value: "0" }, discountAmount: "0.00", amount: "200.00", itemNote: "gift", photoIds: [] },
  ],
  approval: { requireApproval: true, autoApproved: false, revisionCount: 0, review: null },
  flow: { canEdit: true, canDelete: true, canSubmit: true, canRestore: false, usedBy: null },
  syncing: false, deleted: null, totals: { grandTotal: "1225.15" },
  ...patch,
});
