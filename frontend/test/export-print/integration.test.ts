import { describe, expect, it, vi } from "vitest";
import { companyLines, loadPrintContext, logoUrl, masterRead, PrintReadError, printContextSchema, readErrorMessage } from "@/features/export-print/data/reads";
import { ExcelCapError } from "@/features/export-print/model/errors";
import { DAYBOOK } from "@/features/trade-document/daybook/model";
import { buildDaybook, daybookJob, missingNote, printDetailRoute, readPrintDetail, type PrintDetail } from "@/features/export-print/targets/daybook";
import { fetchPageEntries, groupEntries, memoOutstandingJob } from "@/features/export-print/targets/memo-outstanding";
import { exportOutputSchema, exportQuery } from "@/features/export-print/targets/reports";
import { buildRecord, listColumns, listJob, plainValue, readAllPages, recordPairs } from "@/features/export-print/targets/setup";
import { exportInput, readExport } from "@/features/memo-outstanding-vendor/api";
import { emptyListState } from "@/features/memo-outstanding-vendor/model";
import { PURCHASE_OUTSTANDING_SPEC, purchaseOutstandingListInput } from "@/features/purchase-outstanding/api";
import { partnerSections } from "@/features/partner/components/partner-record";
import { userSections } from "@/features/user-permission/record";
import { item, row } from "../memo-outstanding-vendor/fixtures";
import { composeInput, CONTEXT, texts } from "./compose";

/**
 * export-print IT-EP-02 / IT-EP-03 and the SA reads (api-contract §1, §3, §4) over a fake transport that follows the
 * contract: tRPC GET `?input=` with `{ result: { data } }`, inventory REST with comma `ids` and the error envelopes.
 */

type Sent = { url: URL };
function server(reply: (url: URL) => { status?: number; body: unknown }) {
  const sent: Sent[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    sent.push({ url });
    const { status = 200, body } = reply(url);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof globalThis.fetch;
  return { sent, fetch };
}
const trpcInput = (url: URL) => JSON.parse(url.searchParams.get("input")!);

describe("printContext.get (SA §1) and the logo URL (§2)", () => {
  it("sends the target, parses the contract and builds the header lines", async () => {
    const api = server(() => ({ body: { result: { data: CONTEXT } } }));
    const context = await loadPrintContext("quotation", { fetch: api.fetch });
    expect(api.sent[0]!.url.pathname).toBe("/api/master/trpc/printContext.get");
    expect(trpcInput(api.sent[0]!.url)).toEqual({ target: "quotation" });
    expect(context.document?.declaration).toBe("Prices are valid until the date shown.");
    expect(companyLines(context.company!)).toEqual(["99 Silom Road Floor 9", "Silom · Bang Rak · Bangkok · 10500 · Thailand", "Tel +6621234567 · sales@siamgems.test", "Tax ID 0105555000000"]);
    expect(logoUrl(context.company, "quotation")).toBe("/api/v1/company-profile/logo?v=7&for=quotation");
    expect(logoUrl({ ...context.company!, logoVersion: null }, "quotation")).toBeNull();
    expect(printContextSchema.parse({ company: null, document: null })).toEqual({ company: null, document: null });
  });

  it("maps refusals to the error-handling texts (never raw server text)", async () => {
    const denied = server(() => ({ status: 403, body: { error: { message: "secret", data: { code: "FORBIDDEN", httpStatus: 403 } } } }));
    const error = await masterRead("printContext.get", { target: "quotation" }, printContextSchema, { fetch: denied.fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(PrintReadError);
    expect(readErrorMessage(error)).toBe("You don't have permission to print this.");
    const large = server(() => ({ status: 422, body: { error: { data: { domainCode: "PRINT_TOO_LARGE", details: { limit: 2000 } } } } }));
    expect(readErrorMessage(await masterRead("quotation.printDetail", { ids: [] }, printContextSchema, { fetch: large.fetch }).catch((e: unknown) => e))).toContain("Too many rows");
    const odd = server(() => ({ body: { result: { data: { nope: 1 } } } }));
    expect(readErrorMessage(await masterRead("printContext.get", {}, printContextSchema, { fetch: odd.fetch }).catch((e: unknown) => e))).toBe("Couldn't load the data to print.");
    expect(readErrorMessage(new ExcelCapError(1200, 1000))).toContain("Narrow the filters to 1,000");
  });
});

const doc = (id: string, patch: Partial<PrintDetail["documents"][number]> = {}): PrintDetail["documents"][number] => ({
  id,
  docNo: `QT-${id}`,
  docDate: "2026-10-01",
  status: "PENDING_APPROVAL",
  partyName: "Royal Crown",
  currency: "USD",
  createdAt: "2026-10-01T03:15:00Z",
  submittedByName: "Aom",
  totals: { pcs: 2, weightCt: "2.000", amount: "200.00", grandTotal: "200.00" },
  lines: [1, 2].map((position) => ({ position, kind: "STONE" as const, side: null, stone: "Blue Sapphire", shape: "Cushion", size: "7.0 × 7.0 mm", color: "", clarity: "", cutting: "", quality: "AA", stoneCode: "BS-1", lot: "L-1", stockId: null, location: null, fromLocation: null, toLocation: null, certificate: "", pcs: 1, weightCt: "1.000", priceUnit: "PER_CT", unitPrice: "100.00", amount: "100.00", refDocNo: null, refCurrency: null, exchangeRate: null, paidAmountDoc: null, paidAmount: null, remark: "" })),
  ...patch,
});

describe("IT-EP-03 Daybook Report · Detail", () => {
  it("master: ids in Daybook order to `<router>.printDetail`; inventory: comma ids on GET /<path>/print-detail", async () => {
    const detail: PrintDetail = { documents: [doc("b"), doc("a")], missingIds: ["c"], lineCount: 4 };
    const api = server(() => ({ body: { result: { data: detail } } }));
    await readPrintDetail("memo-out", ["b", "a", "c"], { fetch: api.fetch });
    expect(api.sent[0]!.url.pathname).toBe("/api/master/trpc/memoOut.printDetail");
    expect(trpcInput(api.sent[0]!.url)).toEqual({ ids: ["b", "a", "c"] });
    const inv = server(() => ({ body: detail }));
    await readPrintDetail("stock-transfer-location", ["b", "a"], { fetch: inv.fetch, renew: async () => false });
    expect(inv.sent[0]!.url.pathname).toBe("/api/inventory/v1/stock-transfer-location/print-detail");
    expect(inv.sent[0]!.url.searchParams.get("ids")).toBe("b,a");
    expect(printDetailRoute("payable")).toEqual({ service: "master", path: "payable.printDetail" });
    expect(() => printDetailRoute("nope")).toThrow();
    const many = Array.from({ length: 150 }, (_, i) => `id${i}`);
    await readPrintDetail("quotation", many, { fetch: api.fetch });
    expect(trpcInput(api.sent[1]!.url).ids).toHaveLength(100);
  });

  it("missing ids note, document bands, subtotals and one total per currency (company currency for null)", async () => {
    const detail: PrintDetail = { documents: [doc("a"), doc("b", { currency: null, status: "APPROVED" }), doc("c", { currency: "EUR" })], missingIds: ["x"], lineCount: 6 };
    const job = daybookJob({ config: DAYBOOK.quotation, requireApproval: true, ids: ["c", "a", "b"], total: 11, from: "2026-10-01", to: "2026-10-31", partyLabel: null, sort: "newest" }, async () => detail);
    const loaded = await job.load(null, new AbortController().signal, "pdf");
    expect(loaded.notes).toEqual(["1 document could not be printed."]);
    const report = job.compose(loaded.data, composeInput(job.target, { context: CONTEXT }));
    if (report.kind !== "report") throw new Error("report");
    expect(report.title).toBe("Daybook Report · Detail");
    expect(report.kicker).toBe("SIAM GEMS CO., LTD.");
    expect(report.rows.filter((r) => r.type === "group").map((r) => (r.type === "group" ? r.title : ""))).toEqual(["QT-c", "QT-a", "QT-b"]);
    expect(texts(report.rows)).toContain("by Aom · 10:15");
    const totals = report.rows.filter((r) => r.type === "total");
    expect(totals).toHaveLength(3);
    expect(texts(totals)).toContain("200.00 EUR");
    expect(texts(totals)).toContain("200.00 THB");
    expect(texts(totals)).toContain("Total · 3 documents");
    expect(report.footer).toBe("Daybook Report · Detail · 3 of 11 documents in 01/10/2026 – 31/10/2026 · amounts in EUR, USD, THB");
    expect(report.signatures).toEqual(["Printed by", "Checked by"]);
    expect(missingNote(0)).toBeNull();
    expect(missingNote(2)).toBe("2 documents could not be printed.");
  });

  it("stock documents have no price columns; payable prints settlement lines", () => {
    const stock = buildDaybook({ documents: [doc("a", { currency: null, lines: [{ ...doc("a").lines[0]!, side: "SOURCE", unitPrice: null, amount: null }] })], missingIds: [], lineCount: 1 }, { config: DAYBOOK.mergeSplit, requireApproval: false, ids: ["a"], total: 1, from: "", to: "", partyLabel: null, sort: "oldest" }, composeInput({ id: "daybook", variant: "fixed", columns: [], include: [] }));
    expect(stock.columns.map((c) => c.key)).toEqual(["stone", "lot", "pcs", "cts"]);
    expect(texts(stock.rows)).toContain("Source · Blue Sapphire");
    const settlement = buildDaybook({ documents: [doc("p", { lines: [{ ...doc("p").lines[0]!, kind: "SETTLEMENT", refDocNo: "PU-1", refCurrency: "USD", exchangeRate: "34.5", paidAmountDoc: "10.00", paidAmount: "345.00" }] })], missingIds: [], lineCount: 1 }, { config: DAYBOOK.payable, requireApproval: true, ids: ["p"], total: 1, from: "", to: "", partyLabel: "V1 · Vendor", sort: "newest" }, composeInput({ id: "daybook", variant: "fixed", columns: [], include: [] }));
    expect(settlement.columns.map((c) => c.label)).toEqual(["Doc No.", "Currency", "Rate", "Paid (doc)", "Amount"]);
    expect(texts(settlement.rows)).toContain("PU-1");
    expect(settlement.subtitle).toContain("V1 · Vendor");
  });
});

describe("IT-EP-02 Purchase Outstanding rows: selected / page / all", () => {
  it("export read: page input − page/pageSize + limit; rows + items grouped; caps per purpose", async () => {
    const api = server(() => ({ body: { result: { data: { rows: [{ ...row(), purchase: row().sold, sale: row().reserve, balance: row().outstanding }], total: 1, truncated: false, items: [{ ...item(), purchase: item().sold, sale: item().reserve, balance: item().outstanding }] } } } }));
    const state = { ...emptyListState(), q: "MR", sort: "soldPcs" as const, dir: "desc" as const };
    const input = exportInput(purchaseOutstandingListInput(state), 1000);
    expect(input).toEqual({ q: "MR", sort: "purchasePcs", dir: "desc", limit: 1000 });
    const out = await (async () => {
      const original = globalThis.fetch;
      globalThis.fetch = api.fetch;
      try {
        return await readExport("purchaseOutstanding.export", input, new AbortController().signal);
      } finally {
        globalThis.fetch = original;
      }
    })();
    expect(api.sent[0]!.url.pathname).toBe("/api/master/trpc/purchaseOutstanding.export");
    expect(out.total).toBe(1);
    expect(exportOutputSchema.safeParse({ rows: [], total: 0, truncated: false }).success).toBe(true);
    expect(exportQuery({ q: "x", page: 2, pageSize: 25, location: "" }, 5000)).toEqual({ q: "x", limit: 5000 });

    const fetchAll = vi.fn(async () => groupEntries([row()], [item()]));
    const job = memoOutstandingJob(PURCHASE_OUTSTANDING_SPEC, "Purchase Outstanding", { selected: [{ row: row(), items: [item()] }], page: [{ row: row(), items: [] }], total: 1200, fetchPage: async () => fetchPageEntries([row()], new Map(), async () => ({ items: [item()] })), fetchAll }, { filters: [], fileName: "po" });
    expect(job.rows!.initial).toBe("selected");
    expect(job.rows!.options.find((o) => o.value === "all")!.disabledReason).toContain("1,200");
    const signal = new AbortController().signal;
    expect((await job.load("page", signal, "pdf")).data[0]!.items).toHaveLength(1);
    await expect(job.load("all", signal, "pdf")).rejects.toBeInstanceOf(ExcelCapError);
    expect((await job.load("all", signal, "excel")).data).toHaveLength(1);
    expect(fetchAll).toHaveBeenCalledWith(5000, signal);
    const report = job.compose((await job.load("selected", signal, "pdf")).data, composeInput(job.target));
    expect(job.summary!(report)).toBe("1 memo · 1 stone line");
  });
});

describe("FE-EP-011 setup record prints and list Excel", () => {
  it("reads the keyset list 50 at a time up to 1,000 records", async () => {
    const fetchPage = vi.fn(async (cursor: string | null, limit: number) => ({ items: Array.from({ length: limit }, (_, i) => ({ id: `${cursor}-${i}`, name: "x" })), nextCursor: `${Number(cursor ?? 0) + 1}` }));
    const { items, truncated } = await readAllPages(fetchPage, new AbortController().signal);
    expect(items).toHaveLength(1000);
    expect(fetchPage).toHaveBeenCalledTimes(20);
    expect(truncated).toBe(true);
    const job = listJob("customer", "Customers", async () => ({ items: [{ id: "1", code: "C1", name: "Aom", active: true, phone: { e164: "+66" }, updatedAt: "x", currencyId: "u" }], nextCursor: null }));
    const loaded = await job.load(null, new AbortController().signal, "excel");
    const report = job.compose(loaded.data, composeInput(job.target));
    if (report.kind !== "report") throw new Error("report");
    expect(report.columns.map((c) => c.label)).toEqual(["Code", "Name", "Active", "Phone"]);
    expect(texts(report.rows)).toContain("Yes");
    expect(listColumns([{ id: "1", price: 1.5 }])[0]!.cell({ price: 1.5 }, { weightPlaces: 2, pricePlaces: 2 })).toMatchObject({ value: 1.5, places: 2 });
    expect(plainValue(["a", { name: "b" }])).toBe("a, b");
  });

  it("record layouts: partner (addresses expanded), user (permissions), generic profile pairs", () => {
    const sections = partnerSections({ singular: "Customer" } as never, { name: "Aom", code: "C1", currencyCode: "THB", active: true, firstName: "A", middleName: null, lastName: "B", phone: { e164: "+66" }, email: "a@b.c" }, [{ title: "Invoice Address", nameLabel: "Company", withTaxId: true, addresses: [{ id: "a", position: 2, name: "HQ", taxId: "123", address: "1 Road", countryCode: "TH", state: "BKK", city: "BR", postcode: "10500", isDefault: true }] }], { currency: (c) => `${c} Baht`, country: (c) => c });
    expect(sections.map((s) => s.title)).toEqual(["Customer Information", "Invoice Address #2 (Default)"]);
    expect(texts(sections)).toContain("THB Baht");
    const record = buildRecord("Aom", "Setup › Customer", sections, composeInput({ id: "customer", variant: "fixed", columns: [], include: [] }, { context: CONTEXT }));
    expect(record.style).toBe("record");
    expect(record.kicker).toBe("SIAM GEMS CO., LTD. · Setup › Customer");
    expect(record.rows.filter((r) => r.type === "group")).toHaveLength(2);
    const user = userSections({ name: "Aom", username: "aom", isSuperAdmin: false, active: true, phone: { country: "TH", number: "" } as never, hasPhone: false, locationIds: ["l1"], permissions: ["quotation:VIEW", "quotation:PRINT", "sale:EXCEL"] });
    expect(user[1]!.pairs).toEqual([["quotation", "VIEW, PRINT"], ["sale", "EXCEL"]]);
    expect(recordPairs({ id: "x", name: "Siam", taxId: "1", logo: { v: 1 }, version: 3 })).toEqual([["Name", "Siam"], ["Tax Id", "1"]]);
  });
});
