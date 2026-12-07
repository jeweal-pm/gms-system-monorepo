import { describe, expect, it } from "vitest";
import { zodFieldErrors } from "../../src/common/errors";
import { osPayableOptionsSchema, osPayablePayablesSchema, osPayableRowsSchema } from "../../src/os-payable/os-payable.schemas";

/** UT-OP-B01 / UT-OP-B05 (os-payable SA rev 1 + rev 2 testing.md): strict inputs, defaults, bounds and the contract field-error codes. */
const A = "11111111-1111-4111-8111-111111111111";
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString().padStart(12, "0")}`;

function errors(schema: { safeParse(value: unknown): { success: boolean; error?: unknown } }, value: unknown) {
  const parsed = schema.safeParse(value);
  expect(parsed.success).toBe(false);
  return zodFieldErrors(parsed.error as never).map(({ path, code }) => ({ path, code }));
}

describe("UT-OP-B01 osPayable.rows input", () => {
  it("applies the defaults (rev 2: status all, dueDate asc, page 1, size 25)", () => {
    expect(osPayableRowsSchema.parse({})).toEqual({ status: "all", sort: "dueDate", dir: "asc", page: 1, pageSize: 25 });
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

  it("UT-OP-B05 due range: both or neither, dueFrom <= dueTo, span <= 366 days, inclusive bounds", () => {
    expect(osPayableRowsSchema.parse({ dueFrom: "2026-01-01", dueTo: "2027-01-02" })).toMatchObject({ dueFrom: "2026-01-01", dueTo: "2027-01-02" });
    expect(osPayableRowsSchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-01" })).toMatchObject({ dueFrom: "2026-12-01", dueTo: "2026-12-01" });
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-12-02", dueTo: "2026-12-01" })).toEqual([{ path: "dueTo", code: "before_from" }]);
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-01-01", dueTo: "2027-01-03" })).toEqual([{ path: "dueTo", code: "range_too_long" }]);
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-12-01" })).toEqual([{ path: "dueTo", code: "required" }]);
    expect(errors(osPayableRowsSchema, { dueTo: "2026-12-31" })).toEqual([{ path: "dueFrom", code: "required" }]);
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-12-01", dueTo: "" })).toEqual([{ path: "dueTo", code: "required" }]);
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-13-01", dueTo: "2026-12-31" })[0]).toMatchObject({ path: "dueFrom" });
    expect(errors(osPayableRowsSchema, { dueFrom: "2026-12-01", dueTo: "31/12/2026" })[0]).toMatchObject({ path: "dueTo" });
    const blank = osPayableRowsSchema.parse({ dueFrom: "", dueTo: "" });
    expect(blank).not.toHaveProperty("dueFrom");
    expect(blank).not.toHaveProperty("dueTo");
  });

  it("UT-OP-B05 the revision 1 doc-date keys from / to are refused", () => {
    expect(errors(osPayableRowsSchema, { from: "2026-12-01", to: "2026-12-31" })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
    expect(errors(osPayableRowsSchema, { from: "2026-12-01" })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
  });

  it("paging: page 1..200, pageSize 10 | 25 | 50", () => {
    expect(osPayableRowsSchema.parse({ page: 200, pageSize: 50 })).toMatchObject({ page: 200, pageSize: 50 });
    expect(errors(osPayableRowsSchema, { page: 201 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { page: 0 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { page: 1.5 })[0]).toMatchObject({ path: "page" });
    expect(errors(osPayableRowsSchema, { pageSize: 20 })[0]).toMatchObject({ path: "pageSize" });
  });

  it("status / sort / dir enumerations (rev 2: all / settled)", () => {
    expect(osPayableRowsSchema.parse({ status: "dueIn7Days", sort: "paid", dir: "desc" })).toMatchObject({ status: "dueIn7Days", sort: "paid", dir: "desc" });
    for (const status of ["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"]) expect(osPayableRowsSchema.parse({ status }).status).toBe(status);
    expect(errors(osPayableRowsSchema, { status: "paid" })[0]).toMatchObject({ path: "status" });
    expect(errors(osPayableRowsSchema, { status: "SETTLED" })[0]).toMatchObject({ path: "status" });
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

  it("UT-OP-B05 options: optional strict { dueFrom, dueTo } with the rows range rules", () => {
    expect(osPayableOptionsSchema.parse(undefined)).toEqual({});
    expect(osPayableOptionsSchema.parse({})).toEqual({});
    expect(osPayableOptionsSchema.parse({ dueFrom: "", dueTo: "" })).toEqual({});
    expect(osPayableOptionsSchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })).toEqual({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(errors(osPayableOptionsSchema, { q: "x" })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
    expect(errors(osPayableOptionsSchema, { from: "2026-12-01", to: "2026-12-31" })).toEqual([{ path: "(root)", code: "unrecognized_keys" }]);
    expect(errors(osPayableOptionsSchema, { dueFrom: "2026-12-01" })).toEqual([{ path: "dueTo", code: "required" }]);
    expect(errors(osPayableOptionsSchema, { dueTo: "2026-12-01" })).toEqual([{ path: "dueFrom", code: "required" }]);
    expect(errors(osPayableOptionsSchema, { dueFrom: "2026-12-02", dueTo: "2026-12-01" })).toEqual([{ path: "dueTo", code: "before_from" }]);
    expect(errors(osPayableOptionsSchema, { dueFrom: "2026-01-01", dueTo: "2027-01-03" })).toEqual([{ path: "dueTo", code: "range_too_long" }]);
  });
});
