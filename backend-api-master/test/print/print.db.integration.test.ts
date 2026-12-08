import { randomUUID } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteHeaders, insertHeaders, type Executor, type HeaderSeed } from "../daybook/header-fixtures";

/**
 * export-print SA rev 1 testing.md against real PostgreSQL (master): IT-EPS-03 (each of the nine `printDetail` reads returns the
 * documents in `ids` order, lines by position with the stored values, deleted / unknown ids in `missingIds`), IT-EPS-05 (2,000
 * lines pass, 2,001 -> PRINT_TOO_LARGE), IT-EPS-06 (statement budget: 2 with many documents, 1 when nothing is found) and IT-EPS-07
 * for O/S Payable (`rowsExport` rows = the concatenated pages, `total`, `truncated`, one report statement), plus PF-EP-01 timing on
 * the 2,000-line read. Rows are inserted directly as the test DB owner (`session_replication_role = replica`, every CHECK applies)
 * and removed in `afterAll`. Opt-in: `PARTNER_TEST_DATABASE_URL` = a disposable migrated `f1_system` on 127.0.0.1 (port ≠ 5432).
 */
const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));

type Service = { printDetail(ids: readonly string[]): Promise<{ documents: Doc[]; missingIds: string[]; lineCount: number }> };
type Doc = { id: string; docNo: string; partyName: string | null; currency: string | null; submittedByName: string | null; totals: Record<string, unknown>; lines: Record<string, unknown>[] };
type Spec = { name: string; table: string; lineTable: string; parent: string; party: string; partyColumn: string; kind: "STONE" | "SETTLEMENT"; service: () => Service };

const services: Record<string, Service> = {};
const DOCS: Spec[] = [
  { name: "quotation", table: "quotation", lineTable: "quotation_line", parent: "quotation_id", party: "customer_name_snapshot", partyColumn: "customer_id", kind: "STONE", service: () => services.quotation },
  { name: "reserve", table: "reserve", lineTable: "reserve_line", parent: "reserve_id", party: "customer_name_snapshot", partyColumn: "customer_id", kind: "STONE", service: () => services.reserve },
  { name: "memoOut", table: "memo_out", lineTable: "memo_out_line", parent: "memo_out_id", party: "customer_name_snapshot", partyColumn: "customer_id", kind: "STONE", service: () => services.memoOut },
  { name: "memoOutReturn", table: "memo_out_return", lineTable: "memo_out_return_line", parent: "memo_out_return_id", party: "customer_name_snapshot", partyColumn: "customer_id", kind: "STONE", service: () => services.memoOutReturn },
  { name: "memoReceive", table: "memo_receive", lineTable: "memo_receive_line", parent: "memo_receive_id", party: "vendor_name_snapshot", partyColumn: "vendor_id", kind: "STONE", service: () => services.memoReceive },
  { name: "memoReturn", table: "memo_return", lineTable: "memo_return_line", parent: "memo_return_id", party: "vendor_name_snapshot", partyColumn: "vendor_id", kind: "STONE", service: () => services.memoReturn },
  { name: "purchaseOrder", table: "purchase_order", lineTable: "purchase_order_line", parent: "purchase_order_id", party: "vendor_name_snapshot", partyColumn: "vendor_id", kind: "STONE", service: () => services.purchaseOrder },
  { name: "purchase", table: "purchase", lineTable: "purchase_line", parent: "purchase_id", party: "vendor_name_snapshot", partyColumn: "vendor_id", kind: "STONE", service: () => services.purchase },
  { name: "payable", table: "payable", lineTable: "payable_line", parent: "payable_id", party: "vendor_name_snapshot", partyColumn: "vendor_id", kind: "SETTLEMENT", service: () => services.payable },
];

let prisma: Executor & { $on(event: "query", listener: (event: { query: string }) => void): void };
const queries: string[] = [];
let counting = false;
const cleanup: { table: string; ids: string[] }[] = [];

async function measured<T>(run: () => Promise<T>) {
  queries.length = 0;
  counting = true;
  try {
    const result = await run();
    return { result, statements: queries.filter((sql) => !/^\s*(BEGIN|COMMIT|ROLLBACK|SET |SELECT set_config)/i.test(sql)).length };
  } finally {
    counting = false;
  }
}

async function failure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    if (error instanceof HttpException) return { status: error.getStatus(), ...(error.getResponse() as { error: { code: string; details?: unknown } }).error };
    throw error;
  }
  throw new Error("expected a failure");
}

const row = (extra: Record<string, unknown>): HeaderSeed => ({ docNo: "", docDate: "2079-06-01", createdAt: "2079-06-01T00:00:00.000Z", status: "DRAFT", extra });
async function insert(table: string, seeds: HeaderSeed[]) {
  const ids = await insertHeaders(prisma, "partner", table, null, seeds);
  cleanup.unshift({ table, ids });
  return ids;
}

/** A stone line with distinct values per (doc, position) so the read is checked against what was stored. */
function stoneLineExtra(spec: Spec, documentId: string, position: number) {
  return {
    [spec.parent]: documentId, position, source: "MANUAL", stone: `Stone${position}`, shape: "Oval", size: "5mm", color: "Red", clarity: "VS", cutting: "Ex", quality: "A",
    stone_code_snapshot: `SC-${position}`, lot: `L${position}`, location: "Safe A", cer_type: "GIA", cer_no: `N${position}`, pcs: position, weight_ct: `${position}.125`,
    price_unit: "PER_CT", unit_price: "10.00", amount: `${position * 10}.00`, item_note: `note ${position}`, discount_type: "NONE", stock_id: spec.name === "memoReceive" ? `9${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}${position % 10}` : null,
    ...(spec.name === "memoReturn" ? { lot_key: `M${position}`, stock_count: 1 } : {}),
    outstanding_pcs: position, outstanding_weight_ct: `${position}.125`, memo_out_line_id: randomUUID(),
  };
}

async function seedDocument(spec: Spec, tag: string, options: { deleted?: boolean; lines: number[]; draft?: boolean }) {
  const [id] = await insert(spec.table, [{
    docNo: `${tag}-${randomUUID().slice(0, 6)}`, docDate: "2079-06-02", createdAt: "2079-06-02T03:04:05.000Z", status: options.draft || options.deleted ? "DRAFT" : "PENDING_APPROVAL", partyId: randomUUID(), deleted: options.deleted,
    extra: { [spec.party]: `Party ${tag}`, [spec.partyColumn]: randomUUID(), total_pcs: 7, total_weight_ct: "3.250", subtotal: "70.00", grand_total: "75.00", ...(options.draft || options.deleted ? {} : { submitted_by_name: "Mint" }) },
  }]);
  if (spec.kind === "STONE") await insert(spec.lineTable, options.lines.map((position) => row(stoneLineExtra(spec, id, position))));
  else await insert(spec.lineTable, options.lines.map((position) => row({
    payable_id: id, position, purchase_id: randomUUID(), purchase_doc_no_snapshot: `PU-${position}`, purchase_currency_code: "USD", exchange_rate: "35.500000",
    paid_amount: `${position * 355}.00`, paid_amount_doc: `${position * 10}.00`, remark: `r${position}`,
  })));
  return id;
}

describe.skipIf(!canRun)("export-print master integration (IT-EPS-03/05/06/07)", () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = (await import("../../src/database/prisma-client")) as unknown as { prisma: typeof prisma });
    prisma.$on("query", (event) => { if (counting) queries.push(event.query); });
    services.quotation = new (await import("../../src/quotation/quotation.service")).QuotationService() as unknown as Service;
    services.reserve = new (await import("../../src/trade-document/reserve.service")).ReserveService() as unknown as Service;
    services.memoOut = new (await import("../../src/trade-document/memo-out.service")).MemoOutService() as unknown as Service;
    services.memoOutReturn = new (await import("../../src/trade-document/memo-out-return.service")).MemoOutReturnService() as unknown as Service;
    services.memoReceive = new (await import("../../src/trade-document/memo-receive.service")).MemoReceiveService() as unknown as Service;
    services.memoReturn = new (await import("../../src/trade-document/memo-return.service")).MemoReturnService() as unknown as Service;
    services.purchaseOrder = new (await import("../../src/purchase-order/purchase-order.service")).PurchaseOrderService() as unknown as Service;
    services.purchase = new (await import("../../src/purchase/purchase.service")).PurchaseService() as unknown as Service;
    services.payable = new (await import("../../src/payable/payable.service")).PayableService() as unknown as Service;
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const { table, ids } of cleanup) await deleteHeaders(prisma, "partner", table, ids);
    vi.unstubAllEnvs();
  });

  describe.each(DOCS)("$name.printDetail", (spec) => {
    it("IT-EPS-03 / IT-EPS-06: ids order, lines by position, stored values, missing ids, 2 statements (1 when none found)", async () => {
      const a = await seedDocument(spec, "A", { lines: [2, 1] });
      const b = await seedDocument(spec, "B", { lines: [1], draft: true });
      const deleted = await seedDocument(spec, "D", { deleted: true, lines: [1] });
      const unknown = randomUUID();
      const { result, statements } = await measured(() => spec.service().printDetail([b, unknown, a, deleted]));
      expect(statements).toBe(2);
      expect(result.documents.map((doc) => doc.id)).toEqual([b, a]);
      expect(result.missingIds).toEqual([unknown, deleted]);
      expect(result.lineCount).toBe(3);
      const docA = result.documents[1];
      expect(docA).toMatchObject({ partyName: "Party A", currency: "THB", submittedByName: "Mint", createdAt: "2079-06-02T03:04:05.000Z", docDate: "2079-06-02", status: "PENDING_APPROVAL" });
      expect(result.documents[0].submittedByName).toBeNull();
      expect(docA.lines.map((line) => line.position)).toEqual([1, 2]);
      if (spec.kind === "STONE") {
        expect(docA.totals).toEqual({ pcs: 7, weightCt: "3.250", amount: "70.00", grandTotal: "75.00" });
        expect(docA.lines[1]).toMatchObject({
          kind: "STONE", side: null, stone: "Stone2", stoneCode: "SC-2", lot: "L2", certificate: "GIA N2", pcs: 2, weightCt: "2.125", priceUnit: "PER_CT",
          unitPrice: "10.00", amount: "20.00", remark: "note 2", refDocNo: null, stockId: spec.name === "memoReceive" ? expect.stringMatching(/^9[0-9]{8}2$/) : null, location: spec.name === "memoReceive" ? null : "Safe A",
        });
      } else {
        expect(docA.totals).toEqual({ pcs: null, weightCt: null, amount: "75.00", grandTotal: "75.00" });
        expect(docA.lines[1]).toMatchObject({ kind: "SETTLEMENT", refDocNo: "PU-2", refCurrency: "USD", exchangeRate: "35.500000", paidAmountDoc: "20.00", paidAmount: "710.00", remark: "r2", pcs: null });
      }
      const none = await measured(() => spec.service().printDetail([unknown, deleted]));
      expect(none.statements).toBe(1);
      expect(none.result).toEqual({ documents: [], missingIds: [unknown, deleted], lineCount: 0 });
    });
  });

  it("IT-EPS-05 / PF-EP-01: exactly 2,000 lines over 10 documents pass; 2,001+ is PRINT_TOO_LARGE (no partial result)", async () => {
    const spec = DOCS[0];
    const positions = Array.from({ length: 200 }, (_, i) => i + 1);
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push(await seedDocument(spec, `L${i}`, { lines: positions }));
    const started = performance.now();
    const { result, statements } = await measured(() => spec.service().printDetail(ids));
    const elapsedMs = performance.now() - started;
    expect(result.lineCount).toBe(2000);
    expect(result.documents.map((doc) => doc.id)).toEqual(ids);
    expect(statements).toBe(2);
    console.info(`PF-EP-01 master quotation.printDetail 10 docs / 2,000 lines: ${elapsedMs.toFixed(0)} ms`);
    const extra = await seedDocument(spec, "L10", { lines: [1] });
    expect(await failure(spec.service().printDetail([...ids, extra]))).toMatchObject({ status: 422, code: "PRINT_TOO_LARGE", details: { limit: 2000 } });
  }, 120_000);

  it("IT-EPS-07 O/S Payable rowsExport: rows = concatenated pages, total, truncated; one report statement", async () => {
    const { OsPayableService } = await import("../../src/os-payable/os-payable.service");
    const service = new OsPayableService();
    const tag = `EPX${randomUUID().slice(0, 6).toUpperCase()}`;
    const vendorId = randomUUID();
    await insert("purchase", Array.from({ length: 23 }, (_, i) => ({
      docNo: `${tag}-${String(i).padStart(2, "0")}`, docDate: `2079-07-${String((i % 20) + 1).padStart(2, "0")}`, createdAt: "2079-07-01T00:00:00.000Z", status: "APPROVED" as const,
      extra: { vendor_id: vendorId, vendor_name_snapshot: "Vendor X", grand_total: `${100 + i}.00`, paid_amount: "0", payable_reserved_amount: "0", currency_code: "THB", exchange_rate: null },
    })));
    const filters = { q: tag, sort: "docNo" as const, dir: "asc" as const, status: "notSettled" as const };
    const pages: unknown[] = [];
    for (let page = 1; page <= 3; page += 1) pages.push(...(await service.rows({ ...filters, page, pageSize: 10 })).items);
    const { result, statements } = await measured(() => service.rowsExport({ ...filters, limit: 5000 }));
    expect(result.rows).toEqual(pages);
    expect(result).toMatchObject({ total: 23, truncated: false });
    expect(statements).toBe(1);
    const cut = await service.rowsExport({ ...filters, limit: 5 });
    expect(cut.rows).toEqual(pages.slice(0, 5));
    expect(cut).toMatchObject({ total: 23, truncated: true });
  });
  it("IT-EPS-07 / IT-EPS-09 memo / purchase outstanding exports: rows = concatenated pages, items = the page items of the returned memos only", async () => {
    const { MemoOutstandingService } = await import("../../src/trade-document/memo-outstanding.service");
    const service = new MemoOutstandingService();
    const tag = `EPM${randomUUID().slice(0, 6).toUpperCase()}`;
    const vendorId = randomUUID();
    const receives = await insert("memo_receive", Array.from({ length: 12 }, (_, i) => ({
      docNo: `${tag}-R${String(i).padStart(2, "0")}`, docDate: "2079-08-01", createdAt: "2079-08-01T00:00:00.000Z", status: "APPROVED" as const,
      extra: { vendor_id: vendorId, vendor_name_snapshot: "Vendor M", due_date: `2079-08-${String((i % 9) + 10)}` },
    })));
    const lines = await insert("memo_receive_line", receives.map((id, i) => row({
      memo_receive_id: id, position: 1, stock_id: `8${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}${i % 10}`, source: "MANUAL", price_unit: "PER_CT",
      pcs: 2, weight_ct: "1.500", unit_price: "100.00", amount: "150.00", discount_type: "NONE",
    })));
    await insert("memo_stock", receives.map((id, i) => row({
      memo_receive_id: id, memo_receive_line_id: lines[i], stock_id: `7${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}${i % 10}`, received_doc_no: "R", received_doc_date: "2079-08-01",
      due_date: "2079-08-20", vendor_id: vendorId, vendor_name_snapshot: "Vendor M", location: "Memo", received_pcs: 2, received_weight_ct: "1.500", pending_pcs: 1,
      pending_weight_ct: "0.750", returned_pcs: 0, returned_weight_ct: "0", sold_pcs: 1, sold_weight_ct: "0.750", reserved_pcs: 0, reserved_weight_ct: "0", purchased_pcs: 0,
      purchased_weight_ct: "0", price_unit: "PER_CT", unit_price: "100.00", line_amount: "150.00", net_unit_price: "100.0000", currency_code: "THB", version: 1,
    })));
    const pageAll = async <R>(read: (page: number) => Promise<{ items: R[] }>) => [...(await read(1)).items, ...(await read(2)).items];
    const filters = { q: tag, sort: "docNo" as const, dir: "asc" as const };

    const vendorPages = await pageAll((page) => service.vendorList({ ...filters, page, pageSize: 10 }));
    const vendor = await measured(() => service.vendorExport({ ...filters, limit: 5000 }));
    expect(vendor.result.rows).toEqual(vendorPages);
    expect(vendor.result).toMatchObject({ total: 12, truncated: false });
    expect(vendor.result.items).toEqual((await service.vendorItems({ memoReceiveIds: vendorPages.map((r) => r.memoReceiveId) })).items);
    // Report transaction (list statement) + one items statement, whatever the number of memos.
    expect(vendor.statements).toBeLessThanOrEqual(3);
    const vendorCut = await service.vendorExport({ ...filters, limit: 4 });
    expect(vendorCut.rows).toEqual(vendorPages.slice(0, 4));
    expect(vendorCut).toMatchObject({ total: 12, truncated: true });
    expect(new Set(vendorCut.items.map((item) => item.memoReceiveId))).toEqual(new Set(vendorPages.slice(0, 4).map((r) => r.memoReceiveId)));

    const purchasePages = await pageAll((page) => service.purchaseList({ ...filters, page, pageSize: 10 }));
    const purchase = await service.purchaseExport({ ...filters, limit: 5000 });
    expect(purchase.rows).toEqual(purchasePages);
    expect(purchase.total).toBe(12);
    expect(purchase.items).toEqual((await service.purchaseItems({ memoReceiveIds: purchasePages.map((r) => r.memoReceiveId) })).items);

    const customerId = randomUUID();
    const outs = await insert("memo_out", Array.from({ length: 12 }, (_, i) => ({
      docNo: `${tag}-O${String(i).padStart(2, "0")}`, docDate: "2079-08-02", createdAt: "2079-08-02T00:00:00.000Z", status: "APPROVED" as const,
      extra: { customer_id: customerId, customer_name_snapshot: "Customer M", due_date: "2079-08-25" },
    })));
    await insert("memo_out_line", outs.map((id) => row({
      memo_out_id: id, position: 1, source: "STOCK", lot_key: "M1", stock_count: 1, stock_pending_pcs: 5, stock_pending_weight_ct: "5.000", stock_id: null, price_unit: "PER_CT", pcs: 2, weight_ct: "1.000", unit_price: "10.00", amount: "10.00",
      discount_type: "NONE", returned_pcs: 0, returned_weight_ct: "0",
    })));
    const customerPages = await pageAll((page) => service.customerList({ ...filters, page, pageSize: 10 }));
    const customer = await service.customerExport({ ...filters, limit: 5000 });
    expect(customer.rows).toEqual(customerPages);
    expect(customer.total).toBe(12);
    expect(customer.items).toEqual((await service.customerItems({ memoOutIds: customerPages.map((r) => r.memoOutId) })).items);
    expect(customer.items).toHaveLength(12);
  });
  it("IT-EPS-01 printContext.get: company header + Document Setup row, ≤ 2 statements; report target reads only the profile", async () => {
    const { PrintContextService } = await import("../../src/print/print-context");
    const db = prisma as unknown as { $queryRawUnsafe<T>(sql: string, ...values: unknown[]): Promise<T>; $executeRawUnsafe(sql: string, ...values: unknown[]): Promise<number> };
    const [existing] = await db.$queryRawUnsafe<{ id: number }[]>(`SELECT "id" FROM "partner"."company_profile" WHERE "id" = 1`);
    if (!existing) {
      await db.$executeRawUnsafe(`INSERT INTO "partner"."company_profile" ("id", "name", "contact_name", "phone_country", "phone_e164", "email", "address", "country_code", "state", "city", "postcode", "currency_code", "bank_details", "updated_by")
        VALUES (1, 'EP Co', 'Secret Contact', 'TH', '+66800000000', 'ep@example.test', '1 Rd', 'TH', 'Bangkok', 'Bangkok', '10500', 'THB', 'Bank 9', 'ep-it')`);
    }
    try {
      const service = new PrintContextService();
      const tx = await measured(() => service.get("quotation"));
      expect(tx.statements).toBeLessThanOrEqual(2);
      expect(tx.result.company).not.toBeNull();
      expect(JSON.stringify(tx.result)).not.toContain("Secret Contact");
      expect(tx.result.document?.transactionKey).toBe("quotation");
      const report = await measured(() => service.get("aging-stock"));
      expect(report.statements).toBe(1);
      expect(report.result.document).toBeNull();
    } finally {
      if (!existing) await db.$executeRawUnsafe(`DELETE FROM "partner"."company_profile" WHERE "id" = 1 AND "updated_by" = 'ep-it'`);
    }
  });
});
