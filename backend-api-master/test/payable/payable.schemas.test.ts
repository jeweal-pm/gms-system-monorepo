import { describe, expect, it } from "vitest";
import { zodFieldErrors } from "../../src/common/errors";
import { createPayableSchema, payableListSchema, payableOutstandingSchema, updatePayableSchema } from "../../src/payable/payable.schemas";

/** UT-PA-B01 / UT-PA-B02 (payable SA rev 2 api-contract "Input rules"): strict input, lines, payments and the balance rule. */

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const V = "33333333-3333-4333-8333-333333333333";
const S = "44444444-4444-4444-8444-444444444444";
const A = "55555555-aaaa-4555-8555-555555555555";

const valid = (patch: Record<string, unknown> = {}) => ({
  docDate: "2026-12-01", vendorId: V, ref: "", documentNote: "",
  lines: [{ purchaseId: P1, paidAmount: "600.00", remark: "" }, { purchaseId: P2, paidAmount: "400.00", remark: "" }],
  payments: [
    { method: "BANK_TRANSFER", amount: "700.00", bankAccountId: A.toUpperCase(), paidAt: "2026-12-01T10:00:00+07:00", slipFileId: S },
    { method: "CASH", amount: "300.00" },
  ],
  ...patch,
});

const errors = (value: unknown, schema: typeof createPayableSchema | typeof payableListSchema | typeof payableOutstandingSchema = createPayableSchema) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? [] : zodFieldErrors(parsed.error);
};

describe("UT-PA-B01 payable input", () => {
  it("accepts a valid input; lower-cases the bank account id; shapes payments per method", () => {
    const parsed = createPayableSchema.parse(valid());
    expect(parsed.payments[0]).toEqual({ method: "BANK_TRANSFER", amount: "700.00", bankAccountId: A, paidAt: "2026-12-01T10:00:00+07:00", slipFileId: S });
    expect(parsed.payments[1]).toEqual({ method: "CASH", amount: "300.00" });
    expect(updatePayableSchema.parse({ id: P1, expectedVersion: 2, ...valid() }).lines).toHaveLength(2);
  });

  it("strict: unknown keys (currency, grandTotal, actor) are refused", () => {
    expect(errors(valid({ currency: "THB" }))).toEqual([expect.objectContaining({ code: "unrecognized_keys" })]);
    expect(errors(valid({ grandTotal: "1000.00" }))).toEqual([expect.objectContaining({ code: "unrecognized_keys" })]);
  });

  it("lines: 1–50, distinct purchases, Paid > 0 with ≤ 2 decimals", () => {
    expect(errors(valid({ lines: [], payments: [{ method: "CASH", amount: "1.00" }] }))).toContainEqual({ path: "lines", code: "required" });
    const many = Array.from({ length: 51 }, (_, index) => ({ purchaseId: `11111111-1111-4111-8111-${String(index).padStart(12, "0")}`, paidAmount: "1.00", remark: "" }));
    expect(errors(valid({ lines: many, payments: [{ method: "CASH", amount: "51.00" }] }))).toEqual([{ path: "lines", code: "too_many" }]);
    expect(errors(valid({ lines: [{ purchaseId: P1, paidAmount: "500.00", remark: "" }, { purchaseId: P1, paidAmount: "500.00", remark: "" }] }))).toContainEqual({ path: "lines.1.purchaseId", code: "duplicate" });
    expect(errors(valid({ lines: [{ purchaseId: P1, paidAmount: "0.00", remark: "" }], payments: [{ method: "CASH", amount: "1.00" }] }))).toContainEqual({ path: "lines.0.paidAmount", code: "required" });
    expect(errors(valid({ lines: [{ purchaseId: P1, paidAmount: "1.001", remark: "" }] })).map((error) => error.path)).toContain("lines.0.paidAmount");
    expect(errors(valid({ lines: [{ purchaseId: P1, paidAmount: "-1", remark: "" }] })).map((error) => error.path)).toContain("lines.0.paidAmount");
  });

  it("payments: 1–4, each method once, per-method fields (required / not_allowed / too_long)", () => {
    expect(errors(valid({ payments: [] }))).toContainEqual({ path: "payments", code: "required" });
    const five = ["CASH", "CARD", "OTHER", "BANK_TRANSFER", "CASH"].map((method) => ({ method, amount: "200.00" }));
    expect(errors(valid({ payments: five }))).toEqual([{ path: "payments", code: "too_many" }]);
    expect(errors(valid({ payments: [{ method: "CASH", amount: "500.00" }, { method: "CASH", amount: "500.00" }] }))).toContainEqual({ path: "payments.1.method", code: "duplicate" });
    expect(errors(valid({ payments: [{ method: "BANK_TRANSFER", amount: "1000.00" }] }))).toEqual([
      { path: "payments.0.bankAccountId", code: "required" }, { path: "payments.0.paidAt", code: "required" },
    ]);
    expect(errors(valid({ payments: [{ method: "BANK_TRANSFER", amount: "1000.00", bankAccountId: A, paidAt: "2026-12-01T10:00:00" }] }))).toEqual([{ path: "payments.0.paidAt", code: "invalid" }]);
    expect(errors(valid({ payments: [{ method: "CARD", amount: "1000.00", note: "", slipFileId: S }] }))).toEqual([{ path: "payments.0.slipFileId", code: "not_allowed" }]);
    expect(errors(valid({ payments: [{ method: "OTHER", amount: "1000.00", note: "  " }] }))).toEqual([{ path: "payments.0.note", code: "required" }]);
    expect(errors(valid({ payments: [{ method: "CARD", amount: "1000.00", note: "y".repeat(201) }] }))).toEqual([{ path: "payments.0.note", code: "too_long" }]);
    expect(errors(valid({ payments: [{ method: "CASH", amount: "0" }] })).map((error) => `${error.path}:${error.code}`)).toContain("payments.0.amount:required");
    expect(errors(valid({ payments: [{ method: "CHEQUE", amount: "1000.00" }] })).map((error) => error.path)).toContain("payments.0.method");
  });

  it("UT-PA-B02 balance: short / over with params.difference (absolute), equal passes", () => {
    expect(errors(valid({ payments: [{ method: "CASH", amount: "900.00" }] }))).toEqual([{ path: "payments", code: "short", params: { difference: "100.00" } }]);
    expect(errors(valid({ payments: [{ method: "CASH", amount: "1000.50" }] }))).toEqual([{ path: "payments", code: "over", params: { difference: "0.50" } }]);
    expect(errors(valid({ payments: [{ method: "CASH", amount: "1000" }] }))).toEqual([]);
  });

  it("list and picker ranges: to ≥ from, ≤ 366 days; limit ≤ 50", () => {
    expect(errors({ from: "2026-12-02", to: "2026-12-01" }, payableListSchema)).toEqual([{ path: "to", code: "before_from" }]);
    expect(errors({ from: "2025-01-01", to: "2026-12-01" }, payableListSchema)).toEqual([{ path: "to", code: "range_too_long" }]);
    expect(errors({ from: "2025-12-01", to: "2026-12-01" }, payableListSchema)).toEqual([]);
    expect(errors({ vendorId: V, limit: 51 }, payableOutstandingSchema).map((error) => error.path)).toEqual(["limit"]);
    expect(payableOutstandingSchema.parse({ vendorId: V })).toMatchObject({ sort: "docDate", dir: "desc", limit: 50 });
  });
});

describe("UT-CBA-B05 BANK_TRANSFER bank account (company-bank-accounts SA-CBA-07, breaking)", () => {
  const transfer = (fields: Record<string, unknown>) => valid({ payments: [{ method: "BANK_TRANSFER", amount: "1000.00", paidAt: "2026-12-01T10:00:00Z", ...fields }] });

  it("requires bankAccountId; a non-uuid is invalid", () => {
    expect(errors(transfer({}))).toEqual([{ path: "payments.0.bankAccountId", code: "required" }]);
    expect(errors(transfer({ bankAccountId: "" }))).toEqual([{ path: "payments.0.bankAccountId", code: "required" }]);
    expect(errors(transfer({ bankAccountId: "KBank" }))).toEqual([{ path: "payments.0.bankAccountId", code: "invalid" }]);
    expect(errors(transfer({ bankAccountId: A }))).toEqual([]);
  });

  it("bankName is not_allowed for every method (the server writes the snapshot)", () => {
    expect(errors(transfer({ bankAccountId: A, bankName: "KBank" }))).toEqual([{ path: "payments.0.bankName", code: "not_allowed" }]);
    expect(errors(transfer({ bankAccountId: A, bankName: null }))).toEqual([{ path: "payments.0.bankName", code: "not_allowed" }]);
    expect(errors(valid({ payments: [{ method: "CASH", amount: "1000.00", bankName: "K" }] }))).toEqual([{ path: "payments.0.bankName", code: "not_allowed" }]);
  });

  it("other methods refuse bankAccountId", () => {
    for (const method of ["CASH", "CARD", "OTHER"]) {
      const payment = { method, amount: "1000.00", bankAccountId: A, ...(method === "CASH" ? {} : { note: "n" }) };
      expect(errors(valid({ payments: [payment] }))).toEqual([{ path: "payments.0.bankAccountId", code: "not_allowed" }]);
    }
  });
});
