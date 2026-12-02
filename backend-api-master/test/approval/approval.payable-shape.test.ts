import { describe, expect, it } from "vitest";
import { pendingSql, toApprovalRow } from "../../src/approval/approval.service";
import { APPROVAL_REGISTRY } from "../../src/approval/approval.registry";

/**
 * UT-PA-B06 (payable SA rev 2 SA-PA-20, ADR-0061 D6): the Approve Center `payment` row shape — no due date, 0 pcs,
 * 0.000 weight, no stone preview, sort `qty` = line count, search includes the paid purchases' doc nos — while every
 * existing type keeps the stone shape.
 */
const flat = (sql: string) => sql.replace(/\s+/g, " ").trim();
const base = { sort: "submittedAt" as const, dir: "asc" as const, q: undefined, limit: 50, after: null };
const ID = "0b9f3c4e-1d2a-4b3c-8d4e-5f6a7b8c9d0e";

describe("UT-PA-B06 Approve Center payment shape", () => {
  it("registry: payable entry, vendor party, payment shape; existing types stay stone", () => {
    expect(APPROVAL_REGISTRY.payable).toEqual({ type: "payable", menu: "payable", table: "payable", lineTable: "payable_line", parentColumn: "payable_id", party: "vendor", stock: "purchaseDocNo", shape: "payment" });
    for (const type of ["quotation", "reserve", "memo-receive", "memo-return", "memo-out", "memo-out-return", "purchase-order", "purchase"] as const) {
      expect(APPROVAL_REGISTRY[type].shape).toBe("stone");
    }
  });

  it("payable page: NULL due date, 0 pcs, 0.000 weight, no stones and no lateral line scan", () => {
    const text = flat(pendingSql(APPROVAL_REGISTRY.payable, base).sql);
    expect(text).toContain(`NULL::text AS "dueDate"`);
    expect(text).toContain(`0 AS "totalPcs", '0.000'::text AS "totalWeightCt"`);
    expect(text).toContain(`ARRAY[]::text[] AS "stoneNames", 0 AS "stoneCount"`);
    expect(text).not.toContain("LATERAL");
    expect(text).not.toContain("total_pcs");
    expect(text).toContain(`FROM "partner"."payable" d WHERE d."status" = 'PENDING_APPROVAL' AND d."deleted_at" IS NULL ORDER BY d."submitted_at" ASC, d."id" ASC`);
    expect(text).toContain(`d."vendor_name_snapshot" AS "partyName"`);
  });

  it("sort qty orders by line count (keyset on line_count)", () => {
    const text = flat(pendingSql(APPROVAL_REGISTRY.payable, { ...base, sort: "qty", dir: "desc", after: { keys: ["3"], id: ID } }).sql);
    expect(text).toContain(`ORDER BY d."line_count" DESC, d."id" DESC`);
    expect(text).toContain(`(d."line_count", d."id") < (?::numeric, ?::uuid)`);
  });

  it("search: doc no, vendor, ref and the purchase doc no snapshot of the lines", () => {
    const text = flat(pendingSql(APPROVAL_REGISTRY.payable, { ...base, q: "PU-1" }).sql);
    expect(text).toContain(`EXISTS (SELECT 1 FROM "partner"."payable_line" l WHERE l."payable_id" = d."id" AND l."purchase_doc_no_snapshot" ILIKE ? ESCAPE '\\')`);
    expect(text).not.toContain(`l."stone"`);
  });

  it("existing types unchanged: due date, pcs, weight and the stone preview", () => {
    const text = flat(pendingSql(APPROVAL_REGISTRY.purchase, { ...base, sort: "qty" }).sql);
    expect(text).toContain(`to_char(d."due_date", 'YYYY-MM-DD') AS "dueDate"`);
    expect(text).toContain(`d."total_pcs" AS "totalPcs"`);
    expect(text).toContain("LEFT JOIN LATERAL");
    expect(text).toContain(`ORDER BY d."total_weight_ct" ASC`);
  });

  it("row mapping keeps a null due date", () => {
    const row = toApprovalRow("payable", {
      id: ID, docNo: "PAGMS2609001", docDate: "2026-12-01", dueDate: null, version: 3, partyId: ID, partyCode: "V1", partyName: "Vendor",
      ref: "", currency: "THB", grandTotal: "1000.00", lineCount: 2, totalPcs: 0, totalWeightCt: "0.000",
      submittedAt: new Date("2026-12-01T03:00:00Z"), submittedBy: "u", submittedByName: null, revisionCount: 0,
      reviewAction: null, reviewNote: null, reviewedAt: null, reviewedByName: null, updatedAt: new Date("2026-12-01T03:00:00Z"), stoneNames: [], stoneCount: 0,
    });
    expect(row).toMatchObject({ type: "payable", dueDate: null, totalPcs: 0, totalWeightCt: "0.000", stoneNames: [], moreStoneCount: 0, lineCount: 2 });
  });
});
