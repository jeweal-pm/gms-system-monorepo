import { HttpException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import {
  countByStatus, daybookKeyset, daybookOrderBy, decodeDaybookCursor, docDateWhere, encodeDaybookCursor, statusWhere, zeroFilledCounts,
} from "../../src/common/daybook";
import { memoReceiveListSchema } from "../../src/trade-document/memo-schemas";
import { purchaseOrderListSchema } from "../../src/purchase-order/purchase-order.schemas";
import { purchaseListSchema } from "../../src/purchase/purchase.schemas";
import { quotationDaybookCountsSchema, quotationListSchema } from "../../src/quotation/quotation.schemas";
import { payableDaybookCountsSchema, payableListSchema } from "../../src/payable/payable.schemas";
import { documentDaybookCountsSchema } from "../../src/trade-document/document-engine";
import { decodeListCursor, encodeListCursor } from "../../src/payable/payable.service";

/** UT-DBK-01 / UT-DBK-02 (daybook-filters SA rev 1 testing.md): master helper and list / counts schemas. */
const ID = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";
const KEY = { docDate: "2026-12-01", createdAt: "2026-12-01T03:00:00.000Z", id: ID };

function fieldErrors(run: () => unknown) {
  try { run(); } catch (error) {
    if (error instanceof HttpException) return (error.getResponse() as { error: { fieldErrors: { path: string; code: string }[] } }).error.fieldErrors;
    throw error;
  }
  throw new Error("expected a failure");
}
const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; code: string; params?: unknown }[] } }) =>
  (result.error?.issues ?? []).map((issue) => `${issue.path.join(".")}:${(issue.params as { code?: string } | undefined)?.code ?? issue.code}`);

describe("UT-DBK-01 cursor, keyset, order, counts", () => {
  it("round-trips newest and oldest; the direction is in the cursor", () => {
    const newest = encodeDaybookCursor(KEY);
    const oldest = encodeDaybookCursor(KEY, "oldest");
    expect(JSON.parse(Buffer.from(newest, "base64url").toString())).toEqual({ d: KEY.docDate, c: KEY.createdAt, i: ID, v: 1 });
    expect(JSON.parse(Buffer.from(oldest, "base64url").toString())).toEqual({ d: KEY.docDate, c: KEY.createdAt, i: ID, v: 1, o: "a" });
    expect(decodeDaybookCursor(newest, "newest")).toEqual(KEY);
    expect(decodeDaybookCursor(oldest, "oldest")).toEqual(KEY);
  });

  it("refuses a cursor of the other direction, malformed or over-long cursors", () => {
    expect(fieldErrors(() => decodeDaybookCursor(encodeDaybookCursor(KEY), "oldest"))).toEqual([{ path: "cursor", code: "invalid" }]);
    expect(fieldErrors(() => decodeDaybookCursor(encodeDaybookCursor(KEY, "oldest"), "newest"))).toEqual([{ path: "cursor", code: "invalid" }]);
    const extra = Buffer.from(JSON.stringify({ d: KEY.docDate, c: KEY.createdAt, i: ID, v: 1, x: 1 })).toString("base64url");
    const badO = Buffer.from(JSON.stringify({ d: KEY.docDate, c: KEY.createdAt, i: ID, v: 1, o: "d" })).toString("base64url");
    for (const bad of ["", "%%", extra, badO, Buffer.from("[1]").toString("base64url"), "a".repeat(301)]) {
      expect(fieldErrors(() => decodeDaybookCursor(bad, "newest"))).toEqual([{ path: "cursor", code: "invalid" }]);
    }
    expect(fieldErrors(() => decodeDaybookCursor(encodeDaybookCursor(KEY), "newest", 10))).toEqual([{ path: "cursor", code: "invalid" }]);
  });

  it("a pre-Daybook cursor (no o) still decodes as newest; payable wrappers keep their shape", () => {
    const legacy = Buffer.from(JSON.stringify({ d: KEY.docDate, c: KEY.createdAt, i: ID, v: 1 })).toString("base64url");
    expect(decodeDaybookCursor(legacy, "newest")).toEqual(KEY);
    expect(decodeListCursor(encodeListCursor(KEY.docDate, KEY.createdAt, ID))).toEqual(KEY);
  });

  it("keyset and order follow the sort", () => {
    const date = new Date("2026-12-01T00:00:00.000Z");
    const created = new Date(KEY.createdAt);
    expect(daybookKeyset("newest", KEY)).toEqual({ OR: [{ docDate: { lt: date } }, { docDate: date, createdAt: { lt: created } }, { docDate: date, createdAt: created, id: { lt: ID } }] });
    expect(daybookKeyset("oldest", KEY)).toEqual({ OR: [{ docDate: { gt: date } }, { docDate: date, createdAt: { gt: created } }, { docDate: date, createdAt: created, id: { gt: ID } }] });
    expect(daybookOrderBy()).toEqual([{ docDate: "desc" }, { createdAt: "desc" }, { id: "desc" }]);
    expect(daybookOrderBy("oldest")).toEqual([{ docDate: "asc" }, { createdAt: "asc" }, { id: "asc" }]);
  });

  it("period and status filters", () => {
    expect(docDateWhere()).toEqual({});
    expect(docDateWhere("2026-12-01")).toEqual({ docDate: { gte: new Date("2026-12-01T00:00:00.000Z") } });
    expect(docDateWhere("2026-12-01", "2026-12-31")).toEqual({ docDate: { gte: new Date("2026-12-01T00:00:00.000Z"), lte: new Date("2026-12-31T00:00:00.000Z") } });
    expect(statusWhere()).toEqual({});
    expect(statusWhere(undefined, "DRAFT")).toEqual({ status: "DRAFT" });
    expect(statusWhere(["DRAFT", "REJECTED"])).toEqual({ status: { in: ["DRAFT", "REJECTED"] } });
  });

  it("countByStatus is one groupBy and zero-fills; unknown statuses (CANCELLED) are ignored", async () => {
    const groupBy = vi.fn().mockResolvedValue([{ status: "APPROVED", _count: { _all: 4 } }, { status: "DRAFT", _count: { _all: 2 } }, { status: "CANCELLED", _count: { _all: 9 } }]);
    const where = { deletedAt: null };
    await expect(countByStatus({ groupBy }, where)).resolves.toEqual({
      counts: { DRAFT: 2, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 4, REJECTED: 0 }, total: 6,
    });
    expect(groupBy).toHaveBeenCalledTimes(1);
    expect(groupBy).toHaveBeenCalledWith({ by: ["status"], where, _count: { _all: true } });
    expect(zeroFilledCounts([])).toEqual({ counts: { DRAFT: 0, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 0, REJECTED: 0 }, total: 0 });
  });
});

describe("UT-DBK-02 list and counts schemas", () => {
  const lists = [
    ["memo documents (engine)", memoReceiveListSchema],
    ["purchase order", purchaseOrderListSchema],
    ["purchase", purchaseListSchema],
    ["quotation", quotationListSchema],
    ["payable", payableListSchema],
  ] as const;

  it.each(lists)("%s: statuses + sort accepted; existing input unchanged", (_name, schema) => {
    expect(schema.parse({})).not.toHaveProperty("sort");
    expect(schema.parse({ statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED"], sort: "oldest", from: "2026-12-01", to: "2026-12-31" }))
      .toMatchObject({ statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED"], sort: "oldest" });
  });

  it.each(lists)("%s: statuses unique, known, 1…n; sort enum; range ≤ 366 days", (_name, schema) => {
    expect(issues(schema.safeParse({ statuses: ["DRAFT", "DRAFT"] }))).toEqual(["statuses:invalid"]);
    expect(issues(schema.safeParse({ statuses: ["NOPE"] }))).toEqual(["statuses:invalid"]);
    expect(issues(schema.safeParse({ statuses: [] }))).toEqual(["statuses:too_small"]);
    expect(issues(schema.safeParse({ statuses: ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED", "CANCELLED", "DRAFT"] }))).toEqual(["statuses:too_big"]);
    expect(issues(schema.safeParse({ sort: "random" }))).toEqual(["sort:invalid_value"]);
    expect(issues(schema.safeParse({ from: "2026-12-02", to: "2026-12-01" }))).toEqual(["to:before_from"]);
    expect(schema.safeParse({ from: "2025-12-01", to: "2026-12-02" }).success).toBe(true); // 366 days
    expect(issues(schema.safeParse({ from: "2025-12-01", to: "2026-12-03" }))).toEqual(["to:range_too_long"]);
    expect(schema.safeParse({ unknown: 1 }).success).toBe(false);
  });

  it("status + statuses together is a conflict (documents with the legacy status)", () => {
    for (const schema of [memoReceiveListSchema, purchaseOrderListSchema, purchaseListSchema, quotationListSchema]) {
      expect(issues(schema.safeParse({ status: "DRAFT", statuses: ["DRAFT"] }))).toEqual(["statuses:conflict"]);
    }
  });

  it("quotation also accepts CANCELLED; payable has no legacy status", () => {
    expect(quotationListSchema.parse({ statuses: ["CANCELLED"] }).statuses).toEqual(["CANCELLED"]);
    expect(issues(memoReceiveListSchema.safeParse({ statuses: ["CANCELLED"] }))).toEqual(["statuses:invalid"]);
    expect(payableListSchema.safeParse({ status: "DRAFT" }).success).toBe(false);
  });

  it("counts: strict, party key per document, no range = All time, range rules", () => {
    expect(documentDaybookCountsSchema.parse({})).toEqual({});
    expect(documentDaybookCountsSchema.parse({ partyId: P, from: "2026-12-01", to: "2026-12-31" })).toEqual({ partyId: P, from: "2026-12-01", to: "2026-12-31" });
    expect(quotationDaybookCountsSchema.parse({ customerId: P })).toEqual({ customerId: P });
    expect(payableDaybookCountsSchema.parse({ vendorId: P })).toEqual({ vendorId: P });
    expect(documentDaybookCountsSchema.safeParse({ customerId: P }).success).toBe(false);
    expect(documentDaybookCountsSchema.safeParse({ statuses: ["DRAFT"] }).success).toBe(false);
    expect(documentDaybookCountsSchema.safeParse({ partyId: "x" }).success).toBe(false);
    expect(issues(payableDaybookCountsSchema.safeParse({ from: "2026-12-02", to: "2026-12-01" }))).toEqual(["to:before_from"]);
    expect(issues(quotationDaybookCountsSchema.safeParse({ from: "2025-01-01", to: "2026-12-31" }))).toEqual(["to:range_too_long"]);
  });
});
