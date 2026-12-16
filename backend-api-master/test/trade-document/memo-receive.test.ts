import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../../src/generated/prisma/client";
import { HttpException } from "@nestjs/common";
import type { Tx } from "../../src/common/persistence";
import { formatStockId, issueStockIds, netUnitPrice, oversizeNetUnitPrices, STOCK_ID_LOCK_KEY, STOCK_NO_MAX, stockIdYear } from "../../src/trade-document/memo-receive.service";
import { pendingAmount, totalPerItem } from "../../src/trade-document/memo-stock.service";
import { createMemoReceiveSchema, updateMemoReceiveSchema } from "../../src/trade-document/memo-schemas";

/**
 * Unit cases for memo-receive SA rev 1 (ADR-0034) that need no database: input rules (IT-MR-07 schema part), the
 * Stock ID year / format (SA-MR-04), the Memo Stock net unit price (SA-MR-06) and the dialog amount (SA-MR-11).
 * The SQL paths are covered by `memo-receive.db.integration.test.ts`.
 */

vi.mock("../../src/database/prisma-client", () => ({ prisma: {} }));

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const line = (patch: Record<string, unknown> = {}) => ({
  source: "MANUAL", stoneCode: "", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "",
  lot: "L1", cerType: "", cerNo: "", pcs: 2, weightCt: "1.5", priceUnit: "PER_CT", unitPrice: "1000", discount: { type: "NONE", value: "0" }, itemNote: "", photoIds: [],
  ...patch,
});
const input = (patch: Record<string, unknown> = {}) => ({
  docDate: "2026-10-29", dueDate: "2026-11-29", currency: "THB", exchangeRate: null, ref: "", documentNote: "", lines: [line()],
  discount: { type: "NONE", value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
  vendorId: ID(1), addressId: ID(2), ...patch,
});
const paths = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; params?: unknown }[] } }) =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join(".")}:${(issue.params as { code?: string } | undefined)?.code ?? ""}`);

describe("memo receive input (SA-MR-07/09)", () => {
  it("UT-MR-S1 lines have no stone code id or location; create takes no line id; update ids are unique", () => {
    expect(createMemoReceiveSchema.safeParse(input()).success).toBe(true);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ location: "Memo" })] })).success).toBe(false);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ stoneCodeId: null })] })).success).toBe(false);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ id: ID(3) })] })).success).toBe(false);
    const update = { ...input({ lines: [line({ id: ID(3) }), line({ id: ID(3) }), line()] }), id: ID(9), expectedVersion: 1 };
    expect(paths(updateMemoReceiveSchema.safeParse(update))).toEqual(["lines.1.id:duplicate"]);
    expect(updateMemoReceiveSchema.safeParse({ ...update, lines: [line({ id: ID(3) }), line()] }).success).toBe(true);
  });

  it("UT-MR-S3 photos (SA-MR-17): up to 5 distinct photo ids per line, in order", () => {
    const five = [3, 4, 5, 6, 7].map(ID);
    expect(createMemoReceiveSchema.parse(input({ lines: [line({ photoIds: five })] })).lines[0].photoIds).toEqual(five);
    expect(paths(createMemoReceiveSchema.safeParse(input({ lines: [line({ photoIds: [...five, ID(8)] })] })))).toEqual(["lines.0.photoIds:"]);
    expect(paths(createMemoReceiveSchema.safeParse(input({ lines: [line({ photoIds: [ID(3), ID(3)] })] })))).toEqual(["lines.0.photoIds:duplicate"]);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ photoIds: ["not-a-uuid"] })] })).success).toBe(false);
  });

  it("IT-MR-07 (schema) discount bounds: line % ≤ 100, line amount ≤ gross, document amount ≤ subtotal", () => {
    // gross = 1.5 ct × 1000 = 1500.00
    expect(paths(createMemoReceiveSchema.safeParse(input({ lines: [line({ discount: { type: "PERCENT", value: "100.01" } })] })))).toEqual(["lines.0.discount.value:too_big"]);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ discount: { type: "PERCENT", value: "100" } })] })).success).toBe(true);
    expect(paths(createMemoReceiveSchema.safeParse(input({ lines: [line({ discount: { type: "AMOUNT", value: "1500.01" } })] })))).toEqual(["lines.0.discount.value:exceeds_gross"]);
    expect(createMemoReceiveSchema.safeParse(input({ lines: [line({ discount: { type: "AMOUNT", value: "1500" } })] })).success).toBe(true);
    // subtotal = 1500 − 100 = 1400.00
    const discounted = [line({ discount: { type: "AMOUNT", value: "100" } })];
    expect(paths(createMemoReceiveSchema.safeParse(input({ lines: discounted, discount: { type: "AMOUNT", value: "1400.01" } })))).toEqual(["discount.value:exceeds_subtotal"]);
    expect(createMemoReceiveSchema.safeParse(input({ lines: discounted, discount: { type: "AMOUNT", value: "1400" } })).success).toBe(true);
    expect(paths(createMemoReceiveSchema.safeParse(input({ discount: { type: "PERCENT", value: "101" } })))).toEqual(["discount.value:too_big"]);
  });

});

describe("Stock ID (SA-MR-04)", () => {
  it("UT-MR-ID1 is the 2-digit Asia/Bangkok year of the save + 4 digits", () => {
    expect(stockIdYear(new Date("2026-10-29T03:00:00Z"))).toBe(26);
    // 2026-12-31 17:30 UTC is already 2027-01-01 00:30 in Bangkok.
    expect(stockIdYear(new Date("2026-12-31T17:30:00Z"))).toBe(27);
    expect(stockIdYear(new Date("2026-12-31T16:59:59Z"))).toBe(26);
    expect(stockIdYear(new Date("2100-06-01T00:00:00Z"))).toBe(0);
    expect(formatStockId(26, 1)).toBe("260001");
    expect(formatStockId(27, 9999)).toBe("279999");
    expect(formatStockId(5, 42)).toBe("050042");
  });

  it("UT-MR-ID2 past 9,999 the number carries into the next prefix (owner Q-MR-09, INV-20261029-002)", () => {
    expect(formatStockId(26, 9_998)).toBe("269998");
    expect(formatStockId(26, 10_000)).toBe("270000");
    expect(formatStockId(26, 10_005)).toBe("270005");
    expect(formatStockId(5, 10_001)).toBe("060001");
    expect(formatStockId(99, 10_000)).toBe("1000000");
    expect(formatStockId(99, STOCK_NO_MAX)).toHaveLength(10);
  });
});

describe("issueStockIds (SA-MR-04; Memo Receive only since ADR-0051)", () => {
  // BE-LS-003: the first statement is the fixed advisory lock, the second the counter upsert.
  const counter = (lastNo: number | null) => ({
    $queryRaw: vi.fn().mockResolvedValueOnce([{ locked: 1 }]).mockImplementation(async () => (lastNo === null ? [] : [{ last_no: lastNo }])),
  }) as unknown as Tx & { $queryRaw: ReturnType<typeof vi.fn> };
  const code = async (promise: Promise<unknown>) => {
    try { await promise; } catch (error) { return error instanceof HttpException ? (error.getResponse() as { error: { code: string } }).error.code : String(error); }
    return "issued";
  };
  const now = new Date("2026-11-04T03:00:00Z");

  it("UT-PU-B05 issues consecutive ids from the shared counter; none needed → no query", async () => {
    const tx = counter(12);
    expect(await issueStockIds(tx, 3, now)).toEqual(["260010", "260011", "260012"]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    const idle = counter(1);
    expect(await issueStockIds(idle, 0, now)).toEqual([]);
    expect(idle.$queryRaw).not.toHaveBeenCalled();
  });

  it("UT-PU-B05 the INTEGER limit refuses with MEMO_RECEIVE_STOCK_ID_EXHAUSTED (the only caller since ADR-0051)", async () => {
    expect(await code(issueStockIds(counter(null), 2, now))).toBe("MEMO_RECEIVE_STOCK_ID_EXHAUSTED");
    expect(await code(issueStockIds(counter(STOCK_NO_MAX + 1), 1, now))).toBe("MEMO_RECEIVE_STOCK_ID_EXHAUSTED");
  });

  it("UT-MR-ID3 no 9,999 ceiling: 9,998 + 3 → 269999, 270000, 270001; one statement that seeds from earlier years", async () => {
    const tx = counter(10_001);
    expect(await issueStockIds(tx, 3, now)).toEqual(["269999", "270000", "270001"]);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    const sql = (tx.$queryRaw.mock.calls[1][0] as { sql: string }).sql;
    expect(sql).toMatch(/WITH prior AS \([\s\S]*"year" < \?::smallint ORDER BY "year" FOR SHARE/);
    expect(sql).toContain(`ON CONFLICT ("year") DO UPDATE SET "last_no" = GREATEST(`);
    expect(sql).not.toContain("9999");
    expect(await code(issueStockIds(counter(STOCK_NO_MAX), 1, now))).toBe("issued");
  });

  it("UT-LS-B09 (BE-LS-003, ADR-0052 D5) takes the fixed advisory lock first and reads the clock only after it", async () => {
    const order: string[] = [];
    const tx = {
      $queryRaw: vi.fn(async (query: { sql: string }) => {
        order.push(query.sql.includes("pg_advisory_xact_lock") ? "lock" : "counter");
        return query.sql.includes("pg_advisory_xact_lock") ? [{ locked: 1 }] : [{ last_no: 3 }];
      }),
    } as unknown as Tx;
    const clock = vi.fn(() => {
      order.push("clock");
      return new Date("2026-12-31T17:00:00Z"); // 2027-01-01 00:00 in Bangkok
    });
    expect(await issueStockIds(tx, 2, clock)).toEqual(["270002", "270003"]);
    expect(order).toEqual(["lock", "clock", "counter"]);
    const lockSql = ((tx.$queryRaw as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as { sql: string; values: unknown[] });
    expect(lockSql.values).toEqual([STOCK_ID_LOCK_KEY]);
  });
});

describe("Memo Stock prices (SA-MR-06/11)", () => {
  const D = (value: string) => new Prisma.Decimal(value);
  it("UT-MR-P1 net unit price = line amount ÷ received basis, 4 dp half-up; zero basis falls back to the price", () => {
    const base = { priceUnit: "PER_CT", pcs: 3, weightCt: D("1.5"), unitPrice: D("1000"), discountType: "NONE", discountValue: D("0") };
    expect(netUnitPrice({ ...base, amount: D("1500") }).toFixed(4)).toBe("1000.0000");
    expect(netUnitPrice({ ...base, amount: D("1350"), discountType: "PERCENT", discountValue: D("10") }).toFixed(4)).toBe("900.0000");
    expect(netUnitPrice({ ...base, amount: D("1400"), discountType: "AMOUNT", discountValue: D("100") }).toFixed(4)).toBe("933.3333");
    expect(netUnitPrice({ ...base, priceUnit: "PER_PCS", unitPrice: D("500"), amount: D("1000") }).toFixed(4)).toBe("333.3333");
    expect(netUnitPrice({ ...base, priceUnit: "PER_PCS", pcs: 3, unitPrice: D("1"), amount: D("2") }).toFixed(4)).toBe("0.6667");
    expect(netUnitPrice({ ...base, weightCt: D("0"), amount: D("0"), discountType: "PERCENT", discountValue: D("25") }).toFixed(4)).toBe("750.0000");
    expect(netUnitPrice({ ...base, weightCt: D("0"), amount: D("0") }).toFixed(4)).toBe("1000.0000");
  });

  it("UT-MR-P2 dialog amount = line amount × pending ÷ received (CTS by weight, PCS by pieces), exact when fully pending", () => {
    const row = { price_unit: "PER_CT", received_pcs: 3, received_weight_ct: D("1.5"), pending_pcs: 3, pending_weight_ct: D("1.5"), line_amount: D("1333.33") };
    expect(pendingAmount(row).toFixed(2)).toBe("1333.33");
    expect(pendingAmount({ ...row, pending_weight_ct: D("0.5") }).toFixed(2)).toBe("444.44");
    expect(pendingAmount({ ...row, price_unit: "PER_PCS", pending_pcs: 1, pending_weight_ct: D("1.5") }).toFixed(2)).toBe("444.44");
    expect(pendingAmount({ ...row, price_unit: "PER_PCS", pending_pcs: 2 }).toFixed(2)).toBe("888.89");
    expect(pendingAmount({ ...row, received_weight_ct: D("0"), pending_weight_ct: D("0"), line_amount: D("0") }).toFixed(2)).toBe("0.00");
  });

});

describe("Memo Stock approval totals (INV-20261031-001)", () => {
  it("UT-MS-T1 sums lines that name the same item and keeps each line's position for error paths", () => {
    const D = (value: string) => new Prisma.Decimal(value);
    const totals = totalPerItem([
      { memoStockId: "a", pcs: 2, weightCt: D("1"), index: 0 },
      { memoStockId: "b", pcs: 1, weightCt: D("0.4"), index: 1 },
      { memoStockId: "a", pcs: 3, weightCt: D("1.5"), index: 2 },
    ]);
    expect(totals.map((total) => [total.memoStockId, total.pcs, total.weightCt.toFixed(3), total.indexes])).toEqual([
      ["a", 5, "2.500", [0, 2]],
      ["b", 1, "0.400", [1]],
    ]);
  });
});

describe("INV-20261029-003 net unit price fits memo_stock (DECIMAL(18,4))", () => {
  const line = (patch: Record<string, unknown>) =>
    ({ priceUnit: "PER_PCS", pcs: 1, weightCt: "1.000", unitPrice: "100.00", discount: { type: "NONE", value: "0" }, ...patch }) as never;

  it("refuses at save a line whose net unit price cannot be stored, so approve never overflows", () => {
    expect(oversizeNetUnitPrices([line({ unitPrice: "1000000000000000.00" })])).toEqual([{ path: "lines.0.unitPrice", code: "too_big" }]);
    // 0.001 ct priced so the per-carat net is above 14 integer digits.
    expect(oversizeNetUnitPrices([line({}), line({ priceUnit: "PER_CT", weightCt: "0.001", unitPrice: "100000000000000.00" })])).toEqual([{ path: "lines.1.unitPrice", code: "too_big" }]);
  });

  it("accepts the largest storable net, normal prices, a discount that brings it under, and a zero basis", () => {
    expect(oversizeNetUnitPrices([line({ unitPrice: "99999999999999.99" })])).toEqual([]);
    expect(oversizeNetUnitPrices([line({ unitPrice: "150000000000000.00", discount: { type: "PERCENT", value: "50" } })])).toEqual([]);
    expect(oversizeNetUnitPrices([line({ priceUnit: "PER_CT", weightCt: "0", pcs: 1, unitPrice: "100.00" }), line({ unitPrice: "12500.50" })])).toEqual([]);
  });
});
