import type { AgingPage, AgingRow } from "@/features/aging-stock/types";

/** Typed fixtures of the SA revision 1 api-contract (`AgingRow`), test-only. */
export const ROW_TRANSFER: AgingRow = {
  stockUuid: "0193aaaa-0000-4000-8000-000000000001",
  stockId: "250012",
  loadId: "0192bbbb-0000-4000-8000-000000000001",
  loadDate: "2025-01-10",
  loadNo: "LS2501-0003",
  account: "Siam Gems",
  location: "Showroom",
  lot: "L-7",
  stoneCode: "RB-OV-1",
  stone: "Ruby",
  shape: "Oval",
  size: "6x4",
  color: "Red",
  clarity: "VS",
  cutting: "EX",
  quality: "A",
  agingStartDate: "2026-11-01",
  agingStartKind: "TRANSFER",
  agingRestarted: true,
  agingDays: 30,
  balancePcs: 2,
  balanceWeightCt: "1.240",
  priceUnit: "CT",
  price: "12500.0000",
  priceSource: "PRICE_LIST",
  priceRef: null,
  amount: "15500.00",
};

export const ROW_OLD: AgingRow = {
  ...ROW_TRANSFER,
  stockUuid: "0193aaaa-0000-4000-8000-000000000002",
  stockId: "240001",
  loadId: "0192bbbb-0000-4000-8000-000000000002",
  loadDate: "2024-06-01",
  loadNo: "LS2406-0001",
  account: "",
  agingStartDate: "2024-06-01",
  agingStartKind: "LOAD",
  agingRestarted: false,
  agingDays: 913,
  priceUnit: "PCS",
  price: null,
  priceSource: "NONE",
  amount: null,
};

export const ROW_365: AgingRow = {
  ...ROW_OLD,
  stockUuid: "0193aaaa-0000-4000-8000-000000000003",
  stockId: "251111",
  agingDays: 365,
  priceSource: "LAST_SALE",
  price: "900.0000",
  amount: "1800.00",
  priceRef: { docId: "s1", docNo: "SA2511-0001", docDate: "2025-11-02" },
};

export const agingPage = (items: AgingRow[] = [ROW_TRANSFER, ROW_OLD], extra: Partial<AgingPage> = {}): AgingPage => ({ items, total: items.length, page: 1, pageSize: 25, asOf: "2026-12-01", ...extra });
