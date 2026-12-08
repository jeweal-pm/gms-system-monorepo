import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MasterContext } from "../../src/master/authorization";
import { assemblePrintDetail, certificateOf, PRINT_DETAIL_LINES_MAX, settlementLine, stoneLine } from "../../src/common/print-detail";
import { exportOf, exportPage, exportTooLarge } from "../../src/common/report-export";
import { authorizeLogoRead } from "../../src/company-profile/company-logo.http";
import { PrintContextService } from "../../src/print/print-context";

/**
 * export-print SA rev 1 unit tests (UT-EPS-01/03/04, BE-EP-002…004): the pure print-detail assembly and normalizers, the export
 * result helper, the logo `for` rule, and the print context mapping (no contact name / numbering / versions; bank details only
 * when the invoice flag is on). Prisma is replaced by a fake that records the reads.
 */
const fake = vi.hoisted(() => ({
  companyProfile: { findUnique: vi.fn() },
  documentSetup: { findUnique: vi.fn() },
}));
vi.mock("../../src/database/prisma-client", () => ({ prisma: fake }));


const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const header = (id: string) => ({
  id, docNo: `D-${id.slice(0, 1)}`, docDate: "2026-12-01", status: "APPROVED" as const, partyName: "P", currency: "THB", createdAt: "2026-12-01T00:00:00.000Z",
  submittedByName: null, totals: { pcs: 1, weightCt: "1.000", amount: "1.00", grandTotal: "1.00" },
});

function errorOf(run: () => unknown) {
  try { run(); } catch (error) { if (error instanceof HttpException) return { status: error.getStatus(), body: error.getResponse() }; throw error; }
  throw new Error("expected a failure");
}

describe("UT-EPS-03 print-detail assembly and normalizers", () => {
  it("keeps the ids order, groups lines, reports missing ids and the line count", () => {
    const result = assemblePrintDetail([B, C, A], [header(A), header(B)], [
      { documentId: A, line: stoneLine({ position: 1 }) }, { documentId: B, line: stoneLine({ position: 1 }) }, { documentId: B, line: stoneLine({ position: 2 }) },
    ]);
    expect(result.documents.map((doc) => doc.id)).toEqual([B, A]);
    expect(result.documents[0].lines.map((line) => line.position)).toEqual([1, 2]);
    expect(result.missingIds).toEqual([C]);
    expect(result.lineCount).toBe(3);
  });
  it("matches ids case-insensitively and gives a document without lines an empty list", () => {
    const result = assemblePrintDetail([A.toUpperCase()], [header(A)], []);
    expect(result.documents).toHaveLength(1);
    expect(result.documents[0].lines).toEqual([]);
  });
  it("2,000 lines pass; 2,001 is 422 PRINT_TOO_LARGE {limit: 2000}, no partial result", () => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ documentId: A, line: stoneLine({ position: i + 1 }) }));
    expect(assemblePrintDetail([A], [header(A)], lines(PRINT_DETAIL_LINES_MAX)).lineCount).toBe(2000);
    const failure = errorOf(() => assemblePrintDetail([A], [header(A)], lines(PRINT_DETAIL_LINES_MAX + 1)));
    expect(failure.status).toBe(422);
    expect(failure.body).toMatchObject({ error: { code: "PRINT_TOO_LARGE", details: { limit: 2000 } } });
  });
  it("stone and settlement lines have the normalized shape with nulls where there is no value", () => {
    const stone = stoneLine({ position: 3, stone: "Ruby", pcs: 2, weightCt: "1.250", certificate: certificateOf("GIA", "123") });
    expect(stone).toMatchObject({ kind: "STONE", side: null, stone: "Ruby", certificate: "GIA 123", refDocNo: null, paidAmount: null, unitPrice: null, remark: "" });
    expect(certificateOf("", "")).toBe("");
    expect(certificateOf(null, "9")).toBe("9");
    const settle = settlementLine({ position: 1, refDocNo: "PU-1", refCurrency: "USD", exchangeRate: "35.000000", paidAmountDoc: "10.00", paidAmount: "350.00", remark: "x" });
    expect(settle).toMatchObject({ kind: "SETTLEMENT", stone: "", pcs: null, weightCt: null, refDocNo: "PU-1", paidAmount: "350.00" });
    expect(Object.keys(settle).sort()).toEqual(Object.keys(stone).sort());
  });
});

describe("UT-EPS-04 export result", () => {
  it("cuts the limit+1 page to the limit and flags truncation from the total", () => {
    expect(exportPage(5000)).toEqual({ page: 1, pageSize: 5001 });
    expect(exportOf([1, 2, 3], 3, 5)).toEqual({ rows: [1, 2, 3], total: 3, truncated: false });
    expect(exportOf([1, 2, 3], 9, 2)).toEqual({ rows: [1, 2], total: 9, truncated: true });
    expect(errorOf(() => { throw exportTooLarge(); })).toMatchObject({ status: 422, body: { error: { code: "EXPORT_TOO_LARGE", details: { limit: 5000 } } } });
  });
});

describe("logo `for` rule (BE-EP-002, IT-EPS-02 unit)", () => {
  const ctx = (grants: string[]): MasterContext => ({ principal: { userId: "u", sessionId: "s", isSuperAdmin: false, grants }, authorization: "CURRENT", license: "ELIGIBLE", csrfVerified: false });
  it("no `for`: company-profile:VIEW only (unchanged)", () => {
    expect(authorizeLogoRead(ctx(["company-profile:VIEW"]), undefined)).toBe("u");
    expect(() => authorizeLogoRead(ctx(["sale:PRINT"]), undefined)).toThrow("PERMISSION_DENIED");
  });
  it("valid `for`: VIEW or <for>:PRINT; unknown / repeated -> VALIDATION_FAILED; session first", () => {
    expect(authorizeLogoRead(ctx(["sale:PRINT"]), "sale")).toBe("u");
    expect(authorizeLogoRead(ctx(["company-profile:VIEW"]), "sale")).toBe("u");
    expect(() => authorizeLogoRead(ctx(["quotation:PRINT"]), "sale")).toThrow("PERMISSION_DENIED");
    expect(() => authorizeLogoRead(ctx(["sale:VIEW"]), "sale")).toThrow("PERMISSION_DENIED");
    expect(() => authorizeLogoRead(ctx(["company-profile:VIEW"]), "bogus")).toThrow("VALIDATION_FAILED");
    expect(() => authorizeLogoRead(ctx(["company-profile:VIEW"]), ["sale", "sale"])).toThrow("VALIDATION_FAILED");
    expect(() => authorizeLogoRead({ ...ctx([]), principal: null }, "bogus")).toThrow("UNAUTHENTICATED");
  });
});

describe("UT-EPS-01 print context mapping", () => {
  const profile = {
    name: "Gem Co", taxId: "", address: "1 Road", address2: "", roadStreet: "", city: "Bangkok", state: "BKK", postcode: "10110", countryCode: "TH",
    phoneCountry: "TH", phoneE164: "+6621234567", email: "a@b.c", website: "", currencyCode: "THB", logoSha256: "0123456789abcdef0123", bankDetails: "Bank 1", showBankDetailsOnInvoice: false,
  };
  beforeEach(() => { fake.companyProfile.findUnique.mockReset(); fake.documentSetup.findUnique.mockReset(); });

  it("transaction target: company header + Document Setup name and declaration; no contact / numbering / version", async () => {
    fake.companyProfile.findUnique.mockResolvedValue(profile);
    fake.documentSetup.findUnique.mockResolvedValue({ transactionKey: "quotation", name: "Quotation", declaration: "Thanks" });
    const result = await new PrintContextService().get("quotation");
    expect(result.document).toEqual({ transactionKey: "quotation", name: "Quotation", declaration: "Thanks" });
    expect(result.company).toMatchObject({ name: "Gem Co", logoVersion: "0123456789abcdef", bankDetails: "", showBankDetailsOnInvoice: false, phone: { country: "TH", e164: "+6621234567" } });
    expect(Object.keys(result.company!)).not.toEqual(expect.arrayContaining(["contactName"]));
    expect(JSON.stringify(result)).not.toMatch(/contactName|version"|numbering|storageKey/);
    const select = fake.companyProfile.findUnique.mock.calls[0][0].select;
    expect(select.contactName).toBeUndefined();
    expect(select.logoStorageKey).toBeUndefined();
  });
  it("bank details only when the flag is on; report target -> document null and no setup read", async () => {
    fake.companyProfile.findUnique.mockResolvedValue({ ...profile, showBankDetailsOnInvoice: true, logoSha256: null });
    const result = await new PrintContextService().get("stock-card");
    expect(result.company).toMatchObject({ bankDetails: "Bank 1", logoVersion: null });
    expect(result.document).toBeNull();
    expect(fake.documentSetup.findUnique).not.toHaveBeenCalled();
  });
  it("profile never saved -> company null; transaction without a setup row -> fixed label", async () => {
    fake.companyProfile.findUnique.mockResolvedValue(null);
    fake.documentSetup.findUnique.mockResolvedValue(null);
    const result = await new PrintContextService().get("load-to-stock");
    expect(result).toEqual({ company: null, document: { transactionKey: "load-to-stock", name: "Load to Stock", declaration: "" } });
  });
});

describe("UT-EPS-04 / IT-EPS-09 memo exports call the page read once and the items read once (BE-EP-004)", () => {
  it("page 1 / size limit + 1, items bounded to 5,001 for the returned memos only, > 5,000 items -> EXPORT_TOO_LARGE", async () => {
    const { MemoOutstandingService } = await import("../../src/trade-document/memo-outstanding.service");
    const service = new MemoOutstandingService();
    const list = vi.spyOn(service, "vendorList").mockResolvedValue({ items: [{ memoReceiveId: "m1" }, { memoReceiveId: "m2" }, { memoReceiveId: "m3" }], total: 9, page: 1, pageSize: 3 } as never);
    const items = vi.spyOn(service, "vendorItems").mockResolvedValue({ items: [{ id: "i1" }] } as never);
    const result = await service.vendorExport({ q: "x", limit: 2 });
    expect(list).toHaveBeenCalledWith({ q: "x", page: 1, pageSize: 3 });
    expect(items).toHaveBeenCalledWith({ memoReceiveIds: ["m1", "m2"] }, 5001);
    expect(result).toEqual({ rows: [{ memoReceiveId: "m1" }, { memoReceiveId: "m2" }], total: 9, truncated: true, items: [{ id: "i1" }] });

    items.mockResolvedValue({ items: Array.from({ length: 5001 }, (_, i) => ({ id: `i${i}` })) } as never);
    await expect(service.vendorExport({ limit: 2 })).rejects.toMatchObject({ response: { error: { code: "EXPORT_TOO_LARGE", details: { limit: 5000 } } } });

    vi.spyOn(service, "customerList").mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 11 } as never);
    const customerItems = vi.spyOn(service, "customerItems");
    expect(await service.customerExport({ limit: 10 })).toEqual({ rows: [], total: 0, truncated: false, items: [] });
    expect(customerItems).not.toHaveBeenCalled();

    vi.spyOn(service, "purchaseList").mockResolvedValue({ items: [{ memoReceiveId: "p1" }], total: 1, page: 1, pageSize: 11 } as never);
    vi.spyOn(service, "purchaseItems").mockResolvedValue({ items: Array.from({ length: 5001 }, () => ({})) } as never);
    await expect(service.purchaseExport({ limit: 10 })).rejects.toMatchObject({ response: { error: { code: "EXPORT_TOO_LARGE" } } });
  });
});
