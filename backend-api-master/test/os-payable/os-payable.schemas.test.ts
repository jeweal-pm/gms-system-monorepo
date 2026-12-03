import { describe, expect, it } from "vitest";
import { zodFieldErrors } from "../../src/common/errors";
import { osPayableOptionsSchema, osPayablePayablesSchema, osPayableRowsSchema } from "../../src/os-payable/os-payable.schemas";

/** UT-OP-B01 (os-payable SA rev 1 testing.md): strict inputs, defaults, bounds and the contract field-error codes. */
const A = "11111111-1111-4111-8111-111111111111";
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;

function errors(schema: { safeParse(value: unknown): { success: boolean; error?: unknown } }, value: unknown) {
  const parsed = schema.safeParse(value);
  expect(parsed.success).toBe(false);
  return zodFieldErrors(parsed.error as never).map(({ path, code }) => ({ path, code }));
}

describe("UT-OP-B01 osPayable.rows input", () => {
  it("applies the defaults (notSettled, dueDate asc, page 1, size 25)", () => {
    expect(osPayableRowsSchema.parse({})).toEqual({ status: "notSettled", sort: "dueDate", dir: "asc", page: 1, pageSize: 25 });
  });

  it("dir defaults to desc for docDate, asc for the other keys; an explicit dir wins", () => {
    expect(osPayableRowsSchema.parse({ sort: "docDate" }).dir).toBe("desc");
    expect(osPayableRowsSchema.parse({ sort: "balance" }).dir).toBe("asc");
    expect(osPayableRowsSchema.parse({ sort: "docDate", dir: "asc" }).dir).toBe("asc");
  });

  it("trims q, treats blank as absent, refuses > 100 characters with too_big", () => {
    expect(osPayableRowsSchema.parse({ q: "  PU26  " }).q).toBe("PU26");
    expect(osPayableRowsSchema.parse({ q: "   " })).not.toHaveProperty("q");
    expect(osPayableRowsSchema.parse({ q: "x".repeat(100) }).q).toHaveLength(100);
    expect(errors(osPayableRowsSchema, { q: "x".repeat(101) })).toEqual([{ path: "q", code: "too_big" }]);
  });

  it("refuses unknown keys", () => {
    expect(errors(osPayableRowsSchema, { customerIds: [A] })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
  });

  it("dates: from <= to, span <= 366 days, inclusive bounds", () => {
    expect(osPayableRowsSchema.parse({ from: "2026-01-01", to: "2027-01-02" })).toMatchObject({ from: "2026-01-01", to: "2027-01-02" });
    expect(errors(osPayableRowsSchema, { from: "2026-12-02", to: "2026-12-01" })).toEqual([{ path: "to", code: "before_from" }]);
    expect(errors(osPayableRowsSchema, { from: "2026-01-01", to: "2027-01-03" })).toEqual([{ path: "to", code: "range_too_long" }]);
    expect(errors(osPayableRowsSchema, { from: "2026-13-01" })[0]).toMatchObject({ path: "from" });
    expect(osPayableRowsSchema.parse({ from: "", to: "" })).not.toHaveProperty("from");
  });

  it("paging: page 1..200, pageSize 10 | 25 | 50", () => {
    expect(osPayableRowsSchema.parse({ page: 200, pageSize: 50 })).toMatchObject({ page: 200, pageSize: 50 });
    expect(errors(osPayableRowsSchema, { page: 201 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { page: 0 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { page: 1.5 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { pageSize: 20 })[0]).toMatchObject({ path: "pageSize" });
  });

  it("status / sort / dir enumerations", () => {
    expect(osPayableRowsSchema.parse({ status: "dueIn7Days", sort: "paid", dir: "desc" })).toMatchObject({ status: "dueIn7Days", sort: "paid", dir: "desc" });
    expect(errors(osPayableRowsSchema, { status: "paid" })[0]).toMatchObject({ path: "status" });
    expect(errors(osPayableRowsSchema, { sort: "customer" })[0]).toMatchObject({ path: "sort" });
    expect(errors(osPayableRowsSchema, { dir: "up" })[0]).toMatchObject({ path: "dir" });
  });

  it("vendorIds: de-duplicated lower-case, [] = absent, <= 50, bad uuid → invalid", () => {
    expect(osPayableRowsSchema.parse({ vendorIds: [A, A.toUpperCase()] }).vendorIds).toEqual([A]);
    expect(osPayableRowsSchema.parse({ vendorIds: [] })).not.toHaveProperty("vendorIds");
    expect(osPayableRowsSchema.parse({ vendorIds: Array.from({ length: 50 }, (_, i) => uuid(i)) }).vendorIds).toHaveLength(50);
    expect(errors(osPayableRowsSchema, { vendorIds: Array.from({ length: 51 }, (_, i) => uuid(i)) })).toEqual([{ path: "vendorIds", code: "too_many" }]);
    expect(errors(osPayableRowsSchema, { vendorIds: ["nope"] })).toEqual([{ path: "vendorIds", code: "invalid" }]);
    expect(errors(osPayableRowsSchema, { vendorIds: "a,b" })).toEqual([{ path: "vendorIds", code: "invalid" }]);
    expect(errors(osPayableRowsSchema, { vendorIds: [1] })).toEqual([{ path: "vendorIds", code: "invalid" }]);
  });
});

describe("UT-OP-B01 osPayable.payables / options input", () => {
  it("purchaseIds 1..25, de-duplicated; empty / missing → required; 26 → too_many; bad → invalid", () => {
    expect(osPayablePayablesSchema.parse({ purchaseIds: [A, A] })).toEqual({ purchaseIds: [A] });
    expect(osPayablePayablesSchema.parse({ purchaseIds: Array.from({ length: 25 }, (_, i) => uuid(i)) }).purchaseIds).toHaveLength(25);
    expect(errors(osPayablePayablesSchema, { purchaseIds: [] })).toEqual([{ path: "purchaseIds", code: "required" }]);
    expect(errors(osPayablePayablesSchema, {})).toEqual([{ path: "purchaseIds", code: "required" }]);
    expect(errors(osPayablePayablesSchema, { purchaseIds: Array.from({ length: 26 }, (_, i) => uuid(i)) })).toEqual([{ path: "purchaseIds", code: "too_many" }]);
    expect(errors(osPayablePayablesSchema, { purchaseIds: [A, "x"] })).toEqual([{ path: "purchaseIds", code: "invalid" }]);
    expect(errors(osPayablePayablesSchema, { purchaseIds: [A], extra: 1 })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
  });

  it("options takes no input", () => {
    expect(osPayableOptionsSchema.parse(undefined)).toBeUndefined();
    expect(osPayableOptionsSchema.parse({})).toEqual({});
    expect(osPayableOptionsSchema.safeParse({ q: "x" }).success).toBe(false);
  });
});
