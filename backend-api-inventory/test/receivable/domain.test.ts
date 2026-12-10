/* eslint-disable @typescript-eslint/no-explicit-any -- the api-master payable helper is loaded untyped for the parity check */
import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../../src/platform/db";
import { AppError } from "../../src/platform/errors";
import { INVENTORY_APPROVAL_TYPES, approvalTypeSchema } from "../../src/platform/approval/settings";
import { NOTIFICATION_DOCUMENT_TYPES } from "../../src/platform/notification/store";
import { MasterApi, type ReceivablePrepared } from "../../src/platform/master-api";
import { createLogger } from "../../src/platform/logger";
import { balanceOf, counterDeltas, holdingOf, lineRate, ownHolding, round2, settleLine, toCompany } from "../../src/modules/receivable/amounts";
import { computeLines, isEditableStatus, referenceCode, type SaleRow } from "../../src/modules/receivable/repository";
import {
  decodeListCursor, decodeOutstandingCursor, encodeListCursor, encodeOutstandingCursor, flowOf,
} from "../../src/modules/receivable/read";
import { listQuerySchema, outstandingQuerySchema, pendingQuerySchema, receivableInputSchema, receivableUpdateSchema } from "../../src/modules/receivable/schemas";
import { saveStatus } from "../../src/modules/receivable/service";
import { flowFlags, receivableAmounts } from "../../src/modules/sale/read";
import { masterModule } from "../support/harness";

/**
 * receivable SA rev 1 testing.md unit checks: UT-RC-B01 (schemas), B02 (balance), B03 (amount parity with master
 * payable.amounts.ts), B04 (counter plan), B05 (cursors), B06 (flow flags incl. the Sale `usedBy`), platform wiring and
 * the master client calls (no DB).
 */
const D = (value: string | number) => new Prisma.Decimal(value);
const SALE = "0193a6c0-0000-7000-8000-00000000000a";
const SALE2 = "0193a6c0-0000-7000-8000-00000000000b";
const CUSTOMER = "0193a6c0-0000-7000-8000-0000000000c1";
const SLIP = "0193a6c0-0000-7000-8000-0000000000f1";
const ACCOUNT = "0193a6c0-0000-7000-8000-0000000000ba";

const body = (patch: Record<string, unknown> = {}) => ({
  docDate: "2026-12-02", customerId: CUSTOMER, ref: "", documentNote: "",
  lines: [{ saleId: SALE, receivedAmount: "100.00", remark: "" }],
  payments: [{ method: "CASH", amount: "100.00" }],
  ...patch,
});
const issues = (value: unknown, schema = receivableInputSchema) => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => `${issue.path.join(".")}:${(issue as { params?: { code?: string } }).params?.code ?? issue.code}`);
};

describe("UT-RC-B01 input schema", () => {
  it("accepts a valid body; strict keys; no currency input; shapes payments per method", () => {
    const parsed = receivableInputSchema.parse(body({ payments: [
      { method: "BANK_TRANSFER", amount: "40", bankAccountId: ACCOUNT.toUpperCase(), paidAt: "2026-12-02T10:00:00+07:00", slipFileId: SLIP },
      { method: "CASH", amount: "20" }, { method: "CARD", amount: "20", note: "visa" }, { method: "OTHER", amount: "20", note: " cheque " },
    ] }));
    expect(parsed.payments).toEqual([
      { method: "BANK_TRANSFER", amount: "40", bankAccountId: ACCOUNT, paidAt: "2026-12-02T10:00:00+07:00", slipFileId: SLIP },
      { method: "CASH", amount: "20" }, { method: "CARD", amount: "20", note: "visa" }, { method: "OTHER", amount: "20", note: "cheque" },
    ]);
    expect(issues(body({ currency: "THB" }))).toEqual([":unrecognized_keys"]);
    expect(issues({ ...body(), extra: 1 })).toEqual([":unrecognized_keys"]);
    expect(receivableUpdateSchema.parse({ ...body(), expectedVersion: 2 }).expectedVersion).toBe(2);
    expect(issues(body(), receivableUpdateSchema as never)).toContain("expectedVersion:invalid_type");
  });

  it("lines: 1–50, distinct saleId, receivedAmount > 0 with ≤ 2 dp", () => {
    expect(issues(body({ lines: [], payments: [{ method: "CASH", amount: "1" }] }))).toContain("lines:required");
    const many = Array.from({ length: 51 }, (_, index) => ({ saleId: `0193a6c0-0000-7000-8000-${String(index).padStart(12, "0")}`, receivedAmount: "1", remark: "" }));
    expect(issues(body({ lines: many, payments: [{ method: "CASH", amount: "51" }] }))).toEqual(["lines:too_many"]);
    expect(issues(body({ lines: [{ saleId: SALE, receivedAmount: "50" }, { saleId: SALE, receivedAmount: "50" }] }))).toEqual(["lines.1.saleId:duplicate"]);
    expect(issues(body({ lines: [{ saleId: SALE, receivedAmount: "0" }], payments: [{ method: "CASH", amount: "1" }] }))).toContain("lines.0.receivedAmount:required");
    expect(issues(body({ lines: [{ saleId: SALE, receivedAmount: "1.001" }] }))).toContain("lines.0.receivedAmount:invalid_format");
    expect(issues(body({ lines: [{ saleId: SALE, receivedAmount: "100", remark: "x".repeat(251) }] }))).toContain("lines.0.remark:too_big");
  });

  it("payments: 1–4, each method once, per-method fields (required / not_allowed / too_long)", () => {
    expect(issues(body({ payments: [] }))).toContain("payments:required");
    expect(issues(body({ payments: Array.from({ length: 5 }, () => ({ method: "CASH", amount: "20" })) }))).toEqual(["payments:too_many"]);
    expect(issues(body({ payments: [{ method: "CASH", amount: "50" }, { method: "CASH", amount: "50" }] }))).toEqual(["payments.1.method:duplicate"]);
    expect(issues(body({ payments: [{ method: "BANK_TRANSFER", amount: "100" }] }))).toEqual(["payments.0.bankAccountId:required", "payments.0.paidAt:required"]);
    expect(issues(body({ payments: [{ method: "BANK_TRANSFER", amount: "100", bankAccountId: "x", paidAt: "2026-12-02" }] }))).toEqual(["payments.0.bankAccountId:invalid", "payments.0.paidAt:invalid"]);
    expect(issues(body({ payments: [{ method: "CASH", amount: "100", note: "x" }] }))).toEqual(["payments.0.note:not_allowed"]);
    expect(issues(body({ payments: [{ method: "CARD", amount: "100", bankName: "B" }] }))).toEqual(["payments.0.bankName:not_allowed"]);
    expect(issues(body({ payments: [{ method: "OTHER", amount: "100", note: "  " }] }))).toEqual(["payments.0.note:required"]);
    expect(issues(body({ payments: [{ method: "CARD", amount: "100", note: "x".repeat(201) }] }))).toEqual(["payments.0.note:too_long"]);
  });
});

describe("UT-RC-B02 balance rule", () => {
  it("short / over with the absolute difference; equal → none; reported on `payments` by the schema", () => {
    expect(balanceOf(["100.10", "0.20"], ["100.30"])).toBeNull();
    expect(balanceOf(["100"], ["99.99"])).toEqual({ code: "short", difference: "0.01" });
    expect(balanceOf(["100"], ["60", "45.5"])).toEqual({ code: "over", difference: "5.50" });
    const parsed = receivableInputSchema.safeParse(body({ payments: [{ method: "CASH", amount: "90" }] }));
    expect(parsed.success).toBe(false);
    expect(parsed.error!.issues[0]).toMatchObject({ path: ["payments"], params: { code: "short", params: { difference: "10.00" } } });
  });
});

describe("UT-RC-B03 amount helper parity with master payable.amounts.ts", () => {
  it("vectors of UT-PA-B03: 1,000.00 USD × 35.123456 → 35,123.46; exact settle; 10,000.00 → 284.71; too_small", async () => {
    const payable: any = await masterModule("src/payable/payable.amounts");
    const rate = D("35.123456");
    expect(toCompany(D("1000.00"), rate).toFixed(2)).toBe("35123.46");
    const exact = settleLine(D("35123.46"), rate, D("1000.00"));
    expect(exact).toMatchObject({ ok: true });
    expect((exact as { receivedAmountDoc: Prisma.Decimal }).receivedAmountDoc.toFixed(2)).toBe("1000.00");
    const partial = settleLine(D("10000.00"), rate, D("1000.00"));
    expect((partial as { receivedAmountDoc: Prisma.Decimal }).receivedAmountDoc.toFixed(2)).toBe("284.71");
    expect(settleLine(D("0.01"), rate, D("1000.00"))).toEqual({ ok: false, code: "too_small" });
    const over = settleLine(D("35123.47"), rate, D("1000.00"));
    expect(over).toMatchObject({ ok: false, code: "exceeds_outstanding" });
    expect((over as { outstanding: Prisma.Decimal }).outstanding.toFixed(2)).toBe("35123.46");
    // Parity over a grid of rates / amounts / availabilities with the master implementation.
    for (const r of ["1", "35.123456", "0.027", "1.5"]) {
      for (const avail of ["0", "0.01", "1000.00", "333.33"]) {
        for (const amount of ["0.01", "1.00", "100.00", "35123.46", "500.00"]) {
          const mine = settleLine(D(amount), D(r), D(avail));
          const theirs = payable.settleLine(new payable.Dec(amount), new payable.Dec(r), new payable.Dec(avail));
          expect(mine.ok).toBe(theirs.ok);
          if (mine.ok && theirs.ok) expect(mine.receivedAmountDoc.toFixed(2)).toBe(theirs.paidAmountDoc.toFixed(2));
          if (!mine.ok && !theirs.ok) expect(mine.code).toBe(theirs.code);
        }
      }
    }
    expect(lineRate("THB", "THB", null)!.toFixed(0)).toBe("1");
    expect(lineRate("USD", "THB", null)).toBeNull();
    expect(lineRate("USD", "THB", D("0"))).toBeNull();
    expect(round2(D("1.005")).toFixed(2)).toBe("1.01");
    expect(balanceOf(["1.005"], ["1.01"])).toEqual(payable.balanceOf(["1.005"], ["1.01"]));
  });
});

describe("UT-RC-B04 counter plan", () => {
  const line = (saleId: string, doc: string) => ({ saleId, receivedAmountDoc: D(doc) });
  const plain = (deltas: ReturnType<typeof counterDeltas>) => ({
    reserved: Object.fromEntries([...deltas.reserved].map(([id, value]) => [id, value.toFixed(2)])),
    received: Object.fromEntries([...deltas.received].map(([id, value]) => [id, value.toFixed(2)])),
  });
  it("holdings per status; per-transition deltas (added, raised, lowered, removed)", () => {
    expect(["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"].map((status) => holdingOf(status))).toEqual([null, "reserved", "reserved", "received", null]);
    expect(holdingOf("APPROVED", true)).toBeNull();
    expect(plain(counterDeltas(null, [], null, [line(SALE, "10")]))).toEqual({ reserved: {}, received: {} });
    expect(plain(counterDeltas(null, [], "received", [line(SALE, "10")]))).toEqual({ reserved: {}, received: { [SALE]: "10.00" } });
    expect(plain(counterDeltas(null, [line(SALE, "10")], "reserved", [line(SALE, "10")]))).toEqual({ reserved: { [SALE]: "10.00" }, received: {} });
    expect(plain(counterDeltas("reserved", [line(SALE, "10")], "received", [line(SALE, "10")]))).toEqual({ reserved: { [SALE]: "-10.00" }, received: { [SALE]: "10.00" } });
    expect(plain(counterDeltas("reserved", [line(SALE, "10")], null, []))).toEqual({ reserved: { [SALE]: "-10.00" }, received: {} });
    expect(plain(counterDeltas("reserved", [line(SALE, "10")], "reserved", [line(SALE, "10")]))).toEqual({ reserved: {}, received: {} });
    expect(plain(counterDeltas("received", [line(SALE, "10"), line(SALE2, "5")], "received", [line(SALE, "12"), line(SALE2, "5")]))).toEqual({ reserved: {}, received: { [SALE]: "2.00" } });
    expect(plain(counterDeltas("received", [line(SALE, "10")], "received", [line(SALE, "7")]))).toEqual({ reserved: {}, received: { [SALE]: "-3.00" } });
    expect(plain(counterDeltas("received", [line(SALE, "10")], "received", [line(SALE2, "4")]))).toEqual({ reserved: {}, received: { [SALE]: "-10.00", [SALE2]: "4.00" } });
    expect([...ownHolding(null, [line(SALE, "1")])]).toEqual([]);
    expect(ownHolding("reserved", [line(SALE, "1"), line(SALE, "2")]).get(SALE)!.toFixed(2)).toBe("3.00");
  });

  it("saveStatus (ADR-0050 rule 1) and the editable rule", () => {
    expect(saveStatus(true, null)).toEqual({ status: "DRAFT", autoApproved: false });
    expect(saveStatus(false, null)).toEqual({ status: "APPROVED", autoApproved: true });
    expect(saveStatus(false, { status: "DRAFT", auto_approved: false })).toEqual({ status: "APPROVED", autoApproved: true });
    expect(saveStatus(false, { status: "REVISION_REQUESTED", auto_approved: false })).toEqual({ status: "REVISION_REQUESTED", autoApproved: false });
    expect(saveStatus(true, { status: "APPROVED", auto_approved: true })).toEqual({ status: "APPROVED", autoApproved: true });
    expect(() => saveStatus(true, { status: "PENDING_APPROVAL", auto_approved: false })).toThrow(TypeError);
    expect([
      { status: "DRAFT", auto_approved: false }, { status: "REVISION_REQUESTED", auto_approved: false }, { status: "APPROVED", auto_approved: true },
      { status: "APPROVED", auto_approved: false }, { status: "PENDING_APPROVAL", auto_approved: false }, { status: "REJECTED", auto_approved: false },
    ].map(isEditableStatus)).toEqual([true, true, true, false, false, false]);
  });

  it("computeLines: SA-RC-04 reference codes for every failing line, then exceeds / too_small; own holding added back", () => {
    const sale = (patch: Partial<SaleRow> = {}): SaleRow => ({
      id: SALE, doc_no: "SL1", status: "APPROVED", provisional: false, sync_state: "IDLE", customer_id: CUSTOMER, currency_code: "USD",
      exchange_rate: "35.123456", grand_total: "1000.00", received_amount: "0.00", receivable_reserved_amount: "0.00", deleted_at: null, ...patch,
    });
    const input = (saleId: string, amount: string) => ({ saleId, receivedAmount: amount, remark: "" });
    const refs = (rows: (SaleRow | undefined)[]) => {
      const map = new Map(rows.flatMap((row, index) => (row ? [[`0193a6c0-0000-7000-8000-${String(index).padStart(12, "0")}`, { ...row, id: `0193a6c0-0000-7000-8000-${String(index).padStart(12, "0")}` }] as const] : [])));
      try {
        computeLines(rows.map((_, index) => input(`0193a6c0-0000-7000-8000-${String(index).padStart(12, "0")}`, "1.00")), map, CUSTOMER, "THB", new Map());
        return null;
      } catch (error) {
        return (error as AppError).details;
      }
    };
    expect(refs([undefined, sale({ provisional: true }), sale({ deleted_at: new Date() }), sale({ status: "PENDING_APPROVAL" }), sale({ customer_id: SALE2 }), sale({ sync_state: "SYNCING" }), sale({ exchange_rate: null })])).toEqual({ fieldErrors: [
      { path: "lines.0.saleId", code: "not_found" }, { path: "lines.1.saleId", code: "not_found" }, { path: "lines.2.saleId", code: "deleted" },
      { path: "lines.3.saleId", code: "not_approved" }, { path: "lines.4.saleId", code: "other_customer" }, { path: "lines.5.saleId", code: "sync_pending" },
      { path: "lines.6.saleId", code: "rate_missing" },
    ] });
    expect(referenceCode(sale(), CUSTOMER)).toBeNull();
    const locked = new Map([[SALE, sale({ received_amount: "600.00", receivable_reserved_amount: "100.00" })]]);
    // avail 300 USD → 10,537.04 THB; exact settle keeps the full doc amount.
    const [exact] = computeLines([input(SALE, "10537.04")], locked, CUSTOMER, "THB", new Map());
    expect(exact.receivedAmountDoc.toFixed(2)).toBe("300.00");
    expect(() => computeLines([input(SALE, "10537.05")], locked, CUSTOMER, "THB", new Map())).toThrow(expect.objectContaining({ code: "RECEIVABLE_EXCEEDS_OUTSTANDING", details: { fieldErrors: [{ path: "lines.0.receivedAmount", code: "exceeds_outstanding", params: { outstanding: "10537.04" } }] } }));
    expect(() => computeLines([input(SALE, "0.01")], locked, CUSTOMER, "THB", new Map())).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    // Own holding of 100 USD is added back (edit of a REVISION_REQUESTED receivable).
    const [raised] = computeLines([input(SALE, "14049.38")], locked, CUSTOMER, "THB", new Map([[SALE, D("100")]]));
    expect(raised.receivedAmountDoc.toFixed(2)).toBe("400.00");
  });
});

describe("UT-RC-B05 cursors", () => {
  it("list and picker cursors round-trip; foreign / tampered cursors refused", () => {
    const list = encodeListCursor("2026-12-02", "2026-12-02T03:00:00.000Z", SALE);
    expect(decodeListCursor(list)).toEqual({ docDate: "2026-12-02", createdAt: "2026-12-02T03:00:00.000Z", id: SALE });
    const picker = encodeOutstandingCursor("outstanding", "123.45", SALE);
    expect(decodeOutstandingCursor(picker, "outstanding")).toEqual({ value: "123.45", id: SALE });
    for (const bad of [picker, "", "%%", Buffer.from("[1]").toString("base64url"), Buffer.from(JSON.stringify({ d: "2026-12-02", c: "x", i: SALE, v: 1 })).toString("base64url")]) {
      expect(() => decodeListCursor(bad)).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    }
    expect(() => decodeOutstandingCursor(picker, "docDate")).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    expect(() => decodeOutstandingCursor(encodeOutstandingCursor("grandTotal", "1.2", SALE), "grandTotal")).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
    expect(() => decodeOutstandingCursor(list, "docDate")).toThrow(expect.objectContaining({ code: "VALIDATION_ERROR" }));
  });

  it("query schemas: limits, range ≤ 366 days, sorts, strict keys", () => {
    expect(listQuerySchema.parse({})).toMatchObject({ deleted: "false", limit: 50 });
    expect(listQuerySchema.safeParse({ limit: "51" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ from: "2026-01-01", to: "2027-01-03" }).error!.issues[0]).toMatchObject({ path: ["to"], params: { code: "range_too_long" } });
    expect(listQuerySchema.safeParse({ from: "2026-02-01", to: "2026-01-01" }).error!.issues[0]).toMatchObject({ path: ["to"], params: { code: "before_from" } });
    expect(outstandingQuerySchema.parse({ customerId: CUSTOMER })).toMatchObject({ sort: "docDate", dir: "desc", limit: 50 });
    expect(outstandingQuerySchema.safeParse({ customerId: CUSTOMER, sort: "amount" }).success).toBe(false);
    expect(outstandingQuerySchema.safeParse({}).success).toBe(false);
    expect(pendingQuerySchema.parse({ type: "receivable" })).toMatchObject({ sort: "submittedAt", dir: "asc", limit: 50 });
    expect(pendingQuerySchema.safeParse({ type: "sale" }).success).toBe(false);
  });
});

describe("UT-RC-B06 flow flags", () => {
  const all = { isSuperAdmin: false, grants: new Set(["receivable:VIEW", "receivable:ADD", "receivable:EDIT", "receivable:DELETE"]) };
  const row = (patch: Record<string, unknown> = {}) => ({
    status: "DRAFT", auto_approved: false, revision_count: 0, deleted_at: null as Date | null, review_action: null, review_note: null, reviewed_at: null, reviewed_by_name: null, ...patch,
  });
  it("receivable flow per status / grant; usedBy always null; no restore", () => {
    expect(flowOf(row(), true, all)).toEqual({ status: "DRAFT", autoApproved: false, revisionCount: 0, canEdit: true, canDelete: true, canSubmit: true, canRestore: false, usedBy: null, review: null });
    expect(flowOf(row(), false, all)).toMatchObject({ canSubmit: false });
    expect(flowOf(row({ status: "PENDING_APPROVAL" }), true, all)).toMatchObject({ canEdit: false, canDelete: false, canSubmit: false });
    const at = new Date("2026-12-02T01:00:00Z");
    expect(flowOf(row({ status: "REVISION_REQUESTED", revision_count: 1, review_action: "REVISE", review_note: "fix", reviewed_at: at, reviewed_by_name: "A" }), true, all))
      .toMatchObject({ canEdit: true, canDelete: true, canSubmit: true, revisionCount: 1, review: { action: "REVISE", note: "fix", at: at.toISOString(), byName: "A" } });
    expect(flowOf(row({ status: "REJECTED" }), true, all)).toMatchObject({ canEdit: false, canDelete: false, canSubmit: false });
    expect(flowOf(row({ status: "APPROVED" }), true, all)).toMatchObject({ canEdit: false, canDelete: false });
    expect(flowOf(row({ status: "APPROVED", auto_approved: true }), false, all)).toMatchObject({ canEdit: true, canDelete: true, canSubmit: false, autoApproved: true });
    expect(flowOf(row({ deleted_at: new Date() }), true, all)).toMatchObject({ canEdit: false, canDelete: false, canSubmit: false, canRestore: false });
    expect(flowOf(row(), true, { isSuperAdmin: false, grants: new Set(["receivable:VIEW"]) })).toMatchObject({ canEdit: false, canDelete: false, canSubmit: false });
    expect(flowOf(row(), true, { isSuperAdmin: true, grants: new Set() })).toMatchObject({ canEdit: true, canDelete: true, canSubmit: true });
  });

  it("Sale flow: usedBy set → Edit / Delete off; counters as sale-currency strings", () => {
    const sale = { status: "APPROVED", auto_approved: true, deleted_at: null, sync_state: "IDLE" };
    const grants = { isSuperAdmin: true, grants: new Set<string>() };
    expect(flowFlags(sale, false, grants)).toMatchObject({ canEdit: true, canDelete: true, usedBy: null });
    expect(flowFlags(sale, false, grants, "REGMS2609001")).toMatchObject({ canEdit: false, canDelete: false, usedBy: "REGMS2609001" });
    expect(receivableAmounts({ grand_total: "1000", received_amount: "250.5", receivable_reserved_amount: "100" })).toEqual({ receivedAmount: "250.50", receivableReservedAmount: "100.00", outstandingAmount: "649.50" });
  });
});

describe("platform wiring (BE-RC-003)", () => {
  it("approval type, notification document type, master client paths", async () => {
    expect(INVENTORY_APPROVAL_TYPES).toContain("receivable");
    expect(INVENTORY_APPROVAL_TYPES).toHaveLength(6);
    expect(approvalTypeSchema.safeParse("receivable").success).toBe(true);
    expect(NOTIFICATION_DOCUMENT_TYPES).toContain("receivable");
    const calls: string[] = [];
    const prepared: ReceivablePrepared = { customer: { id: CUSTOMER, code: "C1", name: "Cust", active: true }, companyCurrency: "THB", bankAccount: null };
    // An older master omits `bankAccount` (company-bank-accounts SA-CBA-08): the client reads it as null.
    const { bankAccount: _absent, ...legacy } = prepared;
    const transport = { json: vi.fn(async (method: string, path: string) => { calls.push(`${method} ${path}`); return path.startsWith("/receivable/prepare") ? legacy : { customers: [], companyCurrency: "THB", numbering: { configured: true } }; }), stream: vi.fn() };
    const api = new MasterApi(transport as never);
    await api.receivableReference(undefined);
    await api.receivableReference(CUSTOMER);
    expect(await api.receivablePrepare(CUSTOMER)).toEqual(prepared);
    await api.receivablePrepare(CUSTOMER, undefined, ACCOUNT);
    expect(calls).toEqual([
      "GET /receivable/reference", `GET /receivable/reference?includeCustomerId=${CUSTOMER}`, `GET /receivable/prepare?customerId=${CUSTOMER}`,
      `GET /receivable/prepare?customerId=${CUSTOMER}&bankAccountId=${ACCOUNT}`,
    ]);
    transport.json.mockRejectedValueOnce(new (await import("../../src/platform/master-client")).MasterUnavailable("timeout"));
    await expect(api.receivablePrepare(CUSTOMER)).rejects.toMatchObject({ status: 503, code: "MASTER_UNAVAILABLE" });
    expect(createLogger("silent")).toBeTruthy();
  });
});
