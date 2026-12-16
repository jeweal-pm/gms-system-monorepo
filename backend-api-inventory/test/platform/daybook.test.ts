import { describe, expect, it, vi } from "vitest";
import {
  countByStatus, DAYBOOK_TABLES, daybookCountsQuery, daybookCursorWhere, daybookFilters, daybookKeyset, daybookOrder, decodeDaybookCursor, encodeDaybookCursor, zeroFilledCounts,
} from "../../src/platform/daybook";
import type { Db } from "../../src/platform/db";
import { parse } from "../../src/platform/http";
import { listQuerySchema as saleList, daybookCountsQuerySchema as saleCounts } from "../../src/modules/sale/schemas";
import { listQuerySchema as receivableList, daybookCountsQuerySchema as receivableCounts } from "../../src/modules/receivable/schemas";
import { listQuerySchema as loadList, daybookCountsQuerySchema as loadCounts } from "../../src/modules/load-to-stock/schemas";
import { listQuerySchema as mergeList, daybookCountsQuerySchema as mergeCounts } from "../../src/modules/merge-split/schemas";
import { listQuerySchema as adjustmentList, daybookCountsQuerySchema as adjustmentCounts } from "../../src/modules/stock-adjustment/schemas";
import { listQuerySchema as transferList, daybookCountsQuerySchema as transferCounts } from "../../src/modules/stock-transfer-location/schemas";
import { decodeListCursor, encodeListCursor } from "../../src/modules/receivable/read";

/** UT-DBK-03 / UT-DBK-04 (daybook-filters SA rev 1 testing.md): inventory helper and the six list / counts schemas. */
const ID = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";
const C = "2026-12-01T03:00:00.000Z";

function fieldErrors(run: () => unknown): { path: string; code: string }[] {
  try { run(); } catch (error) { return (error as { details: { fieldErrors: { path: string; code: string }[] } }).details.fieldErrors; }
  throw new Error("expected a failure");
}
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("UT-DBK-03 platform/daybook.ts", () => {
  it("statuses: one comma list, unique known values, ≤ 5", () => {
    expect(parse(daybookCountsQuery(), {})).toEqual({});
    expect(parse(saleList, { statuses: "PENDING_APPROVAL,REVISION_REQUESTED" }).statuses).toEqual(["PENDING_APPROVAL", "REVISION_REQUESTED"]);
    expect(parse(saleList, { statuses: "DRAFT, REJECTED" }).statuses).toEqual(["DRAFT", "REJECTED"]);
    for (const bad of ["", "DRAFT,DRAFT", "NOPE", "DRAFT,", "CANCELLED"]) expect(fieldErrors(() => parse(saleList, { statuses: bad }))).toEqual([{ path: "statuses", code: "invalid" }]);
    expect(fieldErrors(() => parse(saleList, { statuses: "DRAFT,PENDING_APPROVAL,REVISION_REQUESTED,APPROVED,REJECTED,DRAFT" }))).toEqual([{ path: "statuses", code: "too_big" }]);
  });

  it("range, conflict and sort", () => {
    expect(fieldErrors(() => parse(saleList, { from: "2026-12-02", to: "2026-12-01" }))).toEqual([{ path: "to", code: "before_from" }]);
    expect(parse(saleList, { from: "2025-12-01", to: "2026-12-02" })).toMatchObject({ from: "2025-12-01" });
    expect(fieldErrors(() => parse(saleList, { from: "2025-12-01", to: "2026-12-03" }))).toEqual([{ path: "to", code: "range_too_long" }]);
    expect(fieldErrors(() => parse(saleList, { status: "DRAFT", statuses: "DRAFT" }))).toEqual([{ path: "statuses", code: "conflict" }]);
    expect(fieldErrors(() => parse(saleList, { sort: "random" }))[0].path).toBe("sort");
    expect(fieldErrors(() => parse(saleList, { from: "2026-02-30" }))[0]).toEqual({ path: "from", code: "invalid_date" });
  });

  it("cursor: 3-key and 2-key forms, direction-aware, legacy v:1 accepted, strict keys", () => {
    const newest = encodeDaybookCursor({ d: "2026-12-01", c: C, i: ID });
    const oldest = encodeDaybookCursor({ d: "2026-12-01", c: C, i: ID }, "oldest");
    expect(JSON.parse(Buffer.from(oldest, "base64url").toString())).toEqual({ d: "2026-12-01", c: C, i: ID, o: "a" });
    expect(decodeDaybookCursor(newest, "newest", { createdAt: true })).toEqual({ d: "2026-12-01", c: C, i: ID });
    expect(decodeDaybookCursor(oldest, "oldest", { createdAt: true })).toEqual({ d: "2026-12-01", c: C, i: ID });
    const adj = encodeDaybookCursor({ d: "2026-12-01", i: ID }, "oldest");
    expect(decodeDaybookCursor(adj, "oldest", { createdAt: false })).toEqual({ d: "2026-12-01", i: ID });
    expect(decodeDaybookCursor(b64({ d: "2026-12-01", c: C, i: ID, v: 1 }), "newest", { createdAt: true })).toEqual({ d: "2026-12-01", c: C, i: ID });
    expect(decodeListCursor(encodeListCursor("2026-12-01", C, ID))).toEqual({ docDate: "2026-12-01", createdAt: C, id: ID });
    for (const [value, sort, createdAt] of [
      [newest, "oldest", true], [oldest, "newest", true], [newest, "newest", false], [adj, "oldest", true],
      [b64({ d: "2026-12-01", c: C, i: ID, x: 1 }), "newest", true], [b64({ d: "2026-12-01", c: "x", i: ID }), "newest", true],
      [b64({ d: "2026-12-01", c: C, i: ID, v: 2 }), "newest", true], [b64({ d: "2026-12-01", c: C, i: ID, o: "z" }), "newest", true],
      [b64({ d: "2026-13-01", c: C, i: ID }), "newest", true], [b64({ d: "2026-02-30", i: ID, o: "a" }), "oldest", false], // INV-20261120-001 H2
      ["", "newest", true], ["%%", "newest", true], [b64([1]), "newest", true],
    ] as const) {
      expect(fieldErrors(() => decodeDaybookCursor(value, sort, { createdAt }))).toEqual([{ path: "cursor", code: "invalid" }]);
    }
  });

  it("SQL fragments: user values are bind parameters; raw text only from closed enums", () => {
    const filters = daybookFilters(DAYBOOK_TABLES.sale, { customerId: P, from: "2026-12-01", to: "2026-12-31", statuses: ["DRAFT", "REJECTED"] });
    expect(filters.map((sql) => sql.sql)).toEqual(['h."customer_id" = ?::uuid', 'h."doc_date" >= ?::date', 'h."doc_date" <= ?::date', 'h."status" IN (?,?)']);
    expect(filters.flatMap((sql) => sql.values)).toEqual([P, "2026-12-01", "2026-12-31", "DRAFT", "REJECTED"]);
    expect(daybookFilters(DAYBOOK_TABLES.mergeSplit, { customerId: P })).toEqual([]);
    expect(daybookFilters(DAYBOOK_TABLES.loadToStock, { vendorId: P })[0].sql).toBe('h."vendor_id" = ?::uuid');
    expect(daybookKeyset(DAYBOOK_TABLES.sale, "newest", { d: "2026-12-01", c: C, i: ID }).sql).toBe('(h."doc_date", h."created_at", h."id") < (?::date, ?::timestamptz, ?::uuid)');
    expect(daybookKeyset(DAYBOOK_TABLES.stockAdjustment, "oldest", { d: "2026-12-01", i: ID }).sql).toBe('(h."doc_date", h."id") > (?::date, ?::uuid)');
    expect(daybookOrder(DAYBOOK_TABLES.sale).sql).toBe('h."doc_date" DESC, h."created_at" DESC, h."id" DESC');
    expect(daybookOrder(DAYBOOK_TABLES.stockAdjustment, "oldest").sql).toBe('h."doc_date" ASC, h."id" ASC');
    expect(daybookCursorWhere(DAYBOOK_TABLES.sale, "newest", undefined)).toBeNull();
  });

  it("countByStatus: one statement, deleted / provisional excluded, zero-filled", async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ status: "APPROVED", n: 3 }, { status: "PENDING_APPROVAL", n: 1 }, { status: "OTHER", n: 7 }]);
    const result = await countByStatus({ $queryRaw: queryRaw } as unknown as Db, DAYBOOK_TABLES.sale, { from: "2026-12-01", customerId: P });
    expect(result).toEqual({ counts: { DRAFT: 0, PENDING_APPROVAL: 1, REVISION_REQUESTED: 0, APPROVED: 3, REJECTED: 0 }, total: 4 });
    expect(queryRaw).toHaveBeenCalledTimes(1);
    const sqlText = (queryRaw.mock.calls[0][0] as readonly string[]).join("?");
    expect(sqlText).toContain('FROM "inventory".');
    expect(sqlText).toContain("GROUP BY h.\"status\"");
    expect(zeroFilledCounts([])).toEqual({ counts: { DRAFT: 0, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 0, REJECTED: 0 }, total: 0 });
  });
});

describe("UT-DBK-04 module schemas", () => {
  const lists = [["sale", saleList], ["receivable", receivableList], ["load-to-stock", loadList], ["merge-split", mergeList], ["stock-adjustment", adjustmentList], ["stock-transfer-location", transferList]] as const;
  it.each(lists)("%s: statuses / sort / from / to accepted; old queries unchanged", (_name, schema) => {
    expect(parse(schema, { statuses: "DRAFT,APPROVED", sort: "oldest", from: "2026-12-01", to: "2026-12-31" })).toMatchObject({ statuses: ["DRAFT", "APPROVED"], sort: "oldest" });
    expect(parse(schema, {})).not.toHaveProperty("statuses");
    expect(fieldErrors(() => parse(schema, { status: "DRAFT", statuses: "DRAFT" }))).toEqual([{ path: "statuses", code: "conflict" }]);
  });

  it("party keys per module", () => {
    expect(parse(saleList, { customerId: P }).customerId).toBe(P);
    expect(parse(receivableList, { customerId: P }).customerId).toBe(P);
    expect(parse(loadList, { vendorId: P }).vendorId).toBe(P);
    expect(() => parse(saleList, { vendorId: P })).toThrow();
    expect(() => parse(loadList, { customerId: P })).toThrow();
    for (const schema of [mergeList, adjustmentList, transferList]) expect(() => parse(schema, { customerId: P })).toThrow();
    expect(parse(mergeList, { mode: "SPLIT" }).mode).toBe("SPLIT");
  });

  it("counts queries: strict, own party key, no statuses / sort", () => {
    expect(parse(saleCounts, { customerId: P, from: "2026-12-01", to: "2026-12-31" })).toEqual({ customerId: P, from: "2026-12-01", to: "2026-12-31" });
    expect(parse(receivableCounts, {})).toEqual({});
    expect(parse(loadCounts, { vendorId: P })).toEqual({ vendorId: P });
    for (const schema of [mergeCounts, adjustmentCounts, transferCounts]) {
      expect(parse(schema, { from: "2026-12-01" })).toEqual({ from: "2026-12-01" });
      expect(() => parse(schema, { customerId: P })).toThrow();
    }
    expect(() => parse(saleCounts, { statuses: "DRAFT" })).toThrow();
    expect(() => parse(loadCounts, { sort: "oldest" })).toThrow();
    expect(fieldErrors(() => parse(saleCounts, { from: "2026-12-02", to: "2026-12-01" }))).toEqual([{ path: "to", code: "before_from" }]);
  });
});
