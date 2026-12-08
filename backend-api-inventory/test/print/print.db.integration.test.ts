/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, startHarness, type Harness } from "../support/harness";
import { deleteHeaders, insertHeaders, type Executor, type HeaderSeed } from "../support/daybook-fixtures";
import { cleanupLoads, seedLoad } from "../stock-card/support";

/**
 * export-print SA rev 1 testing.md (inventory) through the real Hono app (auth, grants, routes, validation) against real PostgreSQL:
 * IT-EPS-03 (six `GET /<path>/print-detail`: ids order, lines by position with stored values, deleted / provisional / unknown ids
 * missing), IT-EPS-04 (VIEW only 403, PRINT only 403, both 200; refused before parsing), IT-EPS-05 (2,000 lines pass, 2,001 -> 422),
 * IT-EPS-06 (statements: 2, merge-split 3), IT-EPS-07 (six export reads: rows = concatenated pages, `total`, `truncated`),
 * IT-EPS-08 (export grants), IT-EPS-10 (route order: `/print-detail` and `/cards/export` are not captured by `/:id` / `/:cardKey`).
 * Rows are inserted as the test DB owner and removed in `afterAll`.
 */
type Doc = { path: string; table: string; lineTable: string; parent: string; provisional?: boolean; settlement?: boolean };
const DOCS: Doc[] = [
  { path: "sale", table: "sale", lineTable: "sale_line", parent: "sale_id", provisional: true },
  { path: "receivable", table: "receivable", lineTable: "receivable_line", parent: "receivable_id", settlement: true },
  { path: "load-to-stock", table: "load_to_stock", lineTable: "load_to_stock_row", parent: "load_id", provisional: true },
  { path: "merge-split", table: "merge_split", lineTable: "merge_split_result", parent: "merge_split_id" },
  { path: "stock-adjustment", table: "stock_adjustment", lineTable: "stock_adjustment_line", parent: "adjustment_id" },
  { path: "stock-transfer-location", table: "stock_transfer", lineTable: "stock_transfer_line", parent: "transfer_id" },
];

let h: Harness;
let owner: Executor;
const cleanup: { table: string; ids: string[] }[] = [];
const loads: string[] = [];
const stocks: { id: string; stockId: string }[] = [];

const row = (extra: Record<string, unknown>): HeaderSeed => ({ docNo: "", docDate: "2079-06-01", createdAt: "2079-06-01T00:00:00.000Z", status: "DRAFT", extra });
async function insert(table: string, seeds: HeaderSeed[]) {
  const ids = await insertHeaders(owner, "inventory", table, null, seeds);
  cleanup.unshift({ table, ids });
  return ids;
}

function lineExtra(doc: Doc, id: string, position: number): Record<string, unknown> {
  const stone = { stone: `Stone${position}`, shape: "Oval", size: "5mm", color: "Red", clarity: "VS", cutting: "Ex", quality: "A", stone_code: `SC-${position}`, lot: `L${position}`, cer_type: "GIA", cer_no: `N${position}` };
  switch (doc.path) {
    case "sale": return { sale_id: id, position, source: "STOCK", stock_id: `S${position}`, location: "Safe A", ...stone, price_unit: "PER_CT", pcs: position, weight_ct: `${position}.125`,
      cap_pcs: 999, cap_weight_ct: "999", unit_price: "10.00", discount_type: "NONE", discount_value: "0", discount_amount: "0", amount: `${position * 10}.00`, item_note: `note ${position}`,
      memo_stock_id: randomUUID(), memo_receive_id: randomUUID(), memo_receive_doc_no: "MR-1" };
    case "receivable": return { receivable_id: id, position, sale_id: randomUUID(), sale_doc_no_snapshot: `SL-${position}`, sale_currency_code: "USD", exchange_rate: "35.500000",
      received_amount: `${position * 355}.00`, received_amount_doc: `${position * 10}.00`, remark: `r${position}` };
    case "load-to-stock": return { load_id: id, position, location: "Safe A", ...stone, price_unit: "PER_CT", pcs: position, weight_ct: `${position}.125`, unit_cost_base: "10.0000",
      cost_amount_base: `${position * 10}.00`, stock_price: "0", sale_price: "0", item_note: `note ${position}`, stock_id: null };
    case "merge-split": return { merge_split_id: id, position, ...stone, location: "Safe A", parcel: "", price_unit: "PER_CT", pcs: position, weight_ct: `${position}.125`,
      unit_cost_base: "0", cost_amount_base: "0", stock_price: "0", sale_price: "0", item_note: `note ${position}`, stock_id: null, source_id: null };
    case "stock-adjustment": return { adjustment_id: id, position, stock_uuid: stocks[position - 1].id, stock_id: stocks[position - 1].stockId, lot_key: "O1", stock_pcs: 9, stock_weight_ct: "9", stock_price: "0",
      physical_pcs: position, physical_weight_ct: `${position}.125`, remark: `r${position}` };
    default: return { transfer_id: id, position, from_stock_uuid: stocks[position - 1].id, from_location: "Safe A", on_hand_pcs: 9, on_hand_weight_ct: "9", to_location: "Safe B",
      pcs: position, weight_ct: `${position}.125`, remark: `r${position}` };
  }
}

async function seedDocument(doc: Doc, tag: string, options: { lines: number[]; deleted?: boolean; provisional?: boolean; draft?: boolean }) {
  const [id] = await insert(doc.table, [{
    docNo: `${tag}-${randomUUID().slice(0, 6)}`, docDate: "2079-06-02", createdAt: "2079-06-02T03:04:05.000Z", status: options.provisional ? "APPROVED" : options.draft || options.deleted ? "DRAFT" : "PENDING_APPROVAL",
    deleted: options.deleted, provisional: doc.provisional ? Boolean(options.provisional) : undefined,
    extra: {
      customer_name_snapshot: `Party ${tag}`, vendor_name_snapshot: `Party ${tag}`, total_pcs: 7, total_weight_ct: "3.250", subtotal: "70.00", grand_total: "75.00", total_cost_base: "70.00",
      location: "Safe A", ...(options.draft || options.deleted ? {} : { submitted_by_name: "Mint" }),
    },
  }]);
  if (options.lines.length) await insert(doc.lineTable, options.lines.map((position) => row(lineExtra(doc, id, position))));
  return id;
}

describe.skipIf(!canRun)("export-print inventory integration (IT-EPS-03…08, 10)", () => {
  beforeAll(async () => {
    h = await startHarness();
    owner = h.ownerDb as unknown as Executor;
    for (let i = 0; i < 2; i += 1) {
      const seeded = await seedLoad(h, { pcs: 9, weightCt: "9.000", stone: "Ruby", lot: "LOT-P" });
      loads.push(seeded.loadId);
      stocks.push({ id: seeded.id, stockId: seeded.stockId });
    }
  }, 60_000);

  afterAll(async () => {
    if (!h) return;
    for (const { table, ids } of cleanup) await deleteHeaders(owner, "inventory", table, ids);
    await cleanupLoads(h, loads);
    await h.close();
  });

  describe.each(DOCS)("GET /$path/print-detail", (doc) => {
    it("IT-EPS-03/04/06/10: grants before parsing, ids order, stored values, missing ids, bounded statements", async () => {
      const a = await seedDocument(doc, "A", { lines: [2, 1] });
      const b = await seedDocument(doc, "B", { lines: [1], draft: true });
      const deleted = await seedDocument(doc, "D", { lines: [], deleted: true });
      const provisional = doc.provisional ? await seedDocument(doc, "P", { lines: [], provisional: true }) : null;
      const unknown = randomUUID();
      const ids = [b, unknown, a, deleted, ...(provisional ? [provisional] : [])];
      const url = `/${doc.path}/print-detail?ids=${ids.join(",")}`;

      const viewOnly = await h.user([`${doc.path}:VIEW`]);
      const printOnly = await h.user([`${doc.path}:PRINT`]);
      const both = await h.user([`${doc.path}:VIEW`, `${doc.path}:PRINT`]);
      expect((await viewOnly.call("GET", url)).body.error?.code).toBe("PERMISSION_DENIED");
      expect((await printOnly.call("GET", url)).status).toBe(403);
      expect((await viewOnly.call("GET", `/${doc.path}/print-detail?ids=bad`)).status).toBe(403);
      const invalid = await both.call("GET", `/${doc.path}/print-detail?ids=${a},${a}`);
      expect([400, 422]).toContain(invalid.status);

      const { result, queries } = await h.measured(() => both.call("GET", url));
      expect(result.status).toBe(200);
      expect(queries).toBe(doc.path === "merge-split" ? 3 : 2);
      const body = result.body as any;
      expect(body.documents.map((d: any) => d.id)).toEqual([b, a]);
      expect(body.missingIds).toEqual([unknown, deleted, ...(provisional ? [provisional] : [])]);
      expect(body.lineCount).toBe(3);
      const docA = body.documents[1];
      expect(docA).toMatchObject({ docDate: "2079-06-02", status: "PENDING_APPROVAL", submittedByName: "Mint", createdAt: "2079-06-02T03:04:05.000Z" });
      expect(body.documents[0].submittedByName).toBeNull();
      expect(docA.lines.map((line: any) => line.position)).toEqual([1, 2]);
      const second = docA.lines[1];
      if (doc.settlement) {
        expect(docA).toMatchObject({ partyName: "Party A", currency: "THB", totals: { pcs: null, weightCt: null, amount: "75.00", grandTotal: "75.00" } });
        expect(second).toMatchObject({ kind: "SETTLEMENT", refDocNo: "SL-2", refCurrency: "USD", exchangeRate: "35.500000", paidAmountDoc: "20.00", paidAmount: "710.00", remark: "r2" });
      } else {
        expect(second).toMatchObject({ kind: "STONE", pcs: 2, weightCt: "2.125" });
        if (doc.path === "sale") {
          expect(docA).toMatchObject({ partyName: "Party A", currency: "THB", totals: { pcs: 7, weightCt: "3.250", amount: "70.00", grandTotal: "75.00" } });
          expect(second).toMatchObject({ stone: "Stone2", stoneCode: "SC-2", certificate: "GIA N2", stockId: "S2", location: "Safe A", unitPrice: "10.00", amount: "20.00", remark: "note 2" });
        }
        if (doc.path === "load-to-stock") {
          expect(docA).toMatchObject({ partyName: "Party A", currency: null, totals: { pcs: 7, weightCt: "3.250", amount: "70.00", grandTotal: "70.00" } });
          expect(second).toMatchObject({ stone: "Stone2", unitPrice: "10.0000", amount: "20.00", stockId: null });
        }
        if (doc.path === "merge-split") expect(second).toMatchObject({ side: "RESULT", stone: "Stone2", amount: null, unitPrice: null });
        if (doc.path === "stock-adjustment") {
          expect(docA).toMatchObject({ partyName: null, currency: null, totals: { pcs: 3, weightCt: "3.250", amount: null, grandTotal: null } });
          expect(second).toMatchObject({ stone: "Ruby", stockId: stocks[1].stockId, lot: "LOT-P", remark: "r2", amount: null });
        }
        if (doc.path === "stock-transfer-location") {
          expect(docA).toMatchObject({ totals: { pcs: 7, weightCt: "3.250", amount: null } });
          expect(second).toMatchObject({ stone: "Ruby", stockId: stocks[1].stockId, fromLocation: "Safe A", toLocation: "Safe B", location: null, remark: "r2" });
        }
      }
      const none = await h.measured(() => both.call("GET", `/${doc.path}/print-detail?ids=${unknown}`));
      expect(none.queries).toBe(1);
      expect(none.result.body).toEqual({ documents: [], missingIds: [unknown], lineCount: 0 });
    });
  });

  it("IT-EPS-05 / PF-EP-01: 2,000 sale lines pass; 2,001+ is 422 PRINT_TOO_LARGE", async () => {
    const doc = DOCS[0];
    const ids: string[] = [];
    for (let i = 0; i < 10; i += 1) ids.push(await seedDocument(doc, `L${i}`, { lines: Array.from({ length: 200 }, (_, p) => p + 1) }));
    const user = await h.user(["sale:VIEW", "sale:PRINT"]);
    const started = performance.now();
    const ok = await user.call("GET", `/sale/print-detail?ids=${ids.join(",")}`);
    const elapsed = performance.now() - started;
    expect(ok.status).toBe(200);
    expect(ok.body.lineCount).toBe(2000);
    console.info(`PF-EP-01 inventory sale print-detail 10 docs / 2,000 lines: ${elapsed.toFixed(0)} ms`);
    const extra = await seedDocument(doc, "L10", { lines: [1] });
    const tooMany = await user.call("GET", `/sale/print-detail?ids=${[...ids, extra].join(",")}`);
    expect(tooMany.status).toBe(422);
    expect(tooMany.body.error).toMatchObject({ code: "PRINT_TOO_LARGE", details: { limit: 2000 } });
  }, 120_000);

  describe("report exports (IT-EPS-07/08/10)", () => {
    const tag = `EPX${randomUUID().slice(0, 5).toUpperCase()}`;
    beforeAll(async () => {
      for (let i = 0; i < 13; i += 1) {
        const seeded = await seedLoad(h, { pcs: i + 1, weightCt: `${i + 1}.000`, stoneCode: `${tag}-${String(i).padStart(2, "0")}`, lot: `${tag}L${i}`, location: "Safe A", docDate: "2026-09-04" });
        loads.push(seeded.loadId);
      }
    }, 60_000);

    async function pagesOf(user: Awaited<ReturnType<Harness["user"]>>, path: string, query: string, total: number) {
      const rows: unknown[] = [];
      for (let page = 1; (page - 1) * 10 < total; page += 1) rows.push(...((await user.call("GET", `${path}?${query}&page=${page}&pageSize=10`)).body.items as unknown[]));
      return rows;
    }

    it.each([
      ["stock-card", "/stock-card/cards"], ["stock-value", "/stock-value/cards"], ["aging-stock", "/aging-stock/rows"],
    ])("%s %s/export = concatenated pages; grants VIEW + (PRINT or EXCEL)", async (menu, path) => {
      const query = `q=${tag}`;
      const viewer = await h.user([`${menu}:VIEW`]);
      const page1 = await viewer.call("GET", `${path}?${query}&page=1&pageSize=10`);
      expect(page1.status).toBe(200);
      const total = page1.body.total as number;
      expect(total).toBe(13);
      const pages = await pagesOf(viewer, path, query, total);
      expect((await viewer.call("GET", `${path}/export?${query}`)).status).toBe(403);
      expect((await (await h.user([`${menu}:PRINT`, `${menu}:EXCEL`])).call("GET", `${path}/export?${query}`)).status).toBe(403);
      for (const action of ["PRINT", "EXCEL"]) {
        const user = await h.user([`${menu}:VIEW`, `${menu}:${action}`]);
        const { result, queries } = await h.measured(() => user.call("GET", `${path}/export?${query}`));
        expect(result.status).toBe(200);
        expect(result.body).toEqual({ rows: pages, total, truncated: false });
        expect(queries).toBeLessThanOrEqual(page1.status === 200 ? 2 : 1);
      }
      const user = await h.user([`${menu}:VIEW`, `${menu}:EXCEL`]);
      const cut = await user.call("GET", `${path}/export?${query}&limit=4`);
      expect(cut.body).toEqual({ rows: pages.slice(0, 4), total, truncated: true });
      expect((await user.call("GET", `${path}/export?${query}&limit=5001`)).status).toBe(422);
      expect((await user.call("GET", `${path}/export?${query}&pageSize=10`)).status).toBe(422);
    });

    it.each([["stock-card"], ["stock-value"]])("%s card transactions export = concatenated pages; /cards/export not captured by /:cardKey", async (menu) => {
      const viewer = await h.user([`${menu}:VIEW`, `${menu}:PRINT`]);
      const cards = (await viewer.call("GET", `/${menu}/cards?q=${tag}&page=1&pageSize=10`)).body.items as any[];
      const cardKey = cards[0].cardKey as string;
      expect(cardKey).toBeTruthy();
      const path = `/${menu}/cards/${cardKey}/transactions`;
      const page1 = await viewer.call("GET", `${path}?page=1&pageSize=10`);
      const pages = await pagesOf(viewer, path, "sort=date", page1.body.total);
      const exported = await viewer.call("GET", `${path}/export?sort=date`);
      expect(exported.status).toBe(200);
      expect(exported.body).toEqual({ rows: pages, total: page1.body.total, truncated: false });
      expect((await (await h.user([`${menu}:VIEW`])).call("GET", `${path}/export`)).status).toBe(403);
      expect((await viewer.call("GET", `/${menu}/cards/not-a-key/transactions/export`)).status).toBe(404);
    });

    it("O/S Receivable /os-receivable/rows/export = concatenated pages; grants", async () => {
      const customerId = randomUUID();
      await insert("sale", Array.from({ length: 12 }, (_, i) => ({
        docNo: `${tag}-S${String(i).padStart(2, "0")}`, docDate: "2026-11-02", createdAt: "2026-11-02T00:00:00.000Z", status: "APPROVED" as const, provisional: false,
        extra: { customer_id: customerId, customer_name_snapshot: `Cust ${tag}`, grand_total: `${100 + i}.00`, received_amount: "0", receivable_reserved_amount: "0", due_date: "2026-12-20", exchange_rate: null },
      })));
      const prisma = h.master.prisma;
      const created = !(await prisma.companyProfile.findUnique({ where: { id: 1 } }));
      if (created) await prisma.companyProfile.create({ data: { id: 1, name: "EP Co.", contactName: "EP", phoneCountry: "TH", phoneE164: "+66800000000", email: "ep@example.test", address: "1 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: "THB", updatedBy: "ep-it" } });
      try {
        const viewer = await h.user(["outstanding-receivable:VIEW"]);
        const query = `q=${tag}&sort=docNo`;
        const page1 = await viewer.call("GET", `/os-receivable/rows?${query}&page=1&pageSize=10`);
        expect(page1.status).toBe(200);
        expect(page1.body.total).toBe(12);
        const pages = await pagesOf(viewer, "/os-receivable/rows", query, 12);
        expect((await viewer.call("GET", `/os-receivable/rows/export?${query}`)).status).toBe(403);
        const user = await h.user(["outstanding-receivable:VIEW", "outstanding-receivable:EXCEL"]);
        const exported = await user.call("GET", `/os-receivable/rows/export?${query}`);
        expect(exported.body).toEqual({ rows: pages, total: 12, truncated: false });
        expect((await user.call("GET", `/os-receivable/rows/export?${query}&limit=5`)).body).toEqual({ rows: pages.slice(0, 5), total: 12, truncated: true });
      } finally {
        if (created) await prisma.companyProfile.deleteMany({ where: { id: 1, updatedBy: "ep-it" } });
      }
    });
  });
});
