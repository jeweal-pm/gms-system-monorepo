/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies and untyped master modules */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyStockEdit, createStocks, lockLoadStocks, type StockHeader, type StockSource } from "../../src/modules/stock/stock";
import { canRun, masterModule, startHarness, type Harness } from "../support/harness";
import { seedLoad } from "../stock-card/support";
import { cleanupSales, seedSale } from "../stock-value/support";

/**
 * Aging Stock on PostgreSQL (aging-stock SA rev 1 testing.md): IT-AG-M1 (backfill = writer values, rollback shape), W1…W3 (writers),
 * R1…R3 (rows, price / amount, filters / sort / paging), A1 (HTTP authorization), B1 (one statement per call). Stock is seeded with
 * Stock Card's fixtures, transfers and Merge/Split go through the real HTTP app and the REAL master internal API. Every stone code of
 * this file contains TAG, and every list call filters by it, so other suites' rows never interfere.
 */
const TAG = `AG${randomUUID().slice(0, 6).toUpperCase()}`;
const STL = "stock-transfer-location";
const MS = "merge-split";
const WRITE = (leaf: string) => ["VIEW", "ADD", "EDIT", "DELETE", "APPROVE"].map((action) => `${leaf}:${action}`);
type User = Awaited<ReturnType<Harness["user"]>>;
let h: Harness;
let viewer: User;
let maker: User;
let createdSetup = false;
const loads: string[] = [];
const transfers: string[] = [];
const mergeSplits: string[] = [];
const sales: string[] = [];
let seq = 0;

async function setApproval(leaf: string, on: boolean) {
  await h.ownerDb.$executeRaw`UPDATE "inventory"."approval_setting" SET "require_approval" = ${on}, "version" = "version" + 1 WHERE "type" = ${leaf}`;
}
type StockOptions = { docDate?: string; location?: string; pcs?: number; weightCt?: string; salePrice?: string; priceUnit?: "PER_CT" | "PER_PCS"; stone?: string; vendorName?: string; docNo?: string; lot?: string; reservedPcs?: number; onHandPcs?: number };
async function stock(options: StockOptions = {}) {
  seq += 1;
  const pcs = options.pcs ?? 10;
  const weightCt = options.weightCt ?? "5.000";
  const seeded = await seedLoad(h, {
    pcs, weightCt, docDate: options.docDate ?? "2025-01-10", location: options.location ?? "Safe A", stoneCode: `${TAG}-${options.stone ?? seq}`,
    lot: options.lot ?? `L${seq}`, vendorName: options.vendorName ?? "Siam Gems", docNo: options.docNo,
  });
  loads.push(seeded.loadId);
  await h.ownerDb.stock.update({ where: { id: seeded.id }, data: {
    unit_cost_base: "100", cost_amount_base: "500", stock_price: "0", sale_price: options.salePrice ?? "0", price_unit: options.priceUnit ?? "PER_CT",
    ...(options.reservedPcs !== undefined ? { reserved_pcs: options.reservedPcs, on_hand_pcs: (options.onHandPcs ?? pcs - options.reservedPcs) } : {}),
  } });
  return seeded;
}
const row = (id: string) => h.ownerDb.stock.findUniqueOrThrow({ where: { id } });
const day = (value: Date) => value.toISOString().slice(0, 10);
async function list(query = "", who = viewer) {
  const response = await who.call("GET", `/aging-stock/rows?q=${encodeURIComponent(TAG)}${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as { items: any[]; total: number; page: number; pageSize: number; asOf: string };
}
const byId = async (stockId: string, query = "") => (await list(`&pageSize=50${query}`)).items.find((item) => item.stockId === stockId);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

async function transfer(from: { id: string }, toLocation: string, docDate: string, pcs = 4, weightCt = "2.000") {
  const created = await maker.call("POST", `/${STL}`, { docDate, ref: TAG, lines: [{ fromStockUuid: from.id, onHandPcs: 10, onHandWeightCt: "5.000", toLocation, pcs, weightCt }] });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  transfers.push(created.body.id);
  const fresh = await h.ownerDb.stock.findFirstOrThrow({ where: { transferred_from_uuid: from.id, status: "ACTIVE" }, orderBy: { created_at: "desc" } });
  return { doc: created.body, fresh };
}
const attrs = { stoneCodeId: null, stoneCode: "", stone: "Ruby", shape: "Oval", size: "", color: "Red", clarity: "", cutting: "", quality: "", cerType: "", cerNo: "" };
const result = (patch: Record<string, unknown>) => ({ sourceKey: "a", attrs: { ...attrs, stoneCode: `${TAG}-R${(seq += 1)}` }, location: "Safe A", lot: "R", parcel: "", pcs: 5, weightCt: "2.500", stockPrice: "0", salePrice: "0", itemNote: "", photoIds: [], ...patch });
async function convert(body: Record<string, unknown>) {
  const created = await maker.call("POST", `/${MS}`, { ref: TAG, note: "", ...body });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  mergeSplits.push(created.body.id);
  return Promise.all((created.body.stockIds as string[]).map((stockId) => h.ownerDb.stock.findUniqueOrThrow({ where: { stock_id: stockId } })));
}
/** Splits a migration file into statements (comments dropped, `;` inside a `$$` body kept), as `prisma migrate deploy` runs it. */
function statements(sql: string): string[] {
  const text = sql.split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n");
  const out: string[] = [];
  let current = "";
  let dollar = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith("$$", i)) { dollar = !dollar; current += "$$"; i += 1; continue; }
    if (text[i] === ";" && !dollar) { if (current.trim()) out.push(current.trim()); current = ""; continue; }
    current += text[i];
  }
  if (current.trim()) out.push(current.trim());
  return out;
}
const source = (key: string, s: { id: string }, pcs: number, weightCt: string) => ({ key, stockUuid: s.id, availPcs: pcs, availWeightCt: weightCt });

describe.runIf(canRun)("IT-AG aging stock on PostgreSQL", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    h = await startHarness();
    const { ensureTestLocations } = await masterModule("test/partner-shared/locations");
    await ensureTestLocations(h.master.prisma, ["Safe A", "Safe B", "Safe C"]);
    if (!(await h.master.prisma.currency.findUnique({ where: { code: "THB" } }))) await h.master.prisma.currency.create({ data: { code: "THB", name: "THB", createdBy: TAG, updatedBy: TAG } });
    if (!(await h.master.prisma.documentSetup.findUnique({ where: { transactionKey: MS } }))) {
      const { DocumentSetupService } = await masterModule("src/document-setup/document-setup.service");
      await new DocumentSetupService().save(TAG, { transactionKey: MS, name: "Merge/Split", code: "MS", startFrom: 1, declaration: "", expectedVersion: null, rows: [{ effectiveDate: "2026-01-01", prefix: "MS", separator: "-", startNo: 1 }] });
      createdSetup = true;
    }
    viewer = await h.user(["aging-stock:VIEW"]);
    maker = await h.user([...WRITE(STL), ...WRITE(MS), "aging-stock:VIEW"]);
    await setApproval(STL, false);
    await setApproval(MS, false);
  }, 120_000);

  afterAll(async () => {
    if (!h) return;
    const db = h.ownerDb;
    await cleanupSales(h, sales);
    await db.notification_event.deleteMany({ where: { document_id: { in: [...transfers, ...mergeSplits] } } });
    await db.stock_transfer.deleteMany({ where: { id: { in: transfers } } });
    await db.merge_split.deleteMany({ where: { id: { in: mergeSplits } } });
    const stocks = await db.stock.findMany({ where: { load_id: { in: loads } }, select: { id: true, transferred_from_uuid: true } });
    const ids = stocks.map((s) => s.id);
    await db.stock_movement.deleteMany({ where: { stock_uuid: { in: ids } } });
    await db.stock_photo.deleteMany({ where: { stock_uuid: { in: ids } } });
    for (let pass = 0; pass < 5; pass += 1) await db.stock.deleteMany({ where: { id: { in: ids }, transferred_to: { none: {} } } });
    await db.load_to_stock.deleteMany({ where: { id: { in: loads } } });
    await h.master.prisma.stockIdIssue.deleteMany({ where: { documentId: { in: [...transfers, ...mergeSplits] } } });
    if (createdSetup) await h.master.prisma.documentSetup.deleteMany({ where: { transactionKey: MS } });
    await setApproval(STL, true);
    await setApproval(MS, true);
    await h.close();
  }, 120_000);

  it("IT-AG-W1 Load writer: apply sets LOAD = Load date; an edit of an untouched row (location correction) keeps LOAD with the edited date", async () => {
    const seeded = await stock();
    const rowId = randomUUID();
    await h.ownerDb.load_to_stock_row.create({ data: { id: rowId, load_id: seeded.loadId, position: 1, location: "Safe A", price_unit: "PER_CT", pcs: 3, weight_ct: "1.500", unit_cost_base: "1", cost_amount_base: "1.50", stock_price: "0", sale_price: "0" } });
    const stockId = `W${randomUUID().replace(/-/g, "").slice(0, 9)}`;
    const header: StockHeader = { loadId: seeded.loadId, currency: "THB", vendorId: randomUUID(), vendorName: "Siam Gems", revision: 1, actorId: "it", refDocDate: "2025-03-01", refDocNo: `${TAG}-W1` };
    const source: StockSource = {
      loadRowId: rowId, stockId, location: "Safe A", parcel: "",
      attrs: { stoneCodeId: null, stoneCode: `${TAG}-W1`, stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "W", cerType: "", cerNo: "" },
      priceUnit: "PER_CT", pcs: 3, weightCt: "1.500", unitCostBase: "1", costAmountBase: "1.50", stockPrice: "0", salePrice: "0", itemNote: "", photoIds: [],
    };
    await h.ownerDb.$transaction((tx) => createStocks(tx, header, [source]));
    const created = await h.ownerDb.stock.findUniqueOrThrow({ where: { stock_id: stockId } });
    expect([day(created.aging_start_date), created.aging_start_kind]).toEqual(["2025-03-01", "LOAD"]);
    await h.ownerDb.$transaction(async (tx) => {
      const { stocks } = await lockLoadStocks(tx, seeded.loadId);
      await applyStockEdit(tx, { ...header, refDocDate: "2025-04-02", revision: 2 }, [{ ...source, location: "Safe C" }], stocks.filter((s) => s.stock_id === stockId));
    });
    const edited = await row(created.id);
    expect([edited.location, day(edited.ref_doc_date), day(edited.aging_start_date), edited.aging_start_kind]).toEqual(["Safe C", "2025-04-02", "2025-04-02", "LOAD"]);
  });

  it("IT-AG-W2 Transfer writer: new row restarts on the transfer date (TRANSFER), source unchanged; backdated → LOAD; edit re-applies with the edited date; delete hides the row", async () => {
    const a = await stock({ docDate: "2025-01-10" });
    const { doc, fresh } = await transfer(a, "Safe B", "2026-11-01");
    expect([day(fresh.aging_start_date), fresh.aging_start_kind, day(fresh.ref_doc_date)]).toEqual(["2026-11-01", "TRANSFER", "2025-01-10"]);
    const src = await row(a.id);
    expect([day(src.aging_start_date), src.aging_start_kind]).toEqual(["2025-01-10", "LOAD"]);
    const listed = await byId(fresh.stock_id);
    expect(listed).toMatchObject({ loadDate: "2025-01-10", agingStartDate: "2026-11-01", agingStartKind: "TRANSFER", agingRestarted: true, location: "Safe B", balancePcs: 4, balanceWeightCt: "2.000" });
    expect((await byId(a.stockId))).toMatchObject({ agingStartDate: "2025-01-10", agingRestarted: false, balancePcs: 6 });

    const detail = (await maker.call("GET", `/${STL}/${doc.id}`)).body;
    const edited = await maker.call("PUT", `/${STL}/${doc.id}`, { docDate: "2026-11-15", ref: TAG, lines: [{ id: detail.lines[0].id, fromStockUuid: a.id, onHandPcs: 10, onHandWeightCt: "5.000", toLocation: "Safe B", pcs: 4, weightCt: "2.000" }], expectedVersion: detail.version });
    expect(edited.status, JSON.stringify(edited.body)).toBe(200);
    expect((await row(fresh.id)).status).toBe("REVERSED");
    expect(await byId(fresh.stock_id)).toBeUndefined();
    const reapplied = await h.ownerDb.stock.findFirstOrThrow({ where: { transferred_from_uuid: a.id, status: "ACTIVE" } });
    expect([day(reapplied.aging_start_date), reapplied.aging_start_kind]).toEqual(["2026-11-15", "TRANSFER"]);
    const after = (await maker.call("GET", `/${STL}/${doc.id}`)).body;
    expect((await maker.call("POST", `/${STL}/${doc.id}/delete`, { expectedVersion: after.version })).status).toBe(200);
    expect(await byId(reapplied.stock_id)).toBeUndefined();
    expect(await byId(a.stockId)).toMatchObject({ balancePcs: 10 });

    const late = await stock({ docDate: "2026-11-30" });
    const back = await transfer(late, "Safe B", "2026-11-24");
    expect([day(back.fresh.aging_start_date), back.fresh.aging_start_kind]).toEqual(["2026-11-30", "LOAD"]);
  });

  it("IT-AG-W3 Merge/Split writer: same-location Split inherits (kind kept), another location restarts; Merge inherits the earliest same-location start; new location restarts; chains resolve", async () => {
    const a = await stock({ docDate: "2025-01-10" });
    const { fresh: b } = await transfer(a, "Safe B", "2026-11-01");
    const [c, d] = await convert({ docDate: "2026-11-20", mode: "SPLIT", sources: [source("a", b, 4, "2.000")], results: [result({ location: "Safe B", pcs: 2, weightCt: "1.000" }), result({ location: "Safe A", pcs: 2, weightCt: "1.000" })] });
    expect([c.location, day(c.aging_start_date), c.aging_start_kind]).toEqual(["Safe B", "2026-11-01", "TRANSFER"]);
    expect([d.location, day(d.aging_start_date), d.aging_start_kind, day(d.ref_doc_date)]).toEqual(["Safe A", "2026-11-20", "MERGE_SPLIT", "2025-01-10"]);
    // Merge of A (Safe A, 2025-01-10, 6 pcs left) and D (Safe A, 2026-11-20) into Safe A: earliest same-location start.
    const [e] = await convert({ docDate: "2026-11-25", mode: "MERGE", sources: [source("a", a, 6, "3.000"), source("d", d, 2, "1.000")], results: [result({ sourceKey: null, location: "Safe A", pcs: 8, weightCt: "4.000" })] });
    expect([day(e.aging_start_date), e.aging_start_kind]).toEqual(["2025-01-10", "LOAD"]);
    // Merge of E (Safe A) and C (Safe B) into Safe C: no source there, restart on the document date.
    const [f] = await convert({ docDate: "2026-11-28", mode: "MERGE", sources: [source("e", e, 8, "4.000"), source("c", c, 2, "1.000")], results: [result({ sourceKey: null, location: "Safe C", pcs: 10, weightCt: "5.000" })] });
    expect([day(f.aging_start_date), f.aging_start_kind]).toEqual(["2026-11-28", "MERGE_SPLIT"]);
    expect(await byId(f.stock_id)).toMatchObject({ agingRestarted: true, agingStartKind: "MERGE_SPLIT", loadDate: "2025-01-10" });
  });

  it("IT-AG-M1 migration: constraints and index exist; rollback restores the old shape; the backfill reproduces every writer value (oracle)", async () => {
    const [shape] = await h.ownerDb.$queryRaw<{ checks: number; idx: number; nullable: number }[]>`
      SELECT (SELECT count(*)::int FROM pg_constraint WHERE conname IN ('stock_aging_start_kind_check', 'stock_aging_start_date_check')) AS "checks",
        (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'inventory' AND indexname = 'stock_aging_idx') AS "idx",
        (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'inventory' AND table_name = 'stock' AND column_name LIKE 'aging_start_%' AND is_nullable = 'YES') AS "nullable"`;
    expect(shape).toEqual({ checks: 2, idx: 1, nullable: 0 });
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."stock" SET "aging_start_date" = "ref_doc_date" - 1 WHERE "load_id" = ${loads[0]}::uuid`).rejects.toThrow();
    await expect(h.ownerDb.$executeRaw`UPDATE "inventory"."stock" SET "aging_start_kind" = 'ADJUST' WHERE "load_id" = ${loads[0]}::uuid`).rejects.toThrow();

    const snapshot = async () => (await h.ownerDb.$queryRaw<{ stock_id: string; start: string; kind: string }[]>`
      SELECT "stock_id", to_char("aging_start_date", 'YYYY-MM-DD') AS "start", "aging_start_kind" AS "kind" FROM "inventory"."stock"
      WHERE "load_id" = ANY(${loads}::uuid[]) AND "status" = 'ACTIVE' ORDER BY "stock_id"`);
    const before = await snapshot();
    expect(before.some((r) => r.kind === "TRANSFER") && before.some((r) => r.kind === "MERGE_SPLIT")).toBe(true);
    const dir = resolve(__dirname, "../../prisma");
    await h.ownerDb.$transaction(async (tx) => {
      for (const statement of statements(readFileSync(resolve(dir, "rollback/20261201100000_aging_stock.down.sql"), "utf8"))) await tx.$executeRawUnsafe(statement);
      const [{ n }] = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = 'inventory' AND table_name = 'stock' AND column_name LIKE 'aging_start_%'`);
      expect(n).toBe(0);
      const migration = statements(readFileSync(resolve(dir, "migrations/20261201100000_aging_stock/migration.sql"), "utf8"));
      expect(migration).toHaveLength(6);
      for (const statement of migration) await tx.$executeRawUnsafe(statement);
    }, { timeout: 60_000 });
    expect(await snapshot()).toEqual(before);
  });

  it("IT-AG-R1 rows: ACTIVE with a book balance only; balance = on hand + reserved; flat attrs; agingDays = asOf − start; future start → 0", async () => {
    const reserved = await stock({ docDate: "2026-06-01", pcs: 5, weightCt: "2.500", reservedPcs: 2 });
    await h.ownerDb.stock.update({ where: { id: reserved.id }, data: { on_hand_weight_ct: "1.500", reserved_weight_ct: "1.000" } });
    const memoOnly = await stock({ docDate: "2026-06-01", pcs: 1, weightCt: "1.000" });
    await h.ownerDb.stock.update({ where: { id: memoOnly.id }, data: { on_hand_pcs: 0, on_hand_weight_ct: "0", memo_out_pcs: 1, memo_out_weight_ct: "1.000" } });
    const reversed = await stock({ docDate: "2026-06-01" });
    await h.ownerDb.stock.update({ where: { id: reversed.id }, data: { status: "REVERSED", pcs: 0, weight_ct: "0", on_hand_pcs: 0, on_hand_weight_ct: "0" } });
    const future = await stock({ docDate: "2027-01-05" });
    const page = await list("&pageSize=50");
    const ids = page.items.map((item) => item.stockId);
    expect(ids).not.toContain(memoOnly.stockId);
    expect(ids).not.toContain(reversed.stockId);
    expect(page.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const item = page.items.find((i) => i.stockId === reserved.stockId);
    expect(item).toMatchObject({ stockUuid: reserved.id, loadId: reserved.loadId, loadDate: "2026-06-01", loadNo: reserved.docNo, account: "Siam Gems", location: "Safe A", stone: "Sapphire", shape: "Oval", color: "Blue", balancePcs: 5, balanceWeightCt: "2.500", agingStartKind: "LOAD", agingRestarted: false });
    expect(item.agingDays).toBe(daysBetween("2026-06-01", page.asOf));
    expect(page.items.find((i) => i.stockId === future.stockId)).toMatchObject({ agingDays: 0 });
    for (const key of ["stockUuid", "stockId", "loadId", "loadDate", "loadNo", "account", "location", "lot", "stoneCode", "stone", "shape", "size", "color", "clarity", "cutting", "quality", "agingStartDate", "agingStartKind", "agingRestarted", "agingDays", "balancePcs", "balanceWeightCt", "priceUnit", "price", "priceSource", "priceRef", "amount"]) {
      expect(item, key).toHaveProperty(key);
    }
    expect(item).not.toHaveProperty("unitCostBase");
  });

  it("IT-AG-R2 price / amount per Stock ID: Price list CT and PCS; Last sale converted with Selling Rate; draft / deleted / provisional ignored; none → null; half away from zero", async () => {
    const ct = await stock({ stone: "PCT", salePrice: "12500.00", pcs: 2, weightCt: "1.240" });
    const pcsPriced = await stock({ stone: "PPC", salePrice: "333.33", priceUnit: "PER_PCS", pcs: 3, weightCt: "1.000" });
    const last = await stock({ stone: "LS", pcs: 2, weightCt: "1.000" });
    const lastPcs = await stock({ stone: "LSP", pcs: 4, weightCt: "2.000", priceUnit: "PER_PCS" });
    const none = await stock({ stone: "NONE" });
    sales.push((await seedSale(h, { docDate: "2026-10-01", exchangeRate: "1.333333", lines: [{ stoneCode: `${TAG}-LS`, priceUnit: "PER_CT", unitPrice: "100.25", pcs: 1, weightCt: "1.000" }] })).id);
    sales.push((await seedSale(h, { docDate: "2026-11-01", status: "DRAFT", lines: [{ stoneCode: `${TAG}-LS`, unitPrice: "9999" }] })).id);
    sales.push((await seedSale(h, { docDate: "2026-11-02", deleted: true, lines: [{ stoneCode: `${TAG}-LS`, unitPrice: "9999" }] })).id);
    sales.push((await seedSale(h, { docDate: "2026-11-03", provisional: true, lines: [{ stoneCode: `${TAG}-LS`, unitPrice: "9999" }] })).id);
    const lastSale = await seedSale(h, { docDate: "2026-10-05", lines: [{ stoneCode: `${TAG}-LSP`, priceUnit: "PER_CT", unitPrice: "50", pcs: 2, weightCt: "3.000" }] });
    sales.push(lastSale.id);
    const page = await list("&pageSize=50");
    const get = (s: { stockId: string }) => page.items.find((i) => i.stockId === s.stockId);
    expect(get(ct)).toMatchObject({ priceUnit: "CT", price: "12500.0000", priceSource: "PRICE_LIST", priceRef: null, amount: "15500.00" });
    expect(get(pcsPriced)).toMatchObject({ priceUnit: "PCS", price: "333.3300", priceSource: "PRICE_LIST", amount: "999.99" });
    // 100.25 x rate 1.333333 = 133.66663325 per ct (4 places 133.6666); amount from the unrounded price x 1.000 ct = 133.67
    expect(get(last)).toMatchObject({ priceUnit: "CT", price: "133.6666", priceSource: "LAST_SALE", amount: "133.67" });
    expect(get(last).priceRef).toMatchObject({ docType: "sale", docDate: "2026-10-01" });
    // per ct line converted to the stock's per piece: 50 x 3.000 / 2 = 75 per piece x 4 pcs
    expect(get(lastPcs)).toMatchObject({ priceUnit: "PCS", price: "75.0000", priceSource: "LAST_SALE", amount: "300.00", priceRef: { docType: "sale", docId: lastSale.id, docNo: lastSale.docNo, docDate: "2026-10-05" } });
    expect(get(none)).toMatchObject({ price: null, priceSource: "NONE", priceRef: null, amount: null });
    // the amount sort values every row the same way as the page-first plan
    const byAmount = await list("&pageSize=50&sort=amount&dir=desc");
    for (const s of [ct, pcsPriced, last, lastPcs, none]) expect(byAmount.items.find((i) => i.stockId === s.stockId)).toEqual(get(s));
  });

  it("IT-AG-R3 filters / sort / paging: q over Stock ID, stone, lot, vendor, Load no.; location case-insensitive; inclusive date range; every sort with tie-break; amount nulls last; page beyond end", async () => {
    const x = await stock({ docDate: "2024-02-01", location: "Safe C", vendorName: `Vendor ${TAG}x`, docNo: `${TAG}-LOADNO`, lot: `LOT${TAG}` });
    const page = await list("&pageSize=50");
    expect(page.total).toBeGreaterThan(10);
    for (const term of [x.stockId, `${TAG}-LOADNO`, `LOT${TAG}`, `Vendor ${TAG}x`]) {
      const response = await viewer.call("GET", `/aging-stock/rows?q=${encodeURIComponent(term)}`);
      expect(response.body.items.map((i: any) => i.stockId), term).toContain(x.stockId);
    }
    const safeC = await list("&location=%20safe%20c%20&pageSize=50");
    expect(safeC.items.every((i) => i.location.trim().toUpperCase() === "SAFE C")).toBe(true);
    expect((await list("&from=2024-02-01&to=2024-02-01")).items.map((i) => i.stockId)).toEqual([x.stockId]);
    expect((await list("&to=2024-01-31")).total).toBe(0);
    // default: oldest start first
    expect(page.items[0].stockId).toBe(x.stockId);
    const starts = page.items.map((i) => i.agingStartDate);
    expect([...starts].sort()).toEqual(starts);
    const keys: Record<string, (i: any) => string | number> = {
      stockId: (i) => i.stockId, loadDate: (i) => i.loadDate, loadNo: (i) => i.loadNo, account: (i) => i.account, balancePcs: (i) => i.balancePcs, balanceWeightCt: (i) => Number(i.balanceWeightCt),
    };
    for (const [sort, key] of Object.entries(keys)) {
      for (const dir of ["asc", "desc"] as const) {
        const items = (await list(`&pageSize=50&sort=${sort}&dir=${dir}`)).items;
        for (let n = 1; n < items.length; n += 1) {
          const [a, b] = [key(items[n - 1]), key(items[n])];
          if (a === b) expect(items[n - 1].stockId < items[n].stockId, `${sort} ${dir} tie`).toBe(true);
          else if (typeof a === "number") expect(dir === "asc" ? a < (b as number) : a > (b as number), `${sort} ${dir}`).toBe(true);
        }
      }
    }
    for (const dir of ["asc", "desc"]) {
      const amounts = (await list(`&pageSize=50&sort=amount&dir=${dir}`)).items.map((i) => i.amount);
      const firstNull = amounts.indexOf(null);
      expect(firstNull).toBeGreaterThan(0);
      expect(amounts.slice(firstNull).every((value) => value === null)).toBe(true);
    }
    const beyond = await list("&page=200&pageSize=10");
    expect(beyond).toMatchObject({ items: [], total: page.total, page: 200, pageSize: 10 });
    const paged = [...(await list("&pageSize=10")).items, ...(await list("&pageSize=10&page=2")).items];
    expect(paged.map((i) => i.stockId)).toEqual(page.items.slice(0, 20).map((i) => i.stockId));
    expect((await viewer.call("GET", "/aging-stock/rows?sort=price")).status).toBe(422);
    expect((await viewer.call("GET", "/aging-stock/rows?from=2026-02-01&to=2026-01-01")).body.error).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("IT-AG-A1 HTTP authorization: 401 without cookie, 403 without aging-stock:VIEW (Stock Card / Stock Value grants do not grant it), 503 when authorization is down, no-store", async () => {
    const anonymous = await h.app.request("/api/inventory/v1/aging-stock/rows");
    expect(anonymous.status).toBe(401);
    const other = await h.user(["stock-card:VIEW", "stock-value:VIEW", "aging-stock:PRINT"]);
    for (const path of ["/aging-stock/rows", "/aging-stock/options"]) {
      const denied = await other.call("GET", path);
      expect(denied.status).toBe(403);
      // The platform's PERMISSION_DENIED carries no details for any report (Stock Card / Stock Value alike); see the handoff.
      expect(denied.body.error).toMatchObject({ code: "PERMISSION_DENIED" });
    }
    const admin = await h.user([], { admin: true });
    expect((await admin.call("GET", "/aging-stock/options")).status).toBe(200);
    const options = await viewer.call("GET", "/aging-stock/options");
    expect(options.status).toBe(200);
    expect(options.body.locations).toEqual(expect.arrayContaining(["Safe A"]));
    expect(options.response.headers.get("cache-control")).toContain("no-store");
    expect((await viewer.call("GET", "/aging-stock/rows")).response.headers.get("cache-control")).toContain("no-store");
    h.license.authzDown = true;
    try {
      expect((await viewer.call("GET", "/aging-stock/rows")).status).toBe(503);
    } finally {
      h.license.authzDown = false;
    }
  });

  it("IT-AG-B1 / N+1: list = 1 statement and options = 1, for 10 or 50 rows, any sort, any number of unpriced rows", async () => {
    for (const query of ["&pageSize=10", "&pageSize=50", "&pageSize=50&sort=amount", "&pageSize=50&sort=stoneCode&dir=desc"]) {
      const measured = await h.measured(() => viewer.call("GET", `/aging-stock/rows?q=${TAG}${query}`));
      expect(measured.result.status).toBe(200);
      expect(measured.queries, query).toBe(1);
    }
    const options = await h.measured(() => viewer.call("GET", "/aging-stock/options"));
    expect(options.queries).toBe(1);
  });
});
