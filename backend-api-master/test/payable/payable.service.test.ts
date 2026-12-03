import { HttpException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { computeLines, decodeListCursor, decodeOutstandingCursor, encodeListCursor, encodeOutstandingCursor } from "../../src/payable/payable.service";
import { Dec } from "../../src/payable/payable.amounts";

vi.mock("../../src/database/prisma-client", async () => (await import("../partner-shared/prisma-fake")).prismaModule);


/** UT-PA-B05 (picker / list cursors) and the per-line reference / amount checks of SA-PA-06 (pure, no database). */

const ID = "0b9f3c4e-1d2a-4b3c-8d4e-5f6a7b8c9d0e";
const V = "33333333-3333-4333-8333-333333333333";

function failure(run: () => unknown) {
  try { run(); } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: { code: string; fieldErrors?: unknown[] } };
      return { status: error.getStatus(), code: body.error.code, fieldErrors: body.error.fieldErrors };
    }
    throw error;
  }
  throw new Error("expected a failure");
}

describe("UT-PA-B05 cursors", () => {
  it.each([
    ["docDate", "2026-11-30"], ["dueDate", "2026-12-31"], ["docNo", "PU-12"], ["grandTotal", "35123.46"], ["outstanding", "0.01"],
  ] as const)("picker cursor round-trips for %s", (sort, value) => {
    expect(decodeOutstandingCursor(encodeOutstandingCursor(sort, value, ID), sort)).toEqual({ value, id: ID });
  });

  it("picker cursor: another sort, a bad value shape, extra keys or garbage → VALIDATION_ERROR cursor", () => {
    const bad = { status: 400, code: "VALIDATION_ERROR", fieldErrors: [{ path: "cursor", code: "invalid" }] };
    expect(failure(() => decodeOutstandingCursor(encodeOutstandingCursor("docDate", "2026-11-30", ID), "docNo"))).toEqual(bad);
    expect(failure(() => decodeOutstandingCursor(encodeOutstandingCursor("grandTotal", "1e9", ID), "grandTotal"))).toEqual(bad);
    const extra = Buffer.from(JSON.stringify({ s: "docNo", v: "A", i: ID, k: 2, x: 1 })).toString("base64url");
    expect(failure(() => decodeOutstandingCursor(extra, "docNo"))).toEqual(bad);
    const version = Buffer.from(JSON.stringify({ s: "docNo", v: "A", i: ID, k: 1 })).toString("base64url");
    expect(failure(() => decodeOutstandingCursor(version, "docNo"))).toEqual(bad);
    expect(failure(() => decodeOutstandingCursor("!!", "docNo"))).toEqual(bad);
    expect(failure(() => decodeOutstandingCursor(Buffer.from("[1]").toString("base64url"), "docNo"))).toEqual(bad);
  });

  it("list cursor round-trips and refuses foreign shapes", () => {
    const cursor = encodeListCursor("2026-12-01", "2026-12-01T03:00:00.000Z", ID);
    expect(decodeListCursor(cursor)).toEqual({ docDate: "2026-12-01", createdAt: "2026-12-01T03:00:00.000Z", id: ID });
    expect(failure(() => decodeListCursor(encodeOutstandingCursor("docNo", "A", ID)))).toMatchObject({ code: "VALIDATION_ERROR" });
  });
});

describe("SA-PA-06 computeLines (under the purchase locks)", () => {
  const purchase = (id: string, patch: Record<string, unknown> = {}) => ({
    id, docNo: `PU-${id.slice(0, 2)}`, status: "APPROVED", vendorId: V, currencyCode: "THB", exchangeRate: null,
    grandTotal: "1000.00", paidAmount: "100.00", reservedAmount: "200.00", deletedAt: null, ...patch,
  });
  const P1 = "11111111-1111-4111-8111-111111111111";
  const P2 = "22222222-2222-4222-8222-222222222222";
  const P3 = "33333333-3333-4333-8333-333333333334";
  const P4 = "44444444-4444-4444-8444-444444444444";
  const line = (purchaseId: string, paidAmount: string) => ({ purchaseId, paidAmount, remark: "" });

  it("computes doc amounts (THB 1:1; USD exact settle) and the outstanding cap", () => {
    const locked = new Map([[P1, purchase(P1)], [P2, purchase(P2, { currencyCode: "USD", exchangeRate: "35.123456", paidAmount: "0.00", reservedAmount: "0.00" })]]);
    const lines = computeLines([line(P1, "700.00"), line(P2, "35123.46")], locked as never, V, "THB", new Map());
    expect(lines.map((entry) => [entry.paidAmountDoc.toFixed(2), entry.rate.toString()])).toEqual([["700.00", "1"], ["1000.00", "35.123456"]]);
  });

  it("own holding is added back (edit of a reserving payable)", () => {
    const locked = new Map([[P1, purchase(P1)]]);
    expect(failure(() => computeLines([line(P1, "800.00")], locked as never, V, "THB", new Map()))).toMatchObject({
      status: 409, code: "PAYABLE_EXCEEDS_OUTSTANDING", fieldErrors: [{ path: "lines.0.paidAmount", code: "exceeds_outstanding", params: { outstanding: "700.00" } }],
    });
    expect(computeLines([line(P1, "800.00")], locked as never, V, "THB", new Map([[P1, new Dec("200.00")]]))[0].paidAmountDoc.toFixed(2)).toBe("800.00");
  });

  it("every invalid reference is listed (missing, deleted, not approved, other vendor, rate missing)", () => {
    const locked = new Map([
      [P2, purchase(P2, { deletedAt: new Date() })],
      [P3, purchase(P3, { status: "PENDING_APPROVAL" })],
      [P4, purchase(P4, { currencyCode: "USD", exchangeRate: null })],
      [ID, purchase(ID, { vendorId: P1 })],
    ]);
    expect(failure(() => computeLines([line(P1, "1"), line(P2, "1"), line(P3, "1"), line(P4, "1"), line(ID, "1")], locked as never, V, "THB", new Map()))).toEqual({
      status: 422, code: "PAYABLE_REFERENCE_INVALID", fieldErrors: [
        { path: "lines.0.purchaseId", code: "invalid_reference" }, { path: "lines.1.purchaseId", code: "invalid_reference" },
        { path: "lines.2.purchaseId", code: "invalid_reference" }, { path: "lines.3.purchaseId", code: "rate_missing" },
        { path: "lines.4.purchaseId", code: "invalid_reference" },
      ],
    });
  });

  it("a doc amount of 0.00 is VALIDATION_ERROR too_small", () => {
    const locked = new Map([[P1, purchase(P1, { currencyCode: "USD", exchangeRate: "35" })]]);
    expect(failure(() => computeLines([line(P1, "0.01")], locked as never, V, "THB", new Map()))).toEqual({
      status: 400, code: "VALIDATION_ERROR", fieldErrors: [{ path: "lines.0.paidAmount", code: "too_small" }],
    });
  });
});
