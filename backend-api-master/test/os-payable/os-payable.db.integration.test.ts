import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setApproval } from "../partner-shared/approval";

/**
 * IT-OP-B01…B16 (os-payable SA rev 1 + rev 2 testing.md / ADR-0064 + Revision 2) against real PostgreSQL: row set, amounts
 * through real payable flows (pending / approve / reject), no-rate and no-profile cases, Bangkok status, filters, sorts / paging,
 * row extras, the expansion, options, the statement budget (N+1 review), read-only behaviour without blocking Payable writers,
 * the migrations / rollbacks, and (rev 2) the due-date range with settled Purchases in range, status all / settled and the
 * ranged options.
 *
 * Opt-in like the other DB integrations: runs only with `PARTNER_TEST_DATABASE_URL` pointing at a disposable `f1_system`
 * database on 127.0.0.1 with a port other than 5432, migrated with `prisma migrate deploy`. Report reads are scoped to the
 * vendors created here (`vendorIds`), whose rows are removed in `afterAll`.
 */

const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const ACTOR = `op-it-${randomUUID().slice(0, 8)}`;
const APPROVER = `${ACTOR}-approver`;
const actor = { id: ACTOR, name: "IT Maker" };
const approverActor = { id: APPROVER, name: "IT Approver" };

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
type Svc = InstanceType<typeof import("../../src/os-payable/os-payable.service").OsPayableService>;
type Schemas = typeof import("../../src/os-payable/os-payable.schemas");
type PayableSvc = InstanceType<typeof import("../../src/payable/payable.service").PayableService>;
type PurchaseSvc = InstanceType<typeof import("../../src/purchase/purchase.service").PurchaseService>;
type Vendor = { id: string; addressId: string; code: string; name: string };
type Purchase = { id: string; docNo: string; version: number };

let prisma: PrismaClient;
let report: Svc;
let schemas: Schemas;
let payable: PayableSvc;
let purchase: PurchaseSvc;
let service: typeof import("../../src/os-payable/os-payable.service");
let payableSchemas: typeof import("../../src/payable/payable.schemas");
let HOME = "THB";
let FOREIGN = "USD";
let asOf = "";
const vendors: Vendor[] = [];
const created = { currencies: [] as string[], profile: false, payableSetup: false };
const queries: string[] = [];
let counting = false;

async function counted<T>(run: () => Promise<T>): Promise<{ result: T; count: number; statements: string[] }> {
  queries.length = 0;
  counting = true;
  try {
    const result = await run();
    const statements = queries.filter((sql) => !/^\s*(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION)/i.test(sql));
    return { result, count: statements.length, statements };
  } finally {
    counting = false;
  }
}

async function failure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: { code: string; details?: Record<string, unknown> } };
      return { status: error.getStatus(), code: body.error.code, details: body.error.details };
    }
    return error;
  }
  throw new Error("expected a failure");
}

async function vendorFixture(name: string): Promise<Vendor> {
  const id = randomUUID();
  const addressId = randomUUID();
  const code = `OPIT${vendors.length}${ACTOR.slice(-4)}`.toUpperCase();
  await prisma.vendor.create({ data: {
    id, name, nameKey: name.toLowerCase(), code, codeKey: code.toLowerCase(),
    currencyCode: HOME, firstName: "It", email: "op-it@example.test", createdBy: ACTOR, updatedBy: ACTOR,
    addresses: { create: [{ id: addressId, position: 1, name: `${name} Co.`, address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true }] },
  } });
  const vendor = { id, addressId, code, name };
  vendors.push(vendor);
  return vendor;
}

const line = (price: string) => ({
  source: "MANUAL" as const, stoneCodeId: null, stoneCode: "", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "OP-1",
  location: "Shelf 1", cerType: "", cerNo: "", pcs: 1, weightCt: "0.5", priceUnit: "PER_PCS" as const, unitPrice: price, discount: { type: "NONE" as const, value: "0" }, itemNote: "", photoIds: [],
});

/** An auto-approved (approval OFF) Purchase of `prices.length` manual lines in `currency`; grand total = Σ prices. */
function purchaseInput(vendor: Vendor, prices: string[], options: { currency?: string; rate?: string | null; ref?: string } = {}) {
  return {
    docDate: "2026-11-20", dueDate: "2026-12-20", currency: options.currency ?? HOME, exchangeRate: options.rate ?? null, ref: options.ref ?? "", documentNote: "",
    discount: { type: "NONE" as const, value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
    vendorId: vendor.id, addressId: vendor.addressId, lines: prices.map(line),
  } as never;
}

async function approvedPurchase(vendor: Vendor, prices: string[], options: { currency?: string; rate?: string | null; ref?: string } = {}): Promise<Purchase> {
  await setApproval(prisma, "purchase", false);
  try {
    const saved = await purchase.create(ACTOR, purchaseInput(vendor, prices, options));
    return { id: saved.id, docNo: saved.docNo, version: saved.version };
  } finally {
    await setApproval(prisma, "purchase", true);
  }
}

/** A Purchase taken through the real ADR-0050 flow (approval ON) to a non-listed status. */
async function flowPurchase(vendor: Vendor, status: "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "REJECTED"): Promise<Purchase> {
  await setApproval(prisma, "purchase", true);
  const saved = await purchase.create(ACTOR, purchaseInput(vendor, ["100.00"]));
  if (status === "DRAFT") return { id: saved.id, docNo: saved.docNo, version: saved.version };
  const sent = await purchase.submit(actor, saved.id, saved.version);
  if (status === "REVISION_REQUESTED") await purchase.requestRevision(approverActor, saved.id, sent.version, "fix");
  if (status === "REJECTED") await purchase.reject(approverActor, saved.id, sent.version, "no");
  return { id: saved.id, docNo: saved.docNo, version: sent.version };
}

/** Shifts a Purchase's doc / due dates relative to Bangkok today (days; negative = past). */
async function dates(id: string, docOffset: number, dueOffset: number) {
  await prisma.$executeRaw`UPDATE "partner"."purchase" SET "doc_date" = ${asOf}::date + ${docOffset}::int, "due_date" = ${asOf}::date + ${dueOffset}::int WHERE "id" = ${id}::uuid`;
}

const dayOf = (offset: number) => {
  const date = new Date(`${asOf}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};

const payableInput = (vendor: Vendor, lines: [string, string][], remark = "") => {
  const total = lines.reduce((sum, [, amount]) => sum + Math.round(Number(amount) * 100), 0);
  return payableSchemas.createPayableSchema.parse({
    docDate: asOf, vendorId: vendor.id, ref: "", documentNote: "",
    lines: lines.map(([purchaseId, paidAmount]) => ({ purchaseId, paidAmount, remark })),
    payments: [{ method: "CASH", amount: (total / 100).toFixed(2) }],
  });
};

/** A payable left in PENDING_APPROVAL (approval ON). */
async function pendingPayable(vendor: Vendor, lines: [string, string][], remark = "") {
  await setApproval(prisma, "payable", true);
  const saved = await payable.create(ACTOR, payableInput(vendor, lines, remark));
  const sent = await payable.submit(actor, saved.id, saved.version);
  return { id: saved.id, docNo: saved.docNo, version: sent.version };
}

/** An APPROVED payable (approval OFF: saved straight to APPROVED). */
async function approvedPayable(vendor: Vendor, lines: [string, string][], remark = "") {
  await setApproval(prisma, "payable", false);
  try {
    const saved = await payable.create(ACTOR, payableInput(vendor, lines, remark));
    return { id: saved.id, docNo: saved.docNo };
  } finally {
    await setApproval(prisma, "payable", true);
  }
}

const rows = (vendorList: Vendor[], patch: Record<string, unknown> = {}) => report.rows(schemas.osPayableRowsSchema.parse({ vendorIds: vendorList.map((vendor) => vendor.id), pageSize: 50, ...patch }));
const rowOf = async (vendorList: Vendor[], id: string, patch: Record<string, unknown> = {}) => (await rows(vendorList, patch)).items.find((item) => item.purchaseId === id);

describe.runIf(canRun)("IT-OP os-payable on PostgreSQL", () => {
  let vendorA: Vendor;
  let vendorB: Vendor;
  let vendorC: Vendor;

  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = await import("../../src/database/prisma-client"));
    (prisma as unknown as { $on(event: "query", listener: (event: { query: string }) => void): void }).$on("query", (event) => { if (counting) queries.push(event.query); });
    await (await import("../partner-shared/locations")).ensureTestLocations(prisma);
    service = await import("../../src/os-payable/os-payable.service");
    schemas = await import("../../src/os-payable/os-payable.schemas");
    payableSchemas = await import("../../src/payable/payable.schemas");
    report = new service.OsPayableService({ guard: new (await import("../../src/common/report-guard")).ReportGuard() });
    payable = new (await import("../../src/payable/payable.service")).PayableService();
    purchase = new (await import("../../src/purchase/purchase.service")).PurchaseService();
    const [{ today }] = await prisma.$queryRaw<{ today: string }[]>`SELECT to_char((now() AT TIME ZONE 'Asia/Bangkok')::date, 'YYYY-MM-DD') AS "today"`;
    asOf = today;
    const profile = await prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } });
    if (profile) HOME = profile.currencyCode.trim();
    FOREIGN = HOME === "USD" ? "EUR" : "USD";
    for (const code of [HOME, FOREIGN]) {
      if (!(await prisma.currency.findUnique({ where: { code } }))) {
        await prisma.currency.create({ data: { code, name: code, createdBy: ACTOR, updatedBy: ACTOR } });
        created.currencies.push(code);
      }
    }
    if (!profile) {
      await prisma.companyProfile.create({ data: {
        id: 1, name: "OP IT Co.", contactName: "It", phoneCountry: "TH", phoneE164: "+6621234567", email: "op-it@example.test",
        address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: HOME, updatedBy: ACTOR,
      } });
      created.profile = true;
    }
    if (!(await prisma.documentSetup.findUnique({ where: { transactionKey: "payable" } }))) {
      await prisma.documentSetup.create({ data: {
        transactionKey: "payable", name: "Payable", code: "PY", startFrom: 1, updatedBy: ACTOR,
        rows: { create: [{ id: randomUUID(), effectiveDate: new Date("2026-01-01T00:00:00Z"), prefix: "OPGMS", separator: "", startNo: 1 }] },
      } });
      created.payableSetup = true;
    }
    vendorA = await vendorFixture("OP IT Alpha");
    vendorB = await vendorFixture("OP IT Bravo");
    vendorC = await vendorFixture("OP IT Charlie");
  });

  afterAll(async () => {
    if (!prisma) return;
    const ids = vendors.map((vendor) => vendor.id);
    await prisma.payable.deleteMany({ where: { vendorId: { in: ids } } });
    await prisma.notificationEvent.deleteMany({ where: { actorUserId: { in: [ACTOR, APPROVER] } } });
    await prisma.purchase.deleteMany({ where: { vendorId: { in: ids } } });
    await prisma.vendor.deleteMany({ where: { id: { in: ids } } });
    if (created.payableSetup && (await prisma.payable.count()) === 0) await prisma.documentSetup.deleteMany({ where: { transactionKey: "payable" } });
    if (created.profile) await prisma.companyProfile.deleteMany({ where: { id: 1 } });
    if (created.currencies.length > 0) await prisma.currency.deleteMany({ where: { code: { in: created.currencies } } });
    await setApproval(prisma, "payable", true);
    await setApproval(prisma, "purchase", true);
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  const listIndexes = (client: { $queryRaw: PrismaClient["$queryRaw"] }) => client.$queryRaw<{ name: string }[]>`SELECT indexname AS "name" FROM pg_indexes WHERE schemaname = 'partner' AND tablename = 'purchase' ORDER BY 1`;

  /** Applies a rollback file inside a transaction that is rolled back; returns the purchase indexes before / inside / after. */
  async function tryRollback(file: string) {
    const down = readFileSync(resolve(__dirname, `../../prisma/rollback/${file}`), "utf8");
    const before = (await listIndexes(prisma)).map((row) => row.name);
    let inside: string[] = [];
    const rollback = new Error("rollback");
    await expect(prisma.$transaction(async (tx) => {
      for (const statement of down.split(";").map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
      inside = (await listIndexes(tx)).map((row) => row.name);
      throw rollback;
    })).rejects.toBe(rollback);
    return { before, inside, after: (await listIndexes(prisma)).map((row) => row.name) };
  }

  it("IT-OP-B12 migration: purchase_os_payable_idx has the exact predicate; the rollback drops only it", async () => {
    const [index] = await prisma.$queryRaw<{ def: string }[]>`SELECT pg_get_indexdef('"partner"."purchase_os_payable_idx"'::regclass) AS "def"`;
    expect(index.def).toBe(`CREATE INDEX purchase_os_payable_idx ON partner.purchase USING btree (doc_date DESC, id DESC) WHERE (((status)::text = 'APPROVED'::text) AND (deleted_at IS NULL) AND (paid_amount < grand_total))`);
    const { before, inside, after } = await tryRollback("20261203100000_os_payable.down.sql");
    expect(before).toContain("purchase_os_payable_idx");
    expect(inside).toEqual(before.filter((name) => name !== "purchase_os_payable_idx"));
    expect(after).toEqual(before);
  });

  it("PF-OP-08 migration 20261207100000_os_payable_due: purchase_os_payable_due_idx has the exact predicate; the rollback drops only it", async () => {
    const [index] = await prisma.$queryRaw<{ def: string }[]>`SELECT pg_get_indexdef('"partner"."purchase_os_payable_due_idx"'::regclass) AS "def"`;
    expect(index.def).toBe(`CREATE INDEX purchase_os_payable_due_idx ON partner.purchase USING btree (due_date, id) WHERE (((status)::text = 'APPROVED'::text) AND (deleted_at IS NULL))`);
    const [applied] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "partner"."_prisma_migrations" WHERE "migration_name" = '20261207100000_os_payable_due' AND "finished_at" IS NOT NULL`;
    expect(applied.n).toBe(1);
    const { before, inside, after } = await tryRollback("20261207100000_os_payable_due.down.sql");
    expect(before).toEqual(expect.arrayContaining(["purchase_os_payable_due_idx", "purchase_os_payable_idx"]));
    expect(inside).toEqual(before.filter((name) => name !== "purchase_os_payable_due_idx"));
    expect(after).toEqual(before);
  });

  it("IT-OP-B01 row set: APPROVED unpaid / partial / pending-only listed; settled, DRAFT, PENDING, REVISION, REJECTED and deleted absent", async () => {
    const unpaid = await approvedPurchase(vendorA, ["100.00"]);
    const partial = await approvedPurchase(vendorA, ["100.00"]);
    const pendingOnly = await approvedPurchase(vendorA, ["100.00"]);
    const settled = await approvedPurchase(vendorA, ["100.00"]);
    await approvedPayable(vendorA, [[partial.id, "40.00"], [settled.id, "100.00"]]);
    await pendingPayable(vendorA, [[pendingOnly.id, "100.00"]]);
    const hidden: string[] = [];
    for (const status of ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "REJECTED"] as const) hidden.push((await flowPurchase(vendorA, status)).id);
    const deleted = await approvedPurchase(vendorA, ["100.00"]);
    await purchase.delete(ACTOR, deleted.id, deleted.version);
    hidden.push(deleted.id);
    const statuses = await prisma.purchase.findMany({ where: { id: { in: hidden } }, select: { status: true, deletedAt: true } });
    expect(statuses.map((row) => (row.deletedAt ? "DELETED" : row.status)).sort()).toEqual(["DELETED", "DRAFT", "PENDING_APPROVAL", "REJECTED", "REVISION_REQUESTED"]);

    const ids = (await rows([vendorA])).items.map((item) => item.purchaseId);
    expect(ids).toEqual(expect.arrayContaining([unpaid.id, partial.id, pendingOnly.id]));
    for (const id of [settled.id, ...hidden]) expect(ids).not.toContain(id);
    expect(await rowOf([vendorA], pendingOnly.id)).toMatchObject({ pendingDoc: "100.00", balanceDoc: "100.00", paidDoc: "0.00" });
  });

  it("IT-OP-B02 amounts: THB and foreign (rate 35); pending does not reduce balance; approve moves it to paid; reject clears pending; full approval removes the row", async () => {
    const thb = await approvedPurchase(vendorB, ["1000.00"]);
    const usd = await approvedPurchase(vendorB, ["1000.00"], { currency: FOREIGN, rate: "35" });
    expect(await rowOf([vendorB], usd.id)).toMatchObject({
      currency: FOREIGN, rate: "35.000000", amountDoc: "1000.00", paidDoc: "0.00", pendingDoc: "0.00", balanceDoc: "1000.00",
      amount: "35000.00", paid: "0.00", pending: "0.00", balance: "35000.00", payableCount: 0,
    });
    await approvedPayable(vendorB, [[usd.id, "14000.00"]]);
    const pending = await pendingPayable(vendorB, [[usd.id, "3500.00"], [thb.id, "250.00"]]);
    expect(await rowOf([vendorB], usd.id)).toMatchObject({ paidDoc: "400.00", pendingDoc: "100.00", balanceDoc: "600.00", amount: "35000.00", paid: "14000.00", pending: "3500.00", balance: "21000.00", payableCount: 2 });
    expect(await rowOf([vendorB], thb.id)).toMatchObject({ rate: "1.000000", amount: "1000.00", pending: "250.00", balance: "1000.00", paid: "0.00" });

    await payable.approve(APPROVER, pending.id, pending.version);
    expect(await rowOf([vendorB], usd.id)).toMatchObject({ paidDoc: "500.00", pendingDoc: "0.00", balance: "17500.00", paid: "17500.00" });
    expect(await rowOf([vendorB], thb.id)).toMatchObject({ paid: "250.00", balance: "750.00", pending: "0.00" });

    const rejected = await pendingPayable(vendorB, [[thb.id, "100.00"]]);
    expect(await rowOf([vendorB], thb.id)).toMatchObject({ pending: "100.00", balance: "750.00" });
    await payable.reject(approverActor, rejected.id, rejected.version, "no");
    expect(await rowOf([vendorB], thb.id)).toMatchObject({ pending: "0.00", balance: "750.00" });

    const full = await pendingPayable(vendorB, [[thb.id, "750.00"]]);
    await payable.approve(APPROVER, full.id, full.version);
    expect(await rowOf([vendorB], thb.id)).toBeUndefined();
    const page = await rows([vendorB]);
    const sum = (key: "amount" | "paid" | "pending" | "balance") => page.items.reduce((total, item) => total + Number(item[key] ?? 0), 0).toFixed(2);
    expect(page.summary.totals).toEqual({ amount: sum("amount"), paid: sum("paid"), pending: sum("pending"), balance: sum("balance") });
    expect(page.items.every((item) => Number(item.amount) - Number(item.paid) === Number(item.balance))).toBe(true);
  });

  it("IT-OP-B03 no rate: company values null, excluded from totals, counted; NULLS LAST on amount both ways; no profile → companyCurrency null and NULL-rate rows at rate 1", async () => {
    const noRate = await approvedPurchase(vendorC, ["10.00"], { currency: FOREIGN, rate: "30" });
    await prisma.$executeRaw`UPDATE "partner"."purchase" SET "exchange_rate" = NULL WHERE "id" = ${noRate.id}::uuid`;
    const home = await approvedPurchase(vendorC, ["20.00"]);
    const page = await rows([vendorC]);
    expect(page.items.find((item) => item.purchaseId === noRate.id)).toMatchObject({ rate: null, amount: null, paid: null, pending: null, balance: null, amountDoc: "10.00" });
    expect(page.summary.excludedNoRate).toBe(1);
    expect(page.summary.totals.amount).toBe(page.items.filter((item) => item.amount !== null).reduce((sum, item) => sum + Number(item.amount), 0).toFixed(2));
    for (const dir of ["asc", "desc"]) {
      const ordered = (await rows([vendorC], { sort: "amount", dir })).items;
      expect(ordered.at(-1)!.purchaseId).toBe(noRate.id);
    }
    expect(page.summary.companyCurrency).toBe(HOME);

    // No company profile row: run the same statement in a transaction that deletes the profile and rolls back.
    const rollback = new Error("rollback");
    let result: ReturnType<typeof service.mapOsPayablePage> | undefined;
    await expect(prisma.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM "partner"."company_profile" WHERE "id" = 1`;
      await tx.$executeRaw`UPDATE "partner"."purchase" SET "currency_code" = ${FOREIGN} WHERE "id" = ${home.id}::uuid`;
      const params = schemas.osPayableRowsSchema.parse({ vendorIds: [vendorC.id], pageSize: 50 });
      result = service.mapOsPayablePage(await tx.$queryRaw(service.osPayableRowsSql(params)), params);
      throw rollback;
    })).rejects.toBe(rollback);
    expect(result!.summary.companyCurrency).toBeNull();
    expect(result!.items.find((item) => item.purchaseId === home.id)).toMatchObject({ rate: "1.000000", amount: "20.00" });
    expect(result!.items.find((item) => item.purchaseId === noRate.id)).toMatchObject({ rate: "1.000000", amount: "10.00" });
    expect((await prisma.companyProfile.findUnique({ where: { id: 1 } }))).not.toBeNull();
  });

  it("IT-OP-B04 status in Asia/Bangkok: today OPEN 0, yesterday OVERDUE 1, +7 in dueIn7Days, +8 not; counts ignore the status filter", async () => {
    const vendor = await vendorFixture("OP IT Status");
    const today = await approvedPurchase(vendor, ["10.00"]);
    const yesterday = await approvedPurchase(vendor, ["20.00"]);
    const in7 = await approvedPurchase(vendor, ["30.00"]);
    const in8 = await approvedPurchase(vendor, ["40.00"]);
    await dates(today.id, -10, 0);
    await dates(yesterday.id, -10, -1);
    await dates(in7.id, -10, 7);
    await dates(in8.id, -10, 8);
    const all = await rows([vendor]);
    expect(all.summary.asOf).toBe(asOf);
    expect(all.items.find((item) => item.purchaseId === today.id)).toMatchObject({ overdueDays: 0, status: "OPEN", dueDate: asOf });
    expect(all.items.find((item) => item.purchaseId === yesterday.id)).toMatchObject({ overdueDays: 1, status: "OVERDUE" });
    expect(all.items.find((item) => item.purchaseId === in8.id)).toMatchObject({ overdueDays: -8, status: "OPEN" });
    expect(all.summary.counts).toEqual({ all: 4, notSettled: 4, overdue: 1, open: 3, dueIn7Days: 2, settled: 0 });
    const due7 = await rows([vendor], { status: "dueIn7Days" });
    expect(due7.items.map((item) => item.purchaseId).sort()).toEqual([today.id, in7.id].sort());
    expect(due7.total).toBe(2);
    expect(due7.summary.counts).toEqual(all.summary.counts);
    expect(due7.summary.totals.amount).toBe("40.00");
    const overdue = await rows([vendor], { status: "overdue" });
    expect(overdue).toMatchObject({ total: 1, summary: { totals: { amount: "20.00", balance: "20.00" } } });
    expect((await rows([vendor], { status: "open" })).total).toBe(3);
  });

  it("IT-OP-B05 filters: q on doc no / ref / vendor code / name / line stone code with % and _ escaped; vendorIds; inclusive due-date range (rev 2)", async () => {
    const vendor = await vendorFixture("OP IT Filter_50%");
    const byRef = await approvedPurchase(vendor, ["10.00"], { ref: "REF-OP-XYZ" });
    const byStone = await approvedPurchase(vendor, ["10.00", "10.00"]);
    await prisma.$executeRaw`UPDATE "partner"."purchase_line" SET "stone_code_snapshot" = 'OPSTONE-77' WHERE "purchase_id" = ${byStone.id}::uuid AND "position" = 2`;
    await dates(byRef.id, -5, 10);
    await dates(byStone.id, -3, 12);
    const ids = async (patch: Record<string, unknown>) => (await rows([vendor], patch)).items.map((item) => item.purchaseId).sort();
    expect(await ids({ q: "ref-op-xyz" })).toEqual([byRef.id]);
    expect(await ids({ q: "opstone-77" })).toEqual([byStone.id]);
    expect(await ids({ q: byStone.docNo })).toEqual([byStone.id]);
    expect(await ids({ q: vendor.code.toLowerCase() })).toEqual([byRef.id, byStone.id].sort());
    expect(await ids({ q: "Filter_50%" })).toEqual([byRef.id, byStone.id].sort());
    expect(await ids({ q: "Filter_5_%" })).toEqual([]);
    expect(await ids({ q: "OP IT Filter%" })).toEqual([]);
    expect(await ids({ dueFrom: dayOf(10), dueTo: dayOf(10) })).toEqual([byRef.id]);
    expect(await ids({ dueFrom: dayOf(11), dueTo: dayOf(12) })).toEqual([byStone.id]);
    expect(await ids({ dueFrom: dayOf(10), dueTo: dayOf(12) })).toEqual([byRef.id, byStone.id].sort());
    expect(await ids({ dueFrom: dayOf(-5), dueTo: dayOf(-3) })).toEqual([]); // doc dates no longer filter
    expect(await ids({ q: "ref-op-xyz", dueFrom: dayOf(11), dueTo: dayOf(12) })).toEqual([]);
    const two = await rows([vendor, vendorA]);
    expect(new Set(two.items.map((item) => item.vendorId))).toEqual(new Set([vendor.id, vendorA.id]));
  });

  it("IT-OP-B06 sorts / paging: every key both ways with a stable tie-break; summary identical on every page; past the end → [] with summary", async () => {
    const vendor = await vendorFixture("OP IT Sort");
    for (let index = 0; index < 12; index += 1) {
      const saved = await approvedPurchase(vendor, [String(10 + (index % 4))], index % 3 === 0 ? { currency: FOREIGN, rate: "2" } : {});
      await dates(saved.id, -(index % 5), index % 6);
    }
    const keyOf: Record<string, (item: Awaited<ReturnType<typeof rows>>["items"][number]) => string | number | null> = {
      dueDate: (item) => item.dueDate, docNo: (item) => item.docNo, docDate: (item) => item.docDate, vendor: (item) => item.vendorName,
      amount: (item) => item.amount === null ? null : Number(item.amount), paid: (item) => item.paid === null ? null : Number(item.paid), balance: (item) => item.balance === null ? null : Number(item.balance),
    };
    const base = await rows([vendor], { pageSize: 50 });
    expect(base.total).toBe(12);
    for (const sort of schemas.OS_PAYABLE_SORTS) {
      for (const dir of ["asc", "desc"] as const) {
        const full = (await rows([vendor], { sort, dir, pageSize: 50 })).items;
        const sign = dir === "asc" ? 1 : -1;
        for (let index = 1; index < full.length; index += 1) {
          const [a, b] = [full[index - 1], full[index]];
          const [ka, kb] = [keyOf[sort](a), keyOf[sort](b)];
          if (ka !== kb && sort !== "docNo") {
            expect(ka === null ? false : kb === null ? true : (ka < kb ? -1 : 1) * sign === -1).toBe(true);
          } else {
            expect((a.docNo < b.docNo ? -1 : a.docNo > b.docNo ? 1 : (a.purchaseId < b.purchaseId ? -1 : 1)) * sign).toBe(-1);
          }
        }
        const pages = [];
        for (let page = 1; page <= 2; page += 1) pages.push(await rows([vendor], { sort, dir, page, pageSize: 10 }));
        expect(pages.flatMap((page) => page.items).map((item) => item.purchaseId)).toEqual(full.map((item) => item.purchaseId));
        expect(pages[1].summary).toEqual(pages[0].summary);
        expect(pages[0].total).toBe(12);
      }
    }
    const past = await rows([vendor], { page: 5, pageSize: 10 });
    expect(past).toMatchObject({ items: [], total: 12, page: 5, pageSize: 10 });
    expect(past.summary).toEqual(base.summary);
  });

  it("IT-OP-B07 row extras: lineCount; first stone code by lowest position; distinct extras; payableCount counts APPROVED / PENDING / REVISION only", async () => {
    const vendor = await vendorFixture("OP IT Extras");
    const pu = await approvedPurchase(vendor, ["100.00", "100.00", "100.00", "100.00"]);
    const codes = ["", "RB-2", "RB-1", "RB-2"];
    for (const [index, code] of codes.entries()) {
      await prisma.$executeRaw`UPDATE "partner"."purchase_line" SET "stone_code_snapshot" = ${code} WHERE "purchase_id" = ${pu.id}::uuid AND "position" = ${index + 1}`;
    }
    await approvedPayable(vendor, [[pu.id, "10.00"]]);
    await pendingPayable(vendor, [[pu.id, "10.00"]]);
    const revision = await pendingPayable(vendor, [[pu.id, "10.00"]]);
    await payable.requestRevision(approverActor, revision.id, revision.version, "fix");
    const rejected = await pendingPayable(vendor, [[pu.id, "10.00"]]);
    await payable.reject(approverActor, rejected.id, rejected.version, "no");
    await setApproval(prisma, "payable", true);
    await payable.create(ACTOR, payableInput(vendor, [[pu.id, "10.00"]])); // DRAFT
    const gone = await approvedPayable(vendor, [[pu.id, "10.00"]]);
    await prisma.$executeRaw`UPDATE "partner"."payable" SET "deleted_at" = now(), "deleted_by" = ${ACTOR} WHERE "id" = ${gone.id}::uuid`;
    expect(await rowOf([vendor], pu.id)).toMatchObject({ lineCount: 4, firstStoneCode: "RB-2", extraStoneCodes: 1, payableCount: 3 });
    const plain = await approvedPurchase(vendor, ["1.00"]);
    expect(await rowOf([vendor], plain.id)).toMatchObject({ lineCount: 1, firstStoneCode: "", extraStoneCodes: 0, payableCount: 0 });
  });

  it("IT-OP-B08 payables: request order, live statuses, doc order, typed amounts and remark; > 100 truncated; unknown / DRAFT / deleted omitted; settled still answered", async () => {
    const vendor = await vendorFixture("OP IT History");
    const first = await approvedPurchase(vendor, ["1000.00"], { currency: FOREIGN, rate: "35" });
    const second = await approvedPurchase(vendor, ["200.00"]);
    const settledPu = await approvedPurchase(vendor, ["50.00"]);
    const draftPu = await flowPurchase(vendor, "DRAFT");
    const deletedPu = await approvedPurchase(vendor, ["50.00"]);
    await purchase.delete(ACTOR, deletedPu.id, deletedPu.version);
    const a1 = await approvedPayable(vendor, [[first.id, "3500.00"]], "first part");
    const p1 = await pendingPayable(vendor, [[first.id, "350.00"], [second.id, "20.00"]], "pending one");
    const s1 = await approvedPayable(vendor, [[settledPu.id, "50.00"]]);
    const history = await report.payables(schemas.osPayablePayablesSchema.parse({ purchaseIds: [second.id, randomUUID(), first.id, draftPu.id, deletedPu.id, settledPu.id] }));
    expect(history.items.map((item) => item.purchaseId)).toEqual([second.id, first.id, settledPu.id]);
    expect(history.items[1]).toEqual({ purchaseId: first.id, truncated: false, payables: [
      { payableId: a1.id, docNo: a1.docNo, docDate: asOf, status: "APPROVED", paidAmount: "3500.00", paidAmountDoc: "100.00", remark: "first part" },
      { payableId: p1.id, docNo: p1.docNo, docDate: asOf, status: "PENDING_APPROVAL", paidAmount: "350.00", paidAmountDoc: "10.00", remark: "pending one" },
    ] });
    expect(history.items[0].payables.map((item) => item.payableId)).toEqual([p1.id]);
    expect(history.items[2].payables.map((item) => item.payableId)).toEqual([s1.id]);

    const many = await approvedPurchase(vendor, ["1000.00"]);
    await setApproval(prisma, "payable", false);
    try {
      for (let index = 0; index < 101; index += 1) await payable.create(ACTOR, payableInput(vendor, [[many.id, "1.00"]]));
    } finally {
      await setApproval(prisma, "payable", true);
    }
    const truncated = await report.payables({ purchaseIds: [many.id] });
    expect(truncated.items[0]).toMatchObject({ purchaseId: many.id, truncated: true });
    expect(truncated.items[0].payables).toHaveLength(100);
    const docNos = truncated.items[0].payables.map((item) => item.docNo);
    expect(docNos).toEqual([...docNos].sort());
  }, 60_000);

  it("IT-OP-B09 options: vendors with listed Purchases only, latest snapshot name, name order; companyCurrency from the profile", async () => {
    const listed = await vendorFixture("OP IT Options Listed");
    const unlisted = await vendorFixture("OP IT Options Settled");
    const older = await approvedPurchase(listed, ["10.00"]);
    const newer = await approvedPurchase(listed, ["10.00"]);
    await dates(older.id, -20, 0);
    await dates(newer.id, -1, 0);
    await prisma.$executeRaw`UPDATE "partner"."purchase" SET "vendor_name_snapshot" = 'OP IT Options Renamed' WHERE "id" = ${newer.id}::uuid`;
    const paid = await approvedPurchase(unlisted, ["10.00"]);
    await approvedPayable(unlisted, [[paid.id, "10.00"]]);
    const options = await report.options();
    expect(options.companyCurrency).toBe(HOME);
    expect(options.vendors.find((vendor) => vendor.id === listed.id)).toEqual({ id: listed.id, code: listed.code, name: "OP IT Options Renamed" });
    expect(options.vendors.find((vendor) => vendor.id === unlisted.id)).toBeUndefined();
    const names = options.vendors.map((vendor) => vendor.name);
    expect(options.vendors.length).toBeLessThanOrEqual(service.OS_PAYABLE_OPTIONS_MAX);
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });

  it("IT-OP-B10 statement budget (N+1): rows = set_config + 1 for 1 or many parent rows, any page size / filter; payables = 2 for 25 ids; options = 2", async () => {
    const all = vendors;
    const one = await counted(() => rows([vendorC], { pageSize: 10 }));
    const many = await counted(() => rows(all, { pageSize: 50 }));
    const filtered = await counted(() => rows(all, { q: "OP", status: "overdue", sort: "balance", dir: "desc", dueFrom: dayOf(-30), dueTo: asOf, pageSize: 25 }));
    const ranged = await counted(() => rows(all, { status: "all", dueFrom: dayOf(-30), dueTo: dayOf(60), pageSize: 50 }));
    const settledOnly = await counted(() => rows(all, { status: "settled", dueFrom: dayOf(-30), dueTo: dayOf(60), pageSize: 10 }));
    expect(many.result.items.length).toBeGreaterThan(10);
    expect(ranged.result.items.length).toBeGreaterThan(10);
    for (const run of [one, many, filtered, ranged, settledOnly]) {
      expect(run.count).toBe(2);
      expect(run.statements[0]).toContain("set_config");
    }
    const ids = many.result.items.slice(0, 25).map((item) => item.purchaseId);
    expect(ids).toHaveLength(25);
    expect((await counted(() => report.payables({ purchaseIds: ids }))).count).toBe(2);
    expect((await counted(() => report.payables({ purchaseIds: ids.slice(0, 1) }))).count).toBe(2);
    expect((await counted(() => report.options())).count).toBe(2);
    expect((await counted(() => report.options({ dueFrom: dayOf(-30), dueTo: dayOf(60) }))).count).toBe(2);
  });

  describe("revision 2: due-date range and settled Purchases in range", () => {
    let vendorR: Vendor;
    let vendorS: Vendor;
    const fx = {} as Record<"openIn" | "settledIn" | "partialLo" | "atHi" | "overdueBefore" | "after" | "draftIn" | "rejectedIn" | "deletedIn" | "zeroIn" | "settledOut" | "onlySettled", Purchase>;
    const lo = () => dayOf(-2);
    const hi = () => dayOf(10);

    beforeAll(async () => {
      vendorR = await vendorFixture("OP IT Range");
      vendorS = await vendorFixture("OP IT Range Settled Only");
      fx.openIn = await approvedPurchase(vendorR, ["100.00"]);
      fx.settledIn = await approvedPurchase(vendorR, ["1000.00"], { currency: FOREIGN, rate: "35" });
      fx.partialLo = await approvedPurchase(vendorR, ["300.00"]);
      fx.atHi = await approvedPurchase(vendorR, ["400.00"]);
      fx.overdueBefore = await approvedPurchase(vendorR, ["500.00"]);
      fx.after = await approvedPurchase(vendorR, ["600.00"]);
      fx.draftIn = await flowPurchase(vendorR, "DRAFT");
      fx.rejectedIn = await flowPurchase(vendorR, "REJECTED");
      fx.deletedIn = await approvedPurchase(vendorR, ["700.00"]);
      fx.zeroIn = await approvedPurchase(vendorR, ["800.00"]);
      fx.settledOut = await approvedPurchase(vendorR, ["900.00"]);
      fx.onlySettled = await approvedPurchase(vendorS, ["50.00"]);
      await dates(fx.openIn.id, -10, 5);
      await dates(fx.settledIn.id, -10, 5);
      await dates(fx.partialLo.id, -10, -2);
      await dates(fx.atHi.id, -10, 10);
      await dates(fx.overdueBefore.id, -10, -3);
      await dates(fx.after.id, -10, 11);
      await dates(fx.draftIn.id, -10, 3);
      await dates(fx.rejectedIn.id, -10, 3);
      await dates(fx.deletedIn.id, -10, 3);
      await dates(fx.zeroIn.id, -10, 3);
      await dates(fx.settledOut.id, -10, 20);
      await dates(fx.onlySettled.id, -10, 4);
      await purchase.delete(ACTOR, fx.deletedIn.id, fx.deletedIn.version);
      await prisma.$executeRaw`UPDATE "partner"."purchase" SET "grand_total" = 0 WHERE "id" = ${fx.zeroIn.id}::uuid`;
      await approvedPayable(vendorR, [[fx.settledIn.id, "35000.00"], [fx.partialLo.id, "100.00"], [fx.settledOut.id, "900.00"]]);
      await pendingPayable(vendorR, [[fx.openIn.id, "40.00"]]);
      await approvedPayable(vendorS, [[fx.onlySettled.id, "50.00"]]);
    }, 60_000);

    const ids = async (patch: Record<string, unknown>, list = () => [vendorR]) => (await rows(list(), patch)).items.map((item) => item.purchaseId).sort();
    const inRange = () => [fx.openIn.id, fx.settledIn.id, fx.partialLo.id, fx.atHi.id].sort();

    it("IT-OP-B13 no range = revision 1 results: the open set only, settled Purchases absent; status all = notSettled", async () => {
      const plain = await rows([vendorR]);
      const notSettled = await rows([vendorR], { status: "notSettled" });
      expect(plain.items).toEqual(notSettled.items);
      expect(plain.summary).toEqual(notSettled.summary);
      expect(plain.items.map((item) => item.purchaseId).sort()).toEqual([fx.openIn.id, fx.partialLo.id, fx.atHi.id, fx.overdueBefore.id, fx.after.id].sort());
      expect(plain.items.some((item) => item.status === "SETTLED")).toBe(false);
      expect(plain.summary.counts).toMatchObject({ all: 5, notSettled: 5, settled: 0 });
      expect((await rows([vendorR], { status: "settled" })).total).toBe(0);
    });

    it("IT-OP-B14 range: open and settled Purchases due inside listed (inclusive bounds); before / after / draft / rejected / deleted / zero-total absent", async () => {
      expect(await ids({ dueFrom: lo(), dueTo: hi() })).toEqual(inRange());
      expect(await ids({ dueFrom: dayOf(-2), dueTo: dayOf(-2) })).toEqual([fx.partialLo.id]);
      expect(await ids({ dueFrom: dayOf(10), dueTo: dayOf(10) })).toEqual([fx.atHi.id]);
      expect(await ids({ dueFrom: dayOf(-1), dueTo: dayOf(9) })).toEqual([fx.openIn.id, fx.settledIn.id].sort());
      expect(await ids({ dueFrom: dayOf(15), dueTo: dayOf(25) })).toEqual([fx.settledOut.id]);
      const page = await rows([vendorR], { dueFrom: lo(), dueTo: hi() });
      expect(page.items.find((item) => item.purchaseId === fx.settledIn.id)).toMatchObject({
        status: "SETTLED", overdueDays: -5, currency: FOREIGN, rate: "35.000000",
        amountDoc: "1000.00", paidDoc: "1000.00", pendingDoc: "0.00", balanceDoc: "0.00",
        amount: "35000.00", paid: "35000.00", pending: "0.00", balance: "0.00", payableCount: 1,
      });
      expect(page.items.find((item) => item.purchaseId === fx.partialLo.id)).toMatchObject({ status: "OVERDUE", overdueDays: 2, balance: "200.00", paid: "100.00" });
      expect(page.items.find((item) => item.purchaseId === fx.openIn.id)).toMatchObject({ status: "OPEN", pending: "40.00", balance: "100.00" });
      expect(page.items.every((item) => Math.round(Number(item.amount) * 100) - Math.round(Number(item.paid) * 100) === Math.round(Number(item.balance) * 100))).toBe(true);
    });

    it("IT-OP-B15 status filters vs SETTLED; counts ignore status; totals honour it (paid includes settled) = sums over all pages", async () => {
      const range = { dueFrom: lo(), dueTo: hi() };
      const all = await rows([vendorR], range);
      expect(all.summary.counts).toEqual({ all: 4, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 1, settled: 1 });
      expect(all.total).toBe(4);
      expect(await ids({ ...range, status: "settled" })).toEqual([fx.settledIn.id]);
      expect(await ids({ ...range, status: "notSettled" })).toEqual([fx.openIn.id, fx.partialLo.id, fx.atHi.id].sort());
      expect(await ids({ ...range, status: "overdue" })).toEqual([fx.partialLo.id]);
      expect(await ids({ ...range, status: "open" })).toEqual([fx.openIn.id, fx.atHi.id].sort());
      expect(await ids({ ...range, status: "dueIn7Days" })).toEqual([fx.openIn.id]); // settledIn is due in 5 days too but SETTLED
      for (const status of schemas.OS_PAYABLE_STATUSES) {
        const filtered = await rows([vendorR], { ...range, status });
        expect(filtered.summary.counts).toEqual(all.summary.counts);
      }
      expect(all.summary.totals).toEqual({ amount: "35800.00", paid: "35100.00", pending: "40.00", balance: "700.00" });
      const settled = await rows([vendorR], { ...range, status: "settled" });
      expect(settled.summary.totals).toEqual({ amount: "35000.00", paid: "35000.00", pending: "0.00", balance: "0.00" });
      const pages = [];
      for (let page = 1; page <= 2; page += 1) pages.push(await rows([vendorR], { ...range, page, pageSize: 10, sort: "balance", dir: "desc" }));
      const items = pages.flatMap((page) => page.items);
      const sum = (key: "amount" | "paid" | "pending" | "balance") => items.reduce((total, item) => total + Math.round(Number(item[key] ?? 0) * 100), 0) / 100;
      expect(items).toHaveLength(4);
      expect(pages[1].summary).toEqual(pages[0].summary);
      expect((["amount", "paid", "pending", "balance"] as const).map((key) => sum(key).toFixed(2))).toEqual([all.summary.totals.amount, all.summary.totals.paid, all.summary.totals.pending, all.summary.totals.balance]);
    });

    it("IT-OP-B16 options with a range include a vendor with only a settled Purchase in range; payables answers a settled Purchase", async () => {
      const plain = await report.options();
      expect(plain.vendors.find((vendor) => vendor.id === vendorS.id)).toBeUndefined();
      expect(plain.vendors.find((vendor) => vendor.id === vendorR.id)).toBeDefined();
      const ranged = await report.options(schemas.osPayableOptionsSchema.parse({ dueFrom: lo(), dueTo: hi() }));
      expect(ranged.vendors.find((vendor) => vendor.id === vendorS.id)).toEqual({ id: vendorS.id, code: vendorS.code, name: vendorS.name });
      expect(ranged.vendors.find((vendor) => vendor.id === vendorR.id)).toBeDefined();
      expect(ranged.companyCurrency).toBe(HOME);
      const names = ranged.vendors.map((vendor) => vendor.name);
      expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
      const outside = await report.options(schemas.osPayableOptionsSchema.parse({ dueFrom: dayOf(30), dueTo: dayOf(40) }));
      expect(outside.vendors.find((vendor) => vendor.id === vendorS.id)).toBeUndefined();
      expect((await ids({ dueFrom: lo(), dueTo: hi() }, () => [vendorS]))).toEqual([fx.onlySettled.id]);
      const history = await report.payables({ purchaseIds: [fx.settledIn.id, fx.onlySettled.id] });
      expect(history.items.map((item) => [item.purchaseId, item.payables.length, item.payables[0]?.status])).toEqual([[fx.settledIn.id, 1, "APPROVED"], [fx.onlySettled.id, 1, "APPROVED"]]);
    });
  });

  it("IT-OP-B11 read only: the report transaction rejects writes; a concurrent Payable-style counter update is not blocked", async () => {
    const { ReportGuard, runReport, OS_PAYABLE_CODES } = await import("../../src/common/report-guard");
    const guard = new ReportGuard();
    const pu = await approvedPurchase(vendorC, ["10.00"]);
    const write = await failure(runReport(guard, { codes: OS_PAYABLE_CODES, noJit: true }, (tx) => tx.$executeRaw`UPDATE "partner"."purchase" SET "ref" = 'x' WHERE "id" = ${pu.id}::uuid`));
    expect(String((write as Error).message ?? write)).toMatch(/read-only|25006/);
    const params = schemas.osPayableRowsSchema.parse({ vendorIds: [vendorC.id] });
    const started = Date.now();
    await runReport(guard, { codes: OS_PAYABLE_CODES, noJit: true }, async (tx) => {
      await tx.$queryRaw(service.osPayableRowsSql(params));
      await prisma.$transaction(async (writer) => {
        await writer.$queryRaw`SELECT "id" FROM "partner"."purchase" WHERE "id" = ${pu.id}::uuid FOR UPDATE`;
        await writer.$executeRaw`UPDATE "partner"."purchase" SET "payable_reserved_amount" = "payable_reserved_amount" WHERE "id" = ${pu.id}::uuid`;
      }, { timeout: 2_000, maxWait: 1_000 });
    });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(guard.inFlight).toBe(0);
  });

  it("timeout: a statement over the limit → 503 OS_PAYABLE_TIMEOUT { limitSeconds }", async () => {
    const { ReportGuard, runReport, OS_PAYABLE_CODES } = await import("../../src/common/report-guard");
    const result = await failure(runReport(new ReportGuard(), { codes: OS_PAYABLE_CODES, noJit: true, statementTimeoutMs: 200 }, (tx) => tx.$queryRaw`SELECT pg_sleep(1)`));
    expect(result).toEqual({ status: 503, code: "OS_PAYABLE_TIMEOUT", details: { limitSeconds: 0.2 } });
  });
});
