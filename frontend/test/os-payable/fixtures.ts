import type { OsPayablePage, OsPayableRow, OsPayableSummary, PurchasePayable } from "@/features/os-payable/types";

/** Typed fixtures of the SA revision 1 api-contract (`OsPayableRow`, example row), test-only. */
export const PURCHASE_USD: OsPayableRow = {
  purchaseId: "0193aaaa-0000-4000-8000-000000000001",
  docNo: "PU2612-0007",
  docDate: "2026-12-01",
  dueDate: "2026-12-31",
  ref: "",
  overdueDays: -28,
  status: "OPEN",
  vendorId: "0192cccc-0000-4000-8000-000000000001",
  vendorCode: "V001",
  vendorName: "Bangkok Gems",
  lineCount: 3,
  firstStoneCode: "RB-OV-1",
  extraStoneCodes: 1,
  currency: "USD",
  rate: "35.000000",
  amountDoc: "1000.00",
  paidDoc: "400.00",
  pendingDoc: "100.00",
  balanceDoc: "600.00",
  amount: "35000.00",
  balance: "21000.00",
  paid: "14000.00",
  pending: "3500.00",
  payableCount: 2,
};

export const PURCHASE_THB_OVERDUE: OsPayableRow = {
  ...PURCHASE_USD,
  purchaseId: "0193aaaa-0000-4000-8000-000000000002",
  docNo: "PU2605-0017",
  docDate: "2026-01-08",
  dueDate: "2026-02-07",
  overdueDays: 299,
  status: "OVERDUE",
  vendorId: "0192cccc-0000-4000-8000-000000000002",
  vendorCode: "V002",
  vendorName: "Chanthaburi Ruby House",
  lineCount: 1,
  firstStoneCode: "RU-RO-1500-011",
  extraStoneCodes: 0,
  currency: "THB",
  rate: "1.000000",
  amountDoc: "5000.00",
  paidDoc: "0.00",
  pendingDoc: "0.00",
  balanceDoc: "5000.00",
  amount: "5000.00",
  balance: "5000.00",
  paid: "0.00",
  pending: "0.00",
  payableCount: 0,
};

export const PURCHASE_NO_RATE: OsPayableRow = {
  ...PURCHASE_USD,
  purchaseId: "0193aaaa-0000-4000-8000-000000000003",
  docNo: "PU2612-0009",
  currency: "EUR",
  rate: null,
  amount: null,
  balance: null,
  paid: null,
  pending: null,
  amountDoc: "200.00",
  paidDoc: "0.00",
  pendingDoc: "0.00",
  balanceDoc: "200.00",
};

export const summary = (overrides: Partial<OsPayableSummary> = {}): OsPayableSummary => ({
  asOf: "2026-12-03",
  companyCurrency: "THB",
  counts: { all: 3, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 0, settled: 0 },
  totals: { amount: "40000.00", paid: "14000.00", pending: "3500.00", balance: "26000.00" },
  excludedNoRate: 1,
  ...overrides,
});

export const osPage = (items: OsPayableRow[] = [PURCHASE_THB_OVERDUE, PURCHASE_USD, PURCHASE_NO_RATE], overrides: Partial<OsPayablePage> = {}): OsPayablePage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  summary: summary(),
  ...overrides,
});

export const PAYABLE_APPROVED: PurchasePayable = {
  payableId: "0194dddd-0000-4000-8000-000000000001",
  docNo: "PA2612-0001",
  docDate: "2026-12-02",
  status: "APPROVED",
  paidAmount: "14000.00",
  paidAmountDoc: "400.00",
  remark: "Bank transfer",
};

export const PAYABLE_PENDING: PurchasePayable = {
  ...PAYABLE_APPROVED,
  payableId: "0194dddd-0000-4000-8000-000000000002",
  docNo: "PA2612-0004",
  status: "PENDING_APPROVAL",
  paidAmount: "3500.00",
  paidAmountDoc: "100.00",
  remark: "",
};
