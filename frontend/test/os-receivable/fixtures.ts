import type { OsReceivablePage, OsReceivableRow, OsReceivableSummary, SaleReceivable } from "@/features/os-receivable/types";

/** Typed fixtures of the SA revision 1 api-contract (`OsReceivableRow`, example row), test-only. */
export const SALE_USD: OsReceivableRow = {
  saleId: "0193aaaa-0000-4000-8000-000000000001",
  docNo: "SL2612-0007",
  docDate: "2026-12-01",
  dueDate: "2026-12-31",
  ref: "",
  overdueDays: -28,
  status: "OPEN",
  customerId: "0192cccc-0000-4000-8000-000000000001",
  customerCode: "C001",
  customerName: "Siam Jewelry",
  lineCount: 3,
  firstStoneCode: "RB-OV-1",
  extraStoneCodes: 1,
  currency: "USD",
  rate: "35.000000",
  amountDoc: "1000.00",
  receivedDoc: "400.00",
  pendingDoc: "100.00",
  balanceDoc: "600.00",
  amount: "35000.00",
  balance: "21000.00",
  received: "14000.00",
  pending: "3500.00",
  receivableCount: 2,
  syncPending: false,
};

export const SALE_THB_OVERDUE: OsReceivableRow = {
  ...SALE_USD,
  saleId: "0193aaaa-0000-4000-8000-000000000002",
  docNo: "SL2605-0017",
  docDate: "2026-01-08",
  dueDate: "2026-02-07",
  overdueDays: 299,
  status: "OVERDUE",
  customerId: "0192cccc-0000-4000-8000-000000000002",
  customerCode: "C002",
  customerName: "Chanthaburi Ruby House",
  lineCount: 1,
  firstStoneCode: "RU-RO-1500-011",
  extraStoneCodes: 0,
  currency: "THB",
  rate: "1.000000",
  amountDoc: "5000.00",
  receivedDoc: "0.00",
  pendingDoc: "0.00",
  balanceDoc: "5000.00",
  amount: "5000.00",
  balance: "5000.00",
  received: "0.00",
  pending: "0.00",
  receivableCount: 0,
};

export const SALE_NO_RATE: OsReceivableRow = {
  ...SALE_USD,
  saleId: "0193aaaa-0000-4000-8000-000000000003",
  docNo: "SL2612-0009",
  currency: "EUR",
  rate: null,
  amount: null,
  balance: null,
  received: null,
  pending: null,
  amountDoc: "200.00",
  receivedDoc: "0.00",
  pendingDoc: "0.00",
  balanceDoc: "200.00",
};

export const summary = (overrides: Partial<OsReceivableSummary> = {}): OsReceivableSummary => ({
  asOf: "2026-12-03",
  companyCurrency: "THB",
  counts: { all: 3, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 0, settled: 0 },
  totals: { amount: "40000.00", received: "14000.00", pending: "3500.00", balance: "26000.00" },
  excludedNoRate: 1,
  ...overrides,
});

export const osPage = (items: OsReceivableRow[] = [SALE_THB_OVERDUE, SALE_USD, SALE_NO_RATE], overrides: Partial<OsReceivablePage> = {}): OsReceivablePage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: 25,
  summary: summary(),
  ...overrides,
});

export const RECEIVABLE_APPROVED: SaleReceivable = {
  receivableId: "0194dddd-0000-4000-8000-000000000001",
  docNo: "RC2612-0001",
  docDate: "2026-12-02",
  status: "APPROVED",
  receivedAmount: "14000.00",
  receivedAmountDoc: "400.00",
  remark: "Bank transfer",
};

export const RECEIVABLE_PENDING: SaleReceivable = {
  ...RECEIVABLE_APPROVED,
  receivableId: "0194dddd-0000-4000-8000-000000000002",
  docNo: "RC2612-0004",
  status: "PENDING_APPROVAL",
  receivedAmount: "3500.00",
  receivedAmountDoc: "100.00",
  remark: "",
};
