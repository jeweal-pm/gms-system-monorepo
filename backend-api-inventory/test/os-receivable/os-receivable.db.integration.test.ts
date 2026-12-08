/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies are untyped here */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OS_RECEIVABLE_CODES, ReportGuard, runReport } from "../../src/modules/reports/guard";
import { readRows } from "../../src/modules/reports/os-receivable/read";
import { osReceivableRowsQuerySchema } from "../../src/modules/reports/os-receivable/schemas";
import { canRun, masterFixtures, startHarness, type Harness } from "../support/harness";

/**
 * O/S Receivable on PostgreSQL with the REAL master internal API for the company currency (os-receivable SA rev 1 testing.md):
 * IT-OR-B01 (row set), B02 (amounts + receivable transitions), B03 (no rate), B04 (status in Asia/Bangkok), B05 (filters), B06 (sorts /
 * paging / summary across pages), B07 (row extras), B08 (receivables expansion), B09 (options), B10 (statement budget / N+1), B11 (read
 * only), SA rev 2 IT-OR-B12 (no range = revision 1), B13 (due range: open + settled, strict, inclusive), B14 (range + status / counts / totals),
 * B15 (options with a range, settled expansion), plus HTTP authorization, the shared-guard timeout and the migration / rollback shapes. Sales and receivables are inserted as the
 * Sale / Receivable modules store them (counters kept equal to the receivable lines); receivable state changes are applied the way the
 * Receivable module moves the counters. Every list call filters by this suite's customer ids, so other suites' rows never interfere.
 * Opt-in: INVENTORY_TEST_DATABASE_URL.
 */
const TAG = `OR${randomUUID().slice(0, 6).toUpperCase()}`;
type User = Awaited<ReturnType<Harness["user"]>>;
let h: Harness;
let fx: Awaited<ReturnType<typeof masterFixtures>>;
let viewer: User;
let asOf = "";
const A = randomUUID();
const B = randomUUID();
const C = randomUUID();
const D = randomUUID();
const CUSTOMERS = [A, B, C, D];
const NAMES: Record<string, string> = { [A]: `Cust A ${TAG}`, [B]: `Cust B ${TAG}`, [C]: `Cust C ${TAG}`, [D]: `Cust D ${TAG}` };
let seq = 0;

const day = (offset: number) => new Date(Date.parse(`${asOf}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
type SaleOptions = {
  customer?: string; total?: string; received?: string; reserved?: string; currency?: string; rate?: string | null; status?: string; provisional?: boolean;
  deleted?: boolean; sync?: string; docDate?: string; due?: number; ref?: string; code?: string; name?: string; stones?: string[];
};
type Sale = { id: string; docNo: string; currency: string };
async function sale(options: SaleOptions = {}): Promise<Sale> {
  seq += 1;
  const id = randomUUID();
  const docNo = `${TAG}-${String(seq).padStart(4, "0")}`;
  const customer = options.customer ?? A;
  const dueDate = day(options.due ?? 30);
  const docDate = options.docDate ?? (dueDate < day(-40) ? dueDate : day(-40));
  const total = options.total ?? "100";
  const status = options.status ?? "APPROVED";
  const stones = options.stones ?? [];
  const currency = options.currency ?? "THB";
  await h.ownerDb.$executeRaw`
    INSERT INTO "inventory"."sale" ("id", "numbering_id", "running_no", "doc_no", "status", "provisional", "sync_state", "doc_date", "due_date", "customer_id",
      "customer_code_snapshot", "customer_name_snapshot", "currency_code", "exchange_rate", "ref", "subtotal", "discount_amount", "price_before_tax", "tax_amount",
      "charges_amount", "labor_amount", "grand_total", "line_count", "total_pcs", "total_weight_ct", "auto_approved", "deleted_at", "deleted_by", "created_by", "updated_by",
      "received_amount", "receivable_reserved_amount")
    VALUES (${id}::uuid, ${randomUUID()}::uuid, 1, ${docNo}, ${status}, ${options.provisional ?? false}, ${options.sync ?? "IDLE"}, ${docDate}::date, ${dueDate}::date,
      ${customer}::uuid, ${options.code ?? `C-${customer.slice(0, 4)}`}, ${options.name ?? NAMES[customer]}, ${currency}, ${options.rate ?? null}::numeric, ${options.ref ?? ""},
      ${total}::numeric, 0, ${total}::numeric, 0, 0, 0, ${total}::numeric, ${Math.max(stones.length, 1)}, 1, 1, false,
      ${options.deleted ? new Date() : null}, ${options.deleted ? TAG : null}, ${TAG}, ${TAG}, ${options.received ?? "0"}::numeric, ${options.reserved ?? "0"}::numeric)`;
  let position = 0;
  for (const stoneCode of stones) {
    position += 1;
    await h.ownerDb.sale_line.create({ data: {
      id: randomUUID(), sale_id: id, position, source: "STOCK", memo_stock_id: randomUUID(), stock_id: "", stone_code: stoneCode, stone: "Ruby", shape: "", size: "", color: "", clarity: "",
      cutting: "", quality: "", lot: "", location: "", price_unit: "PER_CT", pcs: 1, weight_ct: "1.000", cap_pcs: 1, cap_weight_ct: "1.000", unit_price: "1", amount: "1",
    } });
  }
  return { id, docNo, currency };
}

type RcStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";
/** A receivable with one line on `target` (header columns satisfy every receivable CHECK for the status). */
async function receivable(target: Sale, status: RcStatus, docDate: string, amountDoc: string, rate: string, options: { deleted?: boolean; remark?: string; docNo?: string } = {}) {
  seq += 1;
  const id = randomUUID();
  const docNo = options.docNo ?? `RC${TAG}-${String(seq).padStart(4, "0")}`;
  const auto = Boolean(options.deleted);
  const submitted = status !== "DRAFT" && !auto;
  const review = status === "REVISION_REQUESTED" ? "REVISE" : status === "REJECTED" ? "REJECT" : null;
  const amount = (Number(amountDoc) * Number(rate)).toFixed(2);
  await h.ownerDb.$executeRaw`
    INSERT INTO "inventory"."receivable" ("id", "numbering_id", "running_no", "doc_no", "status", "doc_date", "customer_id", "customer_code_snapshot", "customer_name_snapshot",
      "currency_code", "grand_total", "line_count", "auto_approved", "revision_count", "submitted_at", "submitted_by", "review_action", "review_note", "reviewed_at", "reviewed_by",
      "approved_at", "approved_by", "deleted_at", "deleted_by", "created_by", "updated_by")
    VALUES (${id}::uuid, ${randomUUID()}::uuid, 1, ${docNo}, ${status}, ${docDate}::date, ${A}::uuid, 'C', 'Customer', 'THB', ${amount}::numeric, 1, ${auto},
      ${status === "REVISION_REQUESTED" ? 1 : 0}, ${submitted ? new Date() : null}, ${submitted ? TAG : null}, ${review}, ${review ? "note" : null}, ${review ? new Date() : null},
      ${review ? TAG : null}, ${status === "APPROVED" ? new Date() : null}, ${status === "APPROVED" ? TAG : null}, ${options.deleted ? new Date() : null}, ${options.deleted ? TAG : null}, ${TAG}, ${TAG})`;
  await h.ownerDb.$executeRaw`
    INSERT INTO "inventory"."receivable_line" ("id", "receivable_id", "position", "sale_id", "sale_doc_no_snapshot", "sale_currency_code", "exchange_rate", "received_amount", "received_amount_doc", "remark")
    VALUES (${randomUUID()}::uuid, ${id}::uuid, 1, ${target.id}::uuid, ${target.docNo}, ${target.currency}, ${rate}::numeric, ${amount}::numeric, ${amountDoc}::numeric, ${options.remark ?? ""})`;
  return { id, docNo };
}

async function list(query = "", customers: string[] = [A], who?: User) {
  const response = await (who ?? viewer).call("GET", `/os-receivable/rows?customerIds=${customers.join(",")}${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.response.headers.get("cache-control")).toBe("no-store");
  return response.body as { items: any[]; total: number; page: number; pageSize: number; summary: any };
}
const docNos = (page: { items: any[] }) => page.items.map((item) => item.docNo);

const s: Record<string, Sale> = {};

describe.runIf(canRun)("IT-OR os-receivable on PostgreSQL", () => {
  beforeAll(async () => {
    h = await startHarness();
    fx = await masterFixtures(h, TAG); // company profile currency THB in the real master (created when missing)
    viewer = await h.user(["outstanding-receivable:VIEW"]);
    const [row] = await h.ownerDb.$queryRaw<{ d: string }[]>`SELECT to_char((now() AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM-DD') AS "d"`;
    asOf = row.d;
    // Customer A: the listed set (13 rows) and every excluded kind.
    s.thb = await sale({ total: "1000", due: 10, docDate: day(-20), stones: ["", `${TAG}-RB`, `${TAG}-SA`, `${TAG}-RB`] });
    s.usd = await sale({ total: "1000", currency: "USD", rate: "35", received: "400", reserved: "150", due: -1, docDate: day(-10), ref: `REF-${TAG}` });
    s.due0 = await sale({ total: "500", due: 0, docDate: day(-5) });
    s.due7 = await sale({ total: "500", due: 7, docDate: day(-5) });
    s.due8 = await sale({ total: "500", due: 8, docDate: day(-5) });
    s.pendingOnly = await sale({ total: "300", reserved: "300", due: 20, ref: "50%_OFF" });
    s.sync = await sale({ total: "100", due: 3, sync: "SYNCING" });
    s.noRate = await sale({ total: "100", currency: "USD", rate: null, due: -5 });
    for (let i = 0; i < 5; i += 1) s[`fill${i}`] = await sale({ total: "100", due: 30 });
    s.paid = await sale({ total: "200", received: "200", due: 1 });
    s.zero = await sale({ total: "0", due: 30 });
    s.draft = await sale({ status: "DRAFT" });
    s.pending = await sale({ status: "PENDING_APPROVAL" });
    s.revision = await sale({ status: "REVISION_REQUESTED" });
    s.rejected = await sale({ status: "REJECTED" });
    s.deleted = await sale({ deleted: true });
    s.provisional = await sale({ provisional: true });
    // receivables of the USD sale: APPROVED 400, PENDING 100, REVISION 50 (doc), plus DRAFT / REJECTED / deleted ones that never count.
    await receivable(s.usd, "APPROVED", day(-3), "400", "35", { remark: "first" });
    await receivable(s.usd, "PENDING_APPROVAL", day(-2), "100", "35");
    await receivable(s.usd, "REVISION_REQUESTED", day(-1), "50", "35");
    await receivable(s.usd, "DRAFT", day(-1), "10", "35");
    await receivable(s.usd, "REJECTED", day(-1), "10", "35");
    await receivable(s.usd, "APPROVED", day(-1), "10", "35", { deleted: true });
    await receivable(s.paid, "APPROVED", day(-1), "200", "1");
    // Customer B: two Sales, the later one carries the newer snapshot name; Customer C: only settled.
    s.b1 = await sale({ customer: B, total: "700", docDate: day(-30), name: `Old B ${TAG}`, code: `CB${TAG}` });
    s.b2 = await sale({ customer: B, total: "800", docDate: day(-2), code: `CB${TAG}` });
    s.c1 = await sale({ customer: C, total: "100", received: "100" });
  }, 120_000);

  afterAll(async () => {
    if (!h) return;
    await h.ownerDb.$executeRaw`DELETE FROM "inventory"."receivable" WHERE "created_by" = ${TAG}`;
    await h.ownerDb.$executeRaw`DELETE FROM "inventory"."sale" WHERE "customer_id" = ANY(${CUSTOMERS}::uuid[])`;
    await fx.cleanup();
    await h.close();
  });

  it("IT-OR-B01 row set: APPROVED live non-provisional with balance > 0; SYNCING listed with syncPending", async () => {
    const page = await list("&pageSize=50");
    expect(page.total).toBe(13);
    const listed = new Set(docNos(page));
    for (const key of ["thb", "usd", "due0", "due7", "due8", "pendingOnly", "sync", "noRate", "fill0", "fill4"]) expect(listed.has(s[key].docNo), key).toBe(true);
    for (const key of ["paid", "draft", "pending", "revision", "rejected", "deleted", "provisional"]) expect(listed.has(s[key].docNo), key).toBe(false);
    expect(page.items.find((item) => item.docNo === s.sync.docNo).syncPending).toBe(true);
    expect(page.items.find((item) => item.docNo === s.thb.docNo).syncPending).toBe(false);
  });

  it("IT-OR-B02 amounts: THB and USD (rate 35); pending shown, not subtracted from the balance", async () => {
    const page = await list("&pageSize=50");
    const usd = page.items.find((item) => item.docNo === s.usd.docNo);
    expect(usd).toMatchObject({
      currency: "USD", rate: "35.000000", amountDoc: "1000.00", receivedDoc: "400.00", pendingDoc: "150.00", balanceDoc: "600.00",
      amount: "35000.00", received: "14000.00", pending: "5250.00", balance: "21000.00", receivableCount: 3,
    });
    expect(page.items.find((item) => item.docNo === s.thb.docNo)).toMatchObject({ currency: "THB", rate: "1.000000", amount: "1000.00", received: "0.00", pending: "0.00", balance: "1000.00" });
    expect(page.items.find((item) => item.docNo === s.pendingOnly.docNo)).toMatchObject({ balance: "300.00", pending: "300.00", balanceDoc: "300.00" });
  });

  it("IT-OR-B02 transitions: pending -> approved grows received; rejected returns pending to 0; full approval removes the row", async () => {
    const target = await sale({ customer: D, total: "1000", due: 5 });
    const row = async () => (await list("&pageSize=50", [D])).items.find((item) => item.docNo === target.docNo);
    const pending = await receivable(target, "PENDING_APPROVAL", day(-1), "300", "1");
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 300 WHERE "id" = ${target.id}::uuid`;
    expect(await row()).toMatchObject({ received: "0.00", pending: "300.00", balance: "1000.00", receivableCount: 1 });
    await h.ownerDb.$executeRaw`UPDATE "inventory"."receivable" SET "status" = 'APPROVED', "approved_at" = now(), "approved_by" = 'x' WHERE "id" = ${pending.id}::uuid`;
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 0, "received_amount" = 300 WHERE "id" = ${target.id}::uuid`;
    expect(await row()).toMatchObject({ received: "300.00", pending: "0.00", balance: "700.00", receivableCount: 1 });
    const rejected = await receivable(target, "PENDING_APPROVAL", day(0), "200", "1");
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 200 WHERE "id" = ${target.id}::uuid`;
    expect(await row()).toMatchObject({ pending: "200.00", balance: "700.00", receivableCount: 2 });
    await h.ownerDb.$executeRaw`UPDATE "inventory"."receivable" SET "status" = 'REJECTED', "review_action" = 'REJECT', "review_note" = 'no', "reviewed_at" = now(), "reviewed_by" = 'x' WHERE "id" = ${rejected.id}::uuid`;
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = 0 WHERE "id" = ${target.id}::uuid`;
    expect(await row()).toMatchObject({ pending: "0.00", balance: "700.00", receivableCount: 1 });
    await receivable(target, "APPROVED", day(0), "700", "1");
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "received_amount" = 1000 WHERE "id" = ${target.id}::uuid`;
    expect(await row()).toBeUndefined();
    const history = await viewer.call("GET", `/os-receivable/receivables?saleIds=${target.id}`);
    expect(history.body.items[0].receivables.map((item: any) => item.status)).toEqual(["APPROVED", "APPROVED"]); // settled Sale still answered; REJECTED hidden
  });

  it("IT-OR-B03 no rate: company values null, excluded from totals and counted; NULLS LAST both ways", async () => {
    const page = await list("&pageSize=50");
    expect(page.items.find((item) => item.docNo === s.noRate.docNo)).toMatchObject({ rate: null, amount: null, received: null, pending: null, balance: null, amountDoc: "100.00", balanceDoc: "100.00" });
    expect(page.summary.excludedNoRate).toBe(1);
    expect(page.summary.totals).toEqual({ amount: "38400.00", received: "14000.00", pending: "5550.00", balance: "24400.00" });
    for (const sort of ["amount", "received", "balance"]) {
      for (const dir of ["asc", "desc"]) expect(docNos(await list(`&pageSize=50&sort=${sort}&dir=${dir}`)).at(-1), `${sort} ${dir}`).toBe(s.noRate.docNo);
    }
  });

  it("IT-OR-B04 status in Asia/Bangkok: due today OPEN 0, yesterday OVERDUE 1; dueIn7Days 0..7; counts ignore the status filter, totals honour it", async () => {
    const all = await list("&pageSize=50");
    const by = (sale: Sale) => all.items.find((item) => item.docNo === sale.docNo);
    expect(all.summary.asOf).toBe(asOf);
    expect(by(s.due0)).toMatchObject({ status: "OPEN", overdueDays: 0, dueDate: asOf });
    expect(by(s.usd)).toMatchObject({ status: "OVERDUE", overdueDays: 1 });
    expect(by(s.thb)).toMatchObject({ status: "OPEN", overdueDays: -10 });
    expect(all.summary.counts).toEqual({ all: 13, notSettled: 13, overdue: 2, open: 11, dueIn7Days: 3, settled: 0 });
    const due7 = await list("&status=dueIn7Days&pageSize=50");
    expect(new Set(docNos(due7))).toEqual(new Set([s.due0.docNo, s.due7.docNo, s.sync.docNo]));
    expect(due7.total).toBe(3);
    expect(due7.summary.counts).toEqual(all.summary.counts);
    expect(due7.summary.totals).toEqual({ amount: "1100.00", received: "0.00", pending: "0.00", balance: "1100.00" });
    const overdue = await list("&status=overdue");
    expect(new Set(docNos(overdue))).toEqual(new Set([s.usd.docNo, s.noRate.docNo]));
    expect(overdue.summary).toMatchObject({ excludedNoRate: 1, totals: { amount: "35000.00", balance: "21000.00" } });
    expect((await list("&status=open")).total).toBe(11);
  });

  it("IT-OR-B05 filters: q on doc no / ref / customer code / name / line stone code with % and _ escaped; customerIds; due-date range inclusive (rev 2)", async () => {
    const q = async (term: string, customers = [A, B]) => docNos(await list(`&pageSize=50&q=${encodeURIComponent(term)}`, customers));
    expect(await q(s.thb.docNo)).toEqual([s.thb.docNo]);
    expect(await q(`ref-${TAG.toLowerCase()}`)).toEqual([s.usd.docNo]);
    expect(new Set(await q(`CB${TAG}`))).toEqual(new Set([s.b1.docNo, s.b2.docNo]));
    expect(new Set(await q(`Cust B ${TAG}`))).toEqual(new Set([s.b2.docNo]));
    expect(await q(`${TAG}-SA`)).toEqual([s.thb.docNo]);
    expect(await q("50%_")).toEqual([s.pendingOnly.docNo]);
    expect(await q("%")).toEqual([s.pendingOnly.docNo]);
    expect(await q("_")).toEqual([s.pendingOnly.docNo]);
    expect((await list("", [A, B])).total).toBe(15);
    expect((await list("", [B])).total).toBe(2);
    const ranged = await list(`&pageSize=50&dueFrom=${day(0)}&dueTo=${day(8)}`);
    expect(new Set(docNos(ranged))).toEqual(new Set([s.due0.docNo, s.due7.docNo, s.due8.docNo, s.sync.docNo, s.paid.docNo]));
    expect(ranged.summary.counts).toMatchObject({ all: 5, notSettled: 4, settled: 1 });
    expect(docNos(await list(`&pageSize=50&q=${encodeURIComponent(s.paid.docNo)}&dueFrom=${day(0)}&dueTo=${day(8)}`))).toEqual([s.paid.docNo]);
  });

  it("IT-OR-B06 sorts (every key, both directions, stable tie-break), paging and summary across pages", async () => {
    const full = (await list("&pageSize=50")).items;
    const value: Record<string, (item: any) => string | number | null> = {
      dueDate: (item) => item.dueDate, docNo: () => 0, docDate: (item) => item.docDate, customer: (item) => item.customerName,
      amount: (item) => (item.amount === null ? null : Number(item.amount)), received: (item) => (item.received === null ? null : Number(item.received)),
      balance: (item) => (item.balance === null ? null : Number(item.balance)),
    };
    for (const sort of Object.keys(value)) {
      for (const dir of ["asc", "desc"] as const) {
        const sign = dir === "asc" ? 1 : -1;
        const expected = [...full].sort((a, b) => {
          const x = value[sort](a);
          const y = value[sort](b);
          if (x === null || y === null) { if (x === y) return sign * (a.docNo < b.docNo ? -1 : 1); return x === null ? 1 : -1; }
          if (x !== y) return sign * (x < y ? -1 : 1);
          return sign * (a.docNo < b.docNo ? -1 : a.docNo > b.docNo ? 1 : 0);
        }).map((item) => item.docNo);
        expect(docNos(await list(`&pageSize=50&sort=${sort}&dir=${dir}`)), `${sort} ${dir}`).toEqual(expected);
      }
    }
    const one = await list("&pageSize=10&page=1&sort=docNo");
    const two = await list("&pageSize=10&page=2&sort=docNo");
    const three = await list("&pageSize=10&page=3&sort=docNo");
    expect([one.items.length, two.items.length, three.items.length]).toEqual([10, 3, 0]);
    expect([...docNos(one), ...docNos(two)]).toEqual([...full].map((item) => item.docNo).sort());
    for (const page of [two, three]) {
      expect(page.total).toBe(13);
      expect(page.summary).toEqual(one.summary);
    }
    const sum = (key: string) => [...one.items, ...two.items].filter((item) => item[key] !== null).reduce((acc, item) => acc + Math.round(Number(item[key]) * 100), 0) / 100;
    for (const key of ["amount", "received", "pending", "balance"]) expect(Number(one.summary.totals[key]), key).toBe(sum(key));
    expect(three).toMatchObject({ page: 3, pageSize: 10, items: [] });
  });

  it("IT-OR-B07 row extras: lineCount, first / extra stone codes, receivableCount (APPROVED / PENDING / REVISION only)", async () => {
    const page = await list("&pageSize=50");
    expect(page.items.find((item) => item.docNo === s.thb.docNo)).toMatchObject({ lineCount: 4, firstStoneCode: `${TAG}-RB`, extraStoneCodes: 1, receivableCount: 0 });
    expect(page.items.find((item) => item.docNo === s.usd.docNo)).toMatchObject({ lineCount: 1, firstStoneCode: "", extraStoneCodes: 0, receivableCount: 3 });
    expect(page.items.find((item) => item.docNo === s.b2.docNo)).toBeUndefined();
    expect((await list("", [B])).items[0]).toMatchObject({ customerId: B, customerCode: `CB${TAG}` });
  });

  it("IT-OR-B08 receivables: request order, live statuses, doc-date order, amounts / remark, truncated, non-listed ids omitted, settled still answered", async () => {
    const many = await sale({ total: "1000", due: 30 });
    for (let i = 0; i < 101; i += 1) await receivable(many, "APPROVED", day(-1), "1", "1", { docNo: `RC${TAG}-M${String(i).padStart(3, "0")}` });
    const ids = [s.usd.id, randomUUID(), s.draft.id, s.deleted.id, s.provisional.id, s.thb.id, s.paid.id, many.id];
    const response = await viewer.call("GET", `/os-receivable/receivables?saleIds=${ids.join(",")}`);
    expect(response.status).toBe(200);
    const items = response.body.items as any[];
    expect(items.map((item) => item.saleId)).toEqual([s.usd.id, s.thb.id, s.paid.id, many.id]);
    expect(items[0].receivables.map((item: any) => [item.status, item.docDate, item.receivedAmountDoc, item.receivedAmount])).toEqual([
      ["APPROVED", day(-3), "400.00", "14000.00"], ["PENDING_APPROVAL", day(-2), "100.00", "3500.00"], ["REVISION_REQUESTED", day(-1), "50.00", "1750.00"],
    ]);
    expect(items[0].receivables[0]).toMatchObject({ remark: "first" });
    expect(items[0].truncated).toBe(false);
    expect(items[1]).toEqual({ saleId: s.thb.id, receivables: [], truncated: false });
    expect(items[2].receivables).toHaveLength(1);
    expect(items[3].receivables).toHaveLength(100);
    expect(items[3].truncated).toBe(true);
    expect(items[3].receivables[0].docNo).toBe(`RC${TAG}-M000`);
    expect(items[3].receivables[99].docNo).toBe(`RC${TAG}-M099`);
    await h.ownerDb.$executeRaw`DELETE FROM "inventory"."receivable" WHERE "doc_no" LIKE ${`RC${TAG}-M%`}`;
    await h.ownerDb.$executeRaw`DELETE FROM "inventory"."sale" WHERE "id" = ${many.id}::uuid`;
  });

  it("IT-OR-B09 options: company currency, customers with listed Sales only, latest snapshot, name order", async () => {
    const response = await viewer.call("GET", "/os-receivable/options");
    expect(response.status).toBe(200);
    expect(response.body.companyCurrency).toBe("THB");
    const mine = (response.body.customers as any[]).filter((customer) => CUSTOMERS.includes(customer.id));
    expect(mine.map((customer) => customer.name)).toEqual([`Cust A ${TAG}`, `Cust B ${TAG}`]);
    expect(mine[1]).toEqual({ id: B, code: `CB${TAG}`, name: `Cust B ${TAG}` });
    expect(response.body.customers.length).toBeLessThanOrEqual(1000);
  });

  it("IT-OR-B10 statement budget (N+1): one statement per route whatever the page size, filters or number of ids", async () => {
    await viewer.call("GET", "/os-receivable/options"); // company currency copy warm
    for (const query of ["&pageSize=10", "&pageSize=50", "&pageSize=50&sort=balance&dir=desc", `&q=${TAG}&status=overdue`, `&dueFrom=${day(-40)}&dueTo=${day(40)}&sort=customer`, `&dueFrom=${day(-40)}&dueTo=${day(40)}&status=settled&pageSize=50`]) {
      const measured = await h.measured(() => viewer.call("GET", `/os-receivable/rows?customerIds=${A},${B}${query}`));
      expect(measured.result.status).toBe(200);
      expect(measured.queries, query).toBe(1);
      expect(measured.master).toEqual([]);
    }
    const ids = Array.from({ length: 25 }, (_, i) => (i === 0 ? s.usd.id : i === 1 ? s.thb.id : randomUUID()));
    const history = await h.measured(() => viewer.call("GET", `/os-receivable/receivables?saleIds=${ids.join(",")}`));
    expect(history.result.status).toBe(200);
    expect(history.queries).toBe(1);
    const options = await h.measured(() => viewer.call("GET", "/os-receivable/options"));
    expect(options.queries).toBe(1);
    const rangedOptions = await h.measured(() => viewer.call("GET", `/os-receivable/options?dueFrom=${day(-40)}&dueTo=${day(40)}`));
    expect(rangedOptions.result.status).toBe(200);
    expect(rangedOptions.queries).toBe(1);
  });

  it("IT-OR-B12 no range: rows, counts and totals as revision 1 (all = notSettled, settled = 0); settled / zero-total Sales absent", async () => {
    const all = await list("&pageSize=50");
    const notSettled = await list("&pageSize=50&status=notSettled");
    expect(all.total).toBe(13);
    expect(docNos(notSettled)).toEqual(docNos(all));
    expect(notSettled.summary).toEqual(all.summary);
    expect(all.summary.counts.all).toBe(all.summary.counts.notSettled);
    expect(all.summary.counts.settled).toBe(0);
    expect(all.items.every((item) => item.status !== "SETTLED")).toBe(true);
    expect(docNos(all)).not.toContain(s.paid.docNo);
    expect(docNos(all)).not.toContain(s.zero.docNo);
    const settled = await list("&status=settled");
    expect(settled).toMatchObject({ items: [], total: 0, summary: { totals: { amount: "0.00", received: "0.00", pending: "0.00", balance: "0.00" } } });
  });

  it("IT-OR-B13 range: open and settled Sales due inside (inclusive) listed; overdue before / after the range and non-listed kinds absent", async () => {
    const page = await list(`&pageSize=50&dueFrom=${day(1)}&dueTo=${day(7)}`);
    expect(docNos(page)).toEqual([s.paid.docNo, s.sync.docNo, s.due7.docNo]); // due-date order; both boundaries included
    expect(page.items[0]).toMatchObject({
      status: "SETTLED", overdueDays: -1, amountDoc: "200.00", receivedDoc: "200.00", pendingDoc: "0.00", balanceDoc: "0.00",
      amount: "200.00", received: "200.00", pending: "0.00", balance: "0.00", receivableCount: 1, syncPending: false,
    });
    expect(page.items[1]).toMatchObject({ status: "OPEN", syncPending: true });
    for (const key of ["usd", "noRate", "due0", "due8", "thb"]) expect(docNos(page), key).not.toContain(s[key].docNo);
    const late = await list(`&pageSize=50&dueFrom=${day(29)}&dueTo=${day(31)}`, [A, C]);
    expect(new Set(docNos(late))).toEqual(new Set([s.fill0.docNo, s.fill1.docNo, s.fill2.docNo, s.fill3.docNo, s.fill4.docNo, s.c1.docNo]));
    for (const key of ["draft", "pending", "revision", "rejected", "deleted", "provisional", "zero"]) expect(docNos(late), key).not.toContain(s[key].docNo);
    expect(late.items.find((item) => item.docNo === s.c1.docNo).status).toBe("SETTLED");
    const overdueOnly = await list(`&pageSize=50&dueFrom=${day(-1)}&dueTo=${day(-1)}`);
    expect(docNos(overdueOnly)).toEqual([s.usd.docNo]);
    expect(overdueOnly.items[0]).toMatchObject({ status: "OVERDUE", overdueDays: 1 });
  });

  it("IT-OR-B14 range + status: overdue / open / dueIn7Days / notSettled never SETTLED; settled only SETTLED; counts ignore status; totals across pages", async () => {
    const range = `&dueFrom=${day(-10)}&dueTo=${day(40)}`;
    const all = await list(`${range}&pageSize=50`);
    expect(all.total).toBe(14);
    expect(all.summary.counts).toEqual({ all: 14, notSettled: 13, overdue: 2, open: 11, dueIn7Days: 3, settled: 1 });
    expect(all.summary.totals).toEqual({ amount: "38600.00", received: "14200.00", pending: "5550.00", balance: "24400.00" });
    for (const status of ["notSettled", "overdue", "open", "dueIn7Days"]) {
      const page = await list(`${range}&pageSize=50&status=${status}`);
      expect(page.items.some((item) => item.status === "SETTLED"), status).toBe(false);
      expect(page.summary.counts).toEqual(all.summary.counts);
    }
    expect((await list(`${range}&status=notSettled`)).summary.totals).toEqual({ amount: "38400.00", received: "14000.00", pending: "5550.00", balance: "24400.00" });
    const settled = await list(`${range}&status=settled`);
    expect(docNos(settled)).toEqual([s.paid.docNo]);
    expect(settled.summary).toMatchObject({ excludedNoRate: 0, totals: { amount: "200.00", received: "200.00", pending: "0.00", balance: "0.00" } });
    const one = await list(`${range}&pageSize=10&page=1`);
    const two = await list(`${range}&pageSize=10&page=2`);
    expect([one.items.length, two.items.length]).toEqual([10, 4]);
    expect(two.summary).toEqual(one.summary);
    expect([...docNos(one), ...docNos(two)]).toEqual(docNos(all));
    const sum = (key: string) => [...one.items, ...two.items].filter((item) => item[key] !== null).reduce((acc, item) => acc + Math.round(Number(item[key]) * 100), 0) / 100;
    for (const key of ["amount", "received", "pending", "balance"]) expect(Number(one.summary.totals[key]), key).toBe(sum(key));
  });

  it("IT-OR-B15 options with a range include a customer whose only Sale in range is settled; without a range unchanged; receivables answer a settled Sale", async () => {
    const mine = (body: any) => (body.customers as any[]).filter((customer) => CUSTOMERS.includes(customer.id)).map((customer) => customer.id);
    const plain = await viewer.call("GET", "/os-receivable/options");
    expect(mine(plain.body)).toEqual([A, B]);
    const ranged = await viewer.call("GET", `/os-receivable/options?dueFrom=${day(29)}&dueTo=${day(31)}`);
    expect(ranged.status).toBe(200);
    expect(mine(ranged.body)).toEqual([A, B, C]); // superset: open-set customers kept (B has no Sale due in the range)
    expect(ranged.body.customers.find((customer: any) => customer.id === C)).toEqual({ id: C, code: `C-${C.slice(0, 4)}`, name: `Cust C ${TAG}` });
    expect(mine((await viewer.call("GET", `/os-receivable/options?dueFrom=${day(-5)}&dueTo=${day(-1)}`)).body)).toEqual([A, B]);
    const bad = await viewer.call("GET", `/os-receivable/options?dueFrom=${day(1)}`);
    expect(bad.status).toBe(422);
    expect(bad.body.error.details.fieldErrors).toEqual([{ path: "dueTo", code: "required" }]);
    const history = await viewer.call("GET", `/os-receivable/receivables?saleIds=${s.paid.id},${s.c1.id}`);
    expect(history.body.items.map((item: any) => [item.saleId, item.receivables.length])).toEqual([[s.paid.id, 1], [s.c1.id, 0]]);
  });

  it("IT-OR-B11 read only: the report transaction refuses writes; a counter update is not blocked by a running report", async () => {
    const guard = new ReportGuard();
    const write = runReport(h.db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true }, (tx) => tx.$executeRaw`UPDATE "inventory"."sale" SET "ref" = "ref" WHERE "id" = ${s.thb.id}::uuid`);
    await expect(write).rejects.toThrow();
    const params = osReceivableRowsQuerySchema.parse({ customerIds: A });
    const report = runReport(h.db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true }, async (tx) => {
      const page = await readRows(tx, params, "THB");
      await tx.$queryRaw`SELECT pg_sleep(0.8)::text`;
      return page;
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const started = performance.now();
    await h.ownerDb.$executeRaw`UPDATE "inventory"."sale" SET "receivable_reserved_amount" = "receivable_reserved_amount" WHERE "id" = ${s.thb.id}::uuid`;
    expect(performance.now() - started).toBeLessThan(500);
    expect((await report).total).toBe(13);
  });

  it("workMem 16MB (SA-OR-15 / R2-D7) is transaction-local on the real database; the next report sees the server default", async () => {
    const guard = new ReportGuard();
    const show = (tx: { $queryRaw: <T>(strings: TemplateStringsArray) => Promise<T> }) => tx.$queryRaw<{ w: string }[]>`SELECT current_setting('work_mem') AS "w"`;
    const [base] = await runReport(h.db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true }, (tx) => show(tx as never));
    const [inside] = await runReport(h.db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true, workMem: "16MB" }, (tx) => show(tx as never));
    const [after] = await runReport(h.db, guard, { codes: OS_RECEIVABLE_CODES, noJit: true }, (tx) => show(tx as never));
    expect(inside.w).toBe("16MB");
    expect(after.w).toBe(base.w);
    expect(base.w).not.toBe("16MB");
  });

  it("statement timeout -> OS_RECEIVABLE_TIMEOUT on the real database", async () => {
    const error = await runReport(h.db, new ReportGuard(), { codes: OS_RECEIVABLE_CODES, statementTimeoutMs: 100 }, (tx) => tx.$queryRaw`SELECT pg_sleep(1)::text`).catch((caught) => caught);
    expect(error).toMatchObject({ status: 503, code: "OS_RECEIVABLE_TIMEOUT", details: { limitSeconds: 0.1 } });
  });

  it("authorization: 403 without outstanding-receivable:VIEW (sale / receivable VIEW do not grant it); super admin passes", async () => {
    const other = await h.user(["sale:VIEW", "receivable:VIEW", "receivable:APPROVE", "outstanding-receivable:PRINT"]);
    for (const path of ["/os-receivable/options", `/os-receivable/rows?customerIds=${A}`, `/os-receivable/receivables?saleIds=${s.usd.id}`]) {
      const response = await other.call("GET", path);
      expect(response.status, path).toBe(403);
      expect(response.body.error.code).toBe("PERMISSION_DENIED");
    }
    const admin = await h.user([], { admin: true });
    expect((await admin.call("GET", `/os-receivable/rows?customerIds=${A}`)).status).toBe(200);
    const bad = await viewer.call("GET", "/os-receivable/rows?status=paid&extra=1");
    expect(bad.status).toBe(422);
  });

  it("migration shape: the partial index exists with the open predicate; rollback drops only it; re-applying restores it", async () => {
    const def = async () => (await h.ownerDb.$queryRaw<{ d: string }[]>`SELECT pg_get_indexdef('"inventory"."sale_os_receivable_idx"'::regclass) AS "d"`)[0]?.d;
    const exists = async () => (await h.ownerDb.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM pg_indexes WHERE schemaname = 'inventory' AND indexname = 'sale_os_receivable_idx'`)[0].n;
    expect(await def()).toBe("CREATE INDEX sale_os_receivable_idx ON inventory.sale USING btree (doc_date DESC, id DESC) WHERE (((status)::text = 'APPROVED'::text) AND (deleted_at IS NULL) AND (NOT provisional) AND (received_amount < grand_total))");
    const sql = (path: string) => readFileSync(resolve(__dirname, "../../prisma", path), "utf8").split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    const indexesBefore = (await h.ownerDb.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM pg_indexes WHERE schemaname = 'inventory'`)[0].n;
    await h.ownerDb.$executeRawUnsafe(sql("rollback/20261203090000_os_receivable.down.sql"));
    expect(await exists()).toBe(0);
    expect((await h.ownerDb.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM pg_indexes WHERE schemaname = 'inventory'`)[0].n).toBe(indexesBefore - 1);
    expect((await list()).total).toBe(13); // the report still answers without the index
    await h.ownerDb.$executeRawUnsafe(sql("migrations/20261203090000_os_receivable/migration.sql"));
    expect(await exists()).toBe(1);
  });

  it("migration shape (rev 2, PF-OR-08): due-date partial index exists; rollback drops only it; ranged report still answers; re-applying restores it", async () => {
    const def = async () => (await h.ownerDb.$queryRaw<{ d: string }[]>`SELECT pg_get_indexdef('"inventory"."sale_os_receivable_due_idx"'::regclass) AS "d"`)[0]?.d;
    const names = async () => (await h.ownerDb.$queryRaw<{ n: string }[]>`SELECT indexname AS "n" FROM pg_indexes WHERE schemaname = 'inventory' ORDER BY 1`).map((row) => row.n);
    expect(await def()).toBe("CREATE INDEX sale_os_receivable_due_idx ON inventory.sale USING btree (due_date, id) WHERE (((status)::text = 'APPROVED'::text) AND (deleted_at IS NULL) AND (NOT provisional))");
    const sql = (path: string) => readFileSync(resolve(__dirname, "../../prisma", path), "utf8").split(/\r?\n/).filter((line) => !line.trim().startsWith("--")).join("\n").trim();
    const before = await names();
    await h.ownerDb.$executeRawUnsafe(sql("rollback/20261207090000_os_receivable_due.down.sql"));
    expect(await names()).toEqual(before.filter((name) => name !== "sale_os_receivable_due_idx"));
    expect((await list(`&dueFrom=${day(1)}&dueTo=${day(7)}`)).total).toBe(3);
    await h.ownerDb.$executeRawUnsafe(sql("migrations/20261207090000_os_receivable_due/migration.sql"));
    expect(await names()).toEqual(before);
  });
});
