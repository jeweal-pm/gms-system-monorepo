import { randomUUID } from "node:crypto";
import { PassThrough } from "node:stream";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setApproval } from "../partner-shared/approval";

/**
 * IT-PA-B01…B09, B11…B14 (payable SA rev 2 / ADR-0061, owner 2026-12-01) against real PostgreSQL: counters and the
 * CHECK, the settle rule with a foreign rate, approval ON / OFF flows and every counter transition, the concurrent
 * submit race, references, the invariant queries after every scenario, the Purchase "used" guard, slips, lists and the
 * picker with query budgets (N+1 review), numbering and the approval framework (Approve Center, notifications).
 *
 * Opt-in like the other DB integrations: runs only with `PARTNER_TEST_DATABASE_URL` pointing at a disposable `f1_system`
 * database on 127.0.0.1 with a port other than 5432, migrated with `prisma migrate deploy`. Rows are scoped to vendors
 * created here and removed in `afterAll`.
 */

const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const ACTOR = `pa-it-${randomUUID().slice(0, 8)}`;
const APPROVER = `${ACTOR}-approver`;
const actor = { id: ACTOR, name: "IT Maker" };
const approverActor = { id: APPROVER, name: "IT Approver" };
/** company-bank-accounts SA-CBA-07: the company account every BANK_TRANSFER here refers to (removed in afterAll). */
const BANK_ACCOUNT = randomUUID();

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
type PayableSvc = InstanceType<typeof import("../../src/payable/payable.service").PayableService>;
type PurchaseSvc = InstanceType<typeof import("../../src/purchase/purchase.service").PurchaseService>;
type PayableInput = import("../../src/payable/payable.schemas").PayableInput;
type Vendor = { id: string; addressId: string };
type Purchase = { id: string; docNo: string; version: number };

let prisma: PrismaClient;
let payable: PayableSvc;
let purchase: PurchaseSvc;
let schemas: typeof import("../../src/payable/payable.schemas");
let approvalService: InstanceType<typeof import("../../src/approval/approval.service").ApprovalService>;
let settingService: InstanceType<typeof import("../../src/approval-setting/approval-setting.service").ApprovalSettingService>;
let slips: typeof import("../../src/payable/payable-slip.public.controller");
let HOME = "THB";
let FOREIGN = "USD";
const vendors: Vendor[] = [];
const created = { currencies: [] as string[], profile: false, payableSetup: false, purchaseSetup: false };
const queries: string[] = [];
let counting = false;

async function counted<T>(run: () => Promise<T>): Promise<{ result: T; count: number }> {
  queries.length = 0;
  counting = true;
  try {
    const result = await run();
    return { result, count: queries.filter((sql) => !/^\s*(BEGIN|COMMIT|ROLLBACK|SET TRANSACTION)/i.test(sql)).length };
  } finally {
    counting = false;
  }
}

async function failure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    if (error instanceof HttpException) {
      const body = error.getResponse() as { error: { code: string; fieldErrors?: { path: string; code: string; params?: Record<string, string> }[]; details?: Record<string, unknown> } };
      return { status: error.getStatus(), code: body.error.code, fieldErrors: body.error.fieldErrors, details: body.error.details };
    }
    throw error;
  }
  throw new Error("expected a failure");
}

async function vendorFixture(name: string): Promise<Vendor> {
  const id = randomUUID();
  const addressId = randomUUID();
  const code = `PAIT${vendors.length}${ACTOR.slice(-4)}`;
  await prisma.vendor.create({ data: {
    id, name, nameKey: name.toLowerCase(), code: code.toUpperCase(), codeKey: code.toLowerCase(),
    currencyCode: HOME, firstName: "It", email: "pa-it@example.test", createdBy: ACTOR, updatedBy: ACTOR,
    addresses: { create: [{ id: addressId, position: 1, name: `${name} Co.`, address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true }] },
  } });
  const vendor = { id, addressId };
  vendors.push(vendor);
  return vendor;
}

const purchaseInput = (vendor: Vendor, amount: string, currency: string, exchangeRate: string | null, ref = "") => ({
  docDate: "2026-11-20", dueDate: "2026-12-20", currency, exchangeRate, ref, documentNote: "",
  discount: { type: "NONE" as const, value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
  vendorId: vendor.id, addressId: vendor.addressId,
  lines: [{
    source: "MANUAL" as const, stoneCodeId: null, stoneCode: "", stone: "Emerald", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "PA-1",
    location: "Shelf 1", cerType: "", cerNo: "", pcs: 1, weightCt: "0.5", priceUnit: "PER_PCS" as const, unitPrice: amount, discount: { type: "NONE" as const, value: "0" }, itemNote: "", photoIds: [],
  }],
}) as never;

/** An auto-approved (approval OFF) Purchase of one manual line = `amount` in `currency`. */
async function approvedPurchase(vendor: Vendor, amount: string, currency = HOME, exchangeRate: string | null = null, ref = ""): Promise<Purchase> {
  await setApproval(prisma, "purchase", false);
  try {
    const saved = await purchase.create(ACTOR, purchaseInput(vendor, amount, currency, exchangeRate, ref));
    return { id: saved.id, docNo: saved.docNo, version: saved.version };
  } finally {
    await setApproval(prisma, "purchase", true);
  }
}

const counters = async (id: string) => {
  const row = await prisma.purchase.findUniqueOrThrow({ where: { id }, select: { paidAmount: true, payableReservedAmount: true, grandTotal: true } });
  return { paid: row.paidAmount.toFixed(2), reserved: row.payableReservedAmount.toFixed(2) };
};

const input = (vendor: Vendor, lines: [string, string][], payments?: PayableInput["payments"], patch: Partial<PayableInput> = {}): PayableInput => {
  const total = lines.reduce((sum, [, amount]) => sum + Math.round(Number(amount) * 100), 0);
  return schemas.createPayableSchema.parse({
    docDate: "2026-12-01", vendorId: vendor.id, ref: "", documentNote: "",
    lines: lines.map(([purchaseId, paidAmount]) => ({ purchaseId, paidAmount, remark: "" })),
    payments: payments ?? [{ method: "CASH", amount: (total / 100).toFixed(2) }],
    ...patch,
  });
};

/** IT-PA-B08: per purchase, paid = Σ doc of live APPROVED payable lines; reserved = Σ doc of live PENDING / REVISION lines. */
async function assertInvariants() {
  const rows = await prisma.$queryRaw<{ id: string; paid: string; reserved: string; paidSum: string; reservedSum: string; grand: string }[]>`
    SELECT p."id"::text AS "id", p."paid_amount"::text AS "paid", p."payable_reserved_amount"::text AS "reserved", p."grand_total"::text AS "grand",
      COALESCE((SELECT sum(l."paid_amount_doc") FROM "partner"."payable_line" l JOIN "partner"."payable" h ON h."id" = l."payable_id"
        WHERE l."purchase_id" = p."id" AND h."deleted_at" IS NULL AND h."status" = 'APPROVED'), 0)::numeric(18, 2)::text AS "paidSum",
      COALESCE((SELECT sum(l."paid_amount_doc") FROM "partner"."payable_line" l JOIN "partner"."payable" h ON h."id" = l."payable_id"
        WHERE l."purchase_id" = p."id" AND h."deleted_at" IS NULL AND h."status" IN ('PENDING_APPROVAL', 'REVISION_REQUESTED')), 0)::numeric(18, 2)::text AS "reservedSum"
    FROM "partner"."purchase" p WHERE p."vendor_id" = ANY(${vendors.map((vendor) => vendor.id)}::uuid[])`;
  for (const row of rows) {
    expect({ id: row.id, paid: row.paid, reserved: row.reserved }).toEqual({ id: row.id, paid: row.paidSum, reserved: row.reservedSum });
    expect(Number(row.paid) + Number(row.reserved)).toBeLessThanOrEqual(Number(row.grand));
  }
}

const picker = (vendor: Vendor, patch: Partial<import("../../src/payable/payable.schemas").PayableOutstandingInput> = {}) =>
  payable.outstanding(schemas.payableOutstandingSchema.parse({ vendorId: vendor.id, ...patch }));

describe.runIf(canRun)("IT-PA payable on PostgreSQL", () => {
  let vendorA: Vendor;
  let vendorB: Vendor;

  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = await import("../../src/database/prisma-client"));
    (prisma as unknown as { $on(event: "query", listener: (event: { query: string }) => void): void }).$on("query", (event) => { if (counting) queries.push(event.query); });
    await (await import("../partner-shared/locations")).ensureTestLocations(prisma);
    const { PayableService } = await import("../../src/payable/payable.service");
    const { PurchaseService } = await import("../../src/purchase/purchase.service");
    const { ApprovalService } = await import("../../src/approval/approval.service");
    const { ApprovalSettingService } = await import("../../src/approval-setting/approval-setting.service");
    schemas = await import("../../src/payable/payable.schemas");
    slips = await import("../../src/payable/payable-slip.public.controller");
    payable = new PayableService();
    purchase = new PurchaseService();
    approvalService = new ApprovalService();
    settingService = new ApprovalSettingService();
    const profile = await prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } });
    if (profile) HOME = profile.currencyCode;
    FOREIGN = HOME === "USD" ? "EUR" : "USD";
    for (const code of [HOME, FOREIGN]) {
      if (!(await prisma.currency.findUnique({ where: { code } }))) {
        await prisma.currency.create({ data: { code, name: code, createdBy: ACTOR, updatedBy: ACTOR } });
        created.currencies.push(code);
      }
    }
    if (!profile) {
      await prisma.companyProfile.create({ data: {
        id: 1, name: "PA IT Co.", contactName: "It", phoneCountry: "TH", phoneE164: "+6621234567", email: "pa-it@example.test",
        address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: HOME, updatedBy: ACTOR,
      } });
      created.profile = true;
    }
    await prisma.companyBankAccount.create({ data: { id: BANK_ACCOUNT, position: 20, bankName: "Kasikornbank", accountDetails: "PA IT 001-1", createdBy: ACTOR, updatedBy: ACTOR } });
    if (!(await prisma.documentSetup.findUnique({ where: { transactionKey: "payable" } }))) {
      await prisma.documentSetup.create({ data: {
        transactionKey: "payable", name: "Payable", code: "PY", startFrom: 1, updatedBy: ACTOR,
        rows: { create: [{ id: randomUUID(), effectiveDate: new Date("2026-01-01T00:00:00Z"), prefix: "PAGMS", separator: "", startNo: 2609001 }] },
      } });
      created.payableSetup = true;
    }
    vendorA = await vendorFixture("PA IT Vendor A");
    vendorB = await vendorFixture("PA IT Vendor B");
    await setApproval(prisma, "payable", true);
  });

  afterAll(async () => {
    if (!prisma) return;
    const ids = vendors.map((vendor) => vendor.id);
    await prisma.payable.deleteMany({ where: { vendorId: { in: ids } } });
    await prisma.notificationEvent.deleteMany({ where: { documentType: "payable", actorUserId: { in: [ACTOR, APPROVER] } } });
    await prisma.storedFile.deleteMany({ where: { sourceType: "payable.slip", createdBy: ACTOR } });
    await prisma.purchase.deleteMany({ where: { vendorId: { in: ids } } });
    await prisma.vendor.deleteMany({ where: { id: { in: ids } } });
    await prisma.companyBankAccount.deleteMany({ where: { id: BANK_ACCOUNT } });
    if (created.payableSetup && (await prisma.payable.count()) === 0) await prisma.documentSetup.deleteMany({ where: { transactionKey: "payable" } });
    if (created.profile) await prisma.companyProfile.deleteMany({ where: { id: 1 } });
    if (created.currencies.length > 0) await prisma.currency.deleteMany({ where: { code: { in: created.currencies } } });
    await setApproval(prisma, "payable", true);
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("IT-PA-B13 numbering: Document Setup PAGMS + 2609001 → PAGMS2609001, then PAGMS2609002; the row is used", async () => {
    const pu = await approvedPurchase(vendorA, "100.00");
    const before = await prisma.payable.count();
    const { docNo: preview } = await payable.nextNumber("2026-12-01");
    const first = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    const second = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    if (created.payableSetup && before === 0) {
      expect(preview).toBe("PAGMS2609001");
      expect([first.docNo, second.docNo]).toEqual(["PAGMS2609001", "PAGMS2609002"]);
    }
    expect(first).toEqual({ id: first.id, docNo: first.docNo, version: 1, status: "DRAFT", grandTotal: "10.00" });
    const { DocumentSetupService } = await import("../../src/document-setup/document-setup.service");
    const setup = await new DocumentSetupService().get("payable");
    expect(setup.setup!.rows.every((row: { used: boolean }) => row.used)).toBe(true);
    for (const saved of [first, second]) await payable.delete(ACTOR, saved.id, 1);
    // Deleted payables keep their numbers: the next one is not a reuse.
    const third = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    expect(third.docNo).not.toBe(second.docNo);
    await payable.delete(ACTOR, third.id, 1);
    await assertInvariants();
  });

  it("IT-PA-B03 migration: counters default 0; the CHECK refuses over-payment and negatives; approval setting seeded ON", async () => {
    const pu = await approvedPurchase(vendorA, "500.00");
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "0.00" });
    const { isCheckViolation } = await import("../../src/purchase/purchase.errors");
    for (const statement of [
      `UPDATE "partner"."purchase" SET paid_amount = 400, payable_reserved_amount = 101 WHERE id = '${pu.id}'`,
      `UPDATE "partner"."purchase" SET paid_amount = -1 WHERE id = '${pu.id}'`,
      `UPDATE "partner"."purchase" SET payable_reserved_amount = -0.01 WHERE id = '${pu.id}'`,
    ]) {
      let caught: unknown;
      try { await prisma.$executeRawUnsafe(statement); } catch (error) { caught = error; }
      expect(isCheckViolation(caught)).toBe(true);
    }
    expect(await prisma.approvalSetting.findUnique({ where: { type: "payable" } })).toMatchObject({ type: "payable" });
    const list = await settingService.list({ withCounts: true });
    expect(list.items.map((item) => item.type)).toHaveLength(9);
    expect(list.items.at(-1)).toMatchObject({ type: "payable", available: true });
  });

  it("IT-PA-B01 approval OFF: partial THB + exact foreign settle → paid_amount; fully paid PU leaves the picker; partial stays", async () => {
    await setApproval(prisma, "payable", false);
    try {
      const thb = await approvedPurchase(vendorB, "1000.00", HOME, null, "REF-THB");
      const usd = await approvedPurchase(vendorB, "1000.00", FOREIGN, "35.123456", "REF-USD");
      const rows = (await picker(vendorB)).items;
      expect(rows.find((row) => row.purchaseId === usd.id)).toMatchObject({ currency: FOREIGN, rate: "35.123456", grandTotalDoc: "1000.00", outstandingDoc: "1000.00", grandTotal: "35123.46", outstanding: "35123.46" });
      expect(rows.find((row) => row.purchaseId === thb.id)).toMatchObject({ rate: "1.000000", outstanding: "1000.00" });
      const saved = await payable.create(ACTOR, input(vendorB, [[thb.id, "400.00"], [usd.id, "35123.46"]], [
        { method: "BANK_TRANSFER", amount: "30000.00", bankAccountId: BANK_ACCOUNT, paidAt: "2026-12-01T10:00:00+07:00", slipFileId: null },
        { method: "CASH", amount: "5523.46" },
      ]));
      expect(saved).toMatchObject({ status: "APPROVED", grandTotal: "35523.46" });
      expect(await counters(thb.id)).toEqual({ paid: "400.00", reserved: "0.00" });
      expect(await counters(usd.id)).toEqual({ paid: "1000.00", reserved: "0.00" });
      const after = (await picker(vendorB)).items;
      expect(after.find((row) => row.purchaseId === usd.id)).toBeUndefined();
      expect(after.find((row) => row.purchaseId === thb.id)).toMatchObject({ outstandingDoc: "600.00", outstanding: "600.00" });
      const detail = await payable.get(saved.id);
      expect(detail.flow).toMatchObject({ status: "APPROVED", autoApproved: true, usedBy: null });
      expect(detail.lines.map((line) => [line.paidAmount, line.paidAmountDoc, line.purchase.rate])).toEqual([["400.00", "400.00", "1.000000"], ["35123.46", "1000.00", "35.123456"]]);
      // Own holding added back: this payable may raise the THB line to the full 1,000.00.
      expect(detail.lines[0].purchase.outstandingNow).toBe("1000.00");
      expect(detail.payments[0]).toMatchObject({ method: "BANK_TRANSFER", bankName: "Kasikornbank", bankAccountId: BANK_ACCOUNT, bankAccountDetails: "PA IT 001-1", paidAt: "2026-12-01T03:00:00.000Z", slip: null });
      await assertInvariants();
    } finally {
      await setApproval(prisma, "payable", true);
    }
  });

  it("IT-PA-B02 approval ON: drafts over-commit freely; first submit reserves, second → EXCEEDS; concurrent submits → exactly one", async () => {
    const pu = await approvedPurchase(vendorA, "1000.00");
    const a = await payable.create(ACTOR, input(vendorA, [[pu.id, "700.00"]]));
    const b = await payable.create(ACTOR, input(vendorA, [[pu.id, "600.00"]]));
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "0.00" });
    await payable.submit(actor, a.id, 1);
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "700.00" });
    expect(await failure(payable.submit(actor, b.id, 1))).toMatchObject({
      status: 409, code: "PAYABLE_EXCEEDS_OUTSTANDING", fieldErrors: [{ path: "lines.0.paidAmount", code: "exceeds_outstanding", params: { outstanding: "300.00" } }],
    });

    const race = await approvedPurchase(vendorA, "1000.00");
    const x = await payable.create(ACTOR, input(vendorA, [[race.id, "600.00"]]));
    const y = await payable.create(ACTOR, input(vendorA, [[race.id, "600.00"]]));
    const results = await Promise.allSettled([payable.submit(actor, x.id, 1), payable.submit(actor, y.id, 1)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(await failure(Promise.reject(rejected.reason))).toMatchObject({ code: "PAYABLE_EXCEEDS_OUTSTANDING" });
    expect(await counters(race.id)).toEqual({ paid: "0.00", reserved: "600.00" });
    await assertInvariants();
  });

  it("IT-PA-B04 transitions: revise keeps; edit in REVISION re-applies; resubmit no delta; approve moves; reject / delete release; status guards", async () => {
    const pu = await approvedPurchase(vendorA, "1000.00");
    const saved = await payable.create(ACTOR, input(vendorA, [[pu.id, "500.00"]]));
    let version = (await payable.submit(actor, saved.id, 1)).version;
    expect(await failure(payable.update(ACTOR, saved.id, version, input(vendorA, [[pu.id, "1.00"]])))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });
    expect(await failure(payable.delete(ACTOR, saved.id, version))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });
    version = (await payable.requestRevision(approverActor, saved.id, version, "lower it")).version;
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "500.00" });
    // Raise is guarded with the own reservation added back (≤ 1,000), lower releases.
    expect(await failure(payable.update(ACTOR, saved.id, version, input(vendorA, [[pu.id, "1000.01"]])))).toMatchObject({ code: "PAYABLE_EXCEEDS_OUTSTANDING" });
    version = (await payable.update(ACTOR, saved.id, version, input(vendorA, [[pu.id, "900.00"]]))).version;
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "900.00" });
    version = (await payable.update(ACTOR, saved.id, version, input(vendorA, [[pu.id, "300.00"]]))).version;
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "300.00" });
    version = (await payable.submit(actor, saved.id, version)).version;
    expect(await counters(pu.id)).toEqual({ paid: "0.00", reserved: "300.00" });
    expect(await failure(payable.requestRevision(approverActor, saved.id, version, "again"))).toMatchObject({ code: "PAYABLE_REVISE_LIMIT" });
    await payable.approve(APPROVER, saved.id, version);
    version += 1;
    expect(await counters(pu.id)).toEqual({ paid: "300.00", reserved: "0.00" });
    expect(await failure(payable.update(ACTOR, saved.id, version, input(vendorA, [[pu.id, "1.00"]])))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });
    expect(await failure(payable.delete(ACTOR, saved.id, version))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });

    const rejected = await payable.create(ACTOR, input(vendorA, [[pu.id, "200.00"]]));
    const sent = await payable.submit(actor, rejected.id, 1);
    expect(await counters(pu.id)).toEqual({ paid: "300.00", reserved: "200.00" });
    await payable.reject(approverActor, rejected.id, sent.version, "no");
    expect(await counters(pu.id)).toEqual({ paid: "300.00", reserved: "0.00" });
    expect(await failure(payable.update(ACTOR, rejected.id, sent.version + 1, input(vendorA, [[pu.id, "1.00"]])))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });

    const revised = await payable.create(ACTOR, input(vendorA, [[pu.id, "100.00"]]));
    const revisedSent = await payable.submit(actor, revised.id, 1);
    const back = await payable.requestRevision(approverActor, revised.id, revisedSent.version, "check");
    expect(await counters(pu.id)).toEqual({ paid: "300.00", reserved: "100.00" });
    await payable.delete(ACTOR, revised.id, back.version);
    expect(await counters(pu.id)).toEqual({ paid: "300.00", reserved: "0.00" });

    await setApproval(prisma, "payable", false);
    try {
      const draftWhileOff = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
      expect(draftWhileOff.status).toBe("APPROVED");
      expect(await failure(payable.submit(actor, draftWhileOff.id, 1))).toMatchObject({ code: "PAYABLE_STATUS_INVALID" });
    } finally {
      await setApproval(prisma, "payable", true);
    }
    const draft = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    await setApproval(prisma, "payable", false);
    try {
      expect(await failure(payable.submit(actor, draft.id, 1))).toMatchObject({ code: "PAYABLE_APPROVAL_OFF" });
    } finally {
      await setApproval(prisma, "payable", true);
    }
    await assertInvariants();
  });

  it("IT-PA-B05 approval OFF edits move paid_amount by exact deltas; picker with payableId; deleted refuses writes", async () => {
    await setApproval(prisma, "payable", false);
    try {
      const vendor = await vendorFixture("PA IT Vendor C");
      const [p1, p2, p3] = [await approvedPurchase(vendor, "1000.00"), await approvedPurchase(vendor, "1000.00"), await approvedPurchase(vendor, "500.00")];
      const saved = await payable.create(ACTOR, input(vendor, [[p1.id, "1000.00"], [p2.id, "200.00"]]));
      expect([await counters(p1.id), await counters(p2.id)]).toEqual([{ paid: "1000.00", reserved: "0.00" }, { paid: "200.00", reserved: "0.00" }]);
      // p1 is fully paid: it leaves the plain picker but is listed for this payable with its full editable outstanding.
      expect((await picker(vendor)).items.map((row) => row.purchaseId)).not.toContain(p1.id);
      const own = (await picker(vendor, { payableId: saved.id })).items.find((row) => row.purchaseId === p1.id);
      expect(own).toMatchObject({ outstandingDoc: "1000.00", outstanding: "1000.00" });
      // Lower p1, raise p2, add p3.
      const updated = await payable.update(ACTOR, saved.id, 1, input(vendor, [[p1.id, "400.00"], [p2.id, "900.00"], [p3.id, "50.00"]]));
      expect(updated).toMatchObject({ version: 2, status: "APPROVED", grandTotal: "1350.00" });
      expect([await counters(p1.id), await counters(p2.id), await counters(p3.id)].map((row) => row.paid)).toEqual(["400.00", "900.00", "50.00"]);
      // Remove p2.
      await payable.update(ACTOR, saved.id, 2, input(vendor, [[p1.id, "400.00"], [p3.id, "50.00"]]));
      expect((await counters(p2.id)).paid).toBe("0.00");
      await payable.delete(ACTOR, saved.id, 3);
      expect([await counters(p1.id), await counters(p3.id)].map((row) => row.paid)).toEqual(["0.00", "0.00"]);
      expect(await failure(payable.update(ACTOR, saved.id, 4, input(vendor, [[p1.id, "1.00"]])))).toMatchObject({ code: "PAYABLE_DELETED" });
      expect(await failure(payable.delete(ACTOR, saved.id, 4))).toMatchObject({ code: "PAYABLE_DELETED" });
      const deletedView = await payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id, deleted: true }));
      expect(deletedView.items.map((item) => item.id)).toEqual([saved.id]);
      await assertInvariants();
    } finally {
      await setApproval(prisma, "payable", true);
    }
  });

  it("IT-PA-B06 stale version → PAYABLE_CHANGED; missing → PAYABLE_NOT_FOUND", async () => {
    const pu = await approvedPurchase(vendorA, "100.00");
    const saved = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    await payable.update(ACTOR, saved.id, 1, input(vendorA, [[pu.id, "20.00"]]));
    expect(await failure(payable.update(ACTOR, saved.id, 1, input(vendorA, [[pu.id, "30.00"]])))).toMatchObject({ status: 409, code: "PAYABLE_CHANGED" });
    expect(await failure(payable.submit(actor, saved.id, 1))).toMatchObject({ code: "PAYABLE_CHANGED" });
    expect(await failure(payable.get(randomUUID()))).toMatchObject({ status: 404, code: "PAYABLE_NOT_FOUND" });
    expect(await failure(payable.approve(APPROVER, randomUUID(), 1))).toMatchObject({ code: "PAYABLE_NOT_FOUND" });
  });

  it("IT-PA-B07 references: draft / other-vendor / deleted PU, foreign PU without a rate, unknown or linked slip", async () => {
    const draftPurchase = await purchase.create(ACTOR, purchaseInput(vendorA, "100.00", HOME, null));
    const other = await approvedPurchase(vendorB, "100.00");
    const ok = await approvedPurchase(vendorA, "100.00");
    const gone = await approvedPurchase(vendorA, "100.00");
    await setApproval(prisma, "purchase", false);
    try { await purchase.delete(ACTOR, gone.id, gone.version); } finally { await setApproval(prisma, "purchase", true); }
    const noRate = await approvedPurchase(vendorA, "100.00", FOREIGN, "30");
    await prisma.$executeRaw`UPDATE "partner"."purchase" SET "exchange_rate" = NULL WHERE "id" = ${noRate.id}::uuid`;
    expect((await picker(vendorA)).items.map((row) => row.purchaseId)).not.toContain(noRate.id);
    expect(await failure(payable.create(ACTOR, input(vendorA, [[draftPurchase.id, "1.00"], [other.id, "1.00"], [gone.id, "1.00"], [noRate.id, "1.00"], [ok.id, "1.00"]])))).toEqual({
      status: 422, code: "PAYABLE_REFERENCE_INVALID", details: undefined, fieldErrors: [
        { path: "lines.0.purchaseId", code: "invalid_reference" }, { path: "lines.1.purchaseId", code: "invalid_reference" },
        { path: "lines.2.purchaseId", code: "invalid_reference" }, { path: "lines.3.purchaseId", code: "rate_missing" },
      ],
    });
    const slip = (fileId: string) => [{ method: "BANK_TRANSFER" as const, amount: "1.00", bankAccountId: BANK_ACCOUNT, paidAt: "2026-12-01T10:00:00Z", slipFileId: fileId }];
    expect(await failure(payable.create(ACTOR, input(vendorA, [[ok.id, "1.00"]], slip(randomUUID()))))).toMatchObject({
      code: "PAYABLE_REFERENCE_INVALID", fieldErrors: [{ path: "payments.0.slipFileId", code: "invalid_reference" }],
    });
    const uploaded = await uploadPng();
    const first = await payable.create(ACTOR, input(vendorA, [[ok.id, "1.00"]], slip(uploaded)));
    expect(await failure(payable.create(ACTOR, input(vendorA, [[ok.id, "1.00"]], slip(uploaded))))).toMatchObject({ fieldErrors: [{ path: "payments.0.slipFileId", code: "invalid_reference" }] });
    // The same payable may keep its own slip on edit.
    await payable.update(ACTOR, first.id, 1, input(vendorA, [[ok.id, "1.00"]], slip(uploaded)));
    expect(await failure(payable.create(ACTOR, input(vendorA, [[randomUUID(), "1.00"]])))).toMatchObject({ code: "PAYABLE_REFERENCE_INVALID" });
    expect(await failure(payable.create(ACTOR, { ...input(vendorA, [[ok.id, "1.00"]]), vendorId: randomUUID() }))).toMatchObject({ fieldErrors: [{ path: "vendorId", code: "invalid_reference" }] });
    await assertInvariants();
  });

  it("IT-PA-B09 Purchase used by a DRAFT payable → PURCHASE_IN_USE {usedBy}; free again after the payable is deleted or rejected", async () => {
    const pu = await approvedPurchase(vendorA, "100.00");
    const draft = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
    await setApproval(prisma, "purchase", false);
    try {
      expect(await failure(purchase.update(ACTOR, pu.id, pu.version, purchaseInput(vendorA, "120.00", HOME, null)))).toMatchObject({ status: 409, code: "PURCHASE_IN_USE", details: { usedBy: draft.docNo } });
      expect(await failure(purchase.delete(ACTOR, pu.id, pu.version))).toMatchObject({ code: "PURCHASE_IN_USE", details: { usedBy: draft.docNo } });
      const detail = await purchase.get(pu.id, { isSuperAdmin: true, grants: [] });
      expect(detail).toMatchObject({ paidAmount: "0.00", payableReservedAmount: "0.00", outstandingAmount: "100.00", status: "APPROVED" });
      await payable.delete(ACTOR, draft.id, 1);
      const updated = await purchase.update(ACTOR, pu.id, pu.version, purchaseInput(vendorA, "120.00", HOME, null));
      // Rejected payables do not use the purchase either.
      const sent = await payable.create(ACTOR, input(vendorA, [[pu.id, "10.00"]]));
      await setApproval(prisma, "purchase", true);
      const pending = await payable.submit(actor, sent.id, 1);
      await payable.reject(approverActor, sent.id, pending.version, "no");
      await setApproval(prisma, "purchase", false);
      await purchase.delete(ACTOR, pu.id, updated.version);
      const list = await purchase.list({ partyId: vendorA.id, limit: 50, deleted: false } as never);
      expect(list.items[0]).toHaveProperty("outstandingAmount");
    } finally {
      await setApproval(prisma, "purchase", true);
    }
    await assertInvariants();
  });

  async function uploadPng(): Promise<string> {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
    const result = await slips.uploadSlip(slipContext(["ADD"]), { headers: { "content-type": "image/png" }, body: png } as never, quietLogger, memoryStore);
    return result.fileId;
  }
  const objects = new Map<string, Buffer>();
  const memoryStore = {
    store: async (data: Buffer, contentType: string) => {
      const key = `payable-slip/it/${randomUUID()}.${contentType === "image/png" ? "png" : "jpg"}`;
      objects.set(key, data);
      return { key, sizeBytes: data.length, sha256: "0".repeat(64) };
    },
    open: async (key: string) => {
      const data = objects.get(key);
      if (!data) return null;
      const stream = new PassThrough();
      stream.end(data);
      return { size: data.length, stream };
    },
  };
  const quietLogger = { log: () => undefined, warn: () => undefined } as never;
  const slipContext = (actions: string[], userId = ACTOR) => ({
    principal: { userId, sessionId: "s", isSuperAdmin: false, grants: actions.map((action) => `payable:${action}`) },
    authorization: "CURRENT" as const, license: "ELIGIBLE" as const, csrfVerified: true,
  });
  async function read(context: ReturnType<typeof slipContext>, id: string) {
    const response = Object.assign(new PassThrough(), { headers: {} as Record<string, string>, statusCode: 0,
      setHeader(name: string, value: string) { this.headers[name] = value; }, status(code: number) { this.statusCode = code; return this; } });
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    await slips.streamSlip(context as never, id, response as never, quietLogger, memoryStore);
    return { status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) };
  }

  it("IT-PA-B11 slips: PNG / JPEG ok; GIF, text, 0 B and > 5 MB refused; read headers; unlinked only by its uploader; approver only while pending", async () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16, 2)]);
    const upload = (type: string, body: Buffer) => slips.uploadSlip(slipContext(["EDIT"]), { headers: { "content-type": type }, body } as never, quietLogger, memoryStore);
    const { fileId } = await upload("image/jpeg", jpeg);
    const stored = await prisma.storedFile.findUniqueOrThrow({ where: { id: fileId } });
    expect(stored).toMatchObject({ kind: "payable-slip", sourceType: "payable.slip", status: "ready", createdBy: ACTOR, contentType: "image/jpeg" });
    for (const [type, body] of [["image/gif", Buffer.from("GIF89a....")], ["image/png", Buffer.from("not a png")], ["image/png", Buffer.alloc(0)], ["image/png", Buffer.alloc(5 * 1024 * 1024 + 1, 0x89)]] as const) {
      expect(await failure(upload(type, body))).toMatchObject({ status: 400, code: "PAYABLE_SLIP_INVALID" });
    }
    await expect(slips.uploadSlip(slipContext(["VIEW"]), { headers: { "content-type": "image/jpeg" }, body: jpeg } as never, quietLogger, memoryStore)).rejects.toMatchObject({ message: "PERMISSION_DENIED" });

    const own = await read(slipContext(["VIEW"]), fileId);
    expect(own.status).toBe(200);
    expect(own.body.equals(jpeg)).toBe(true);
    expect(own.headers).toMatchObject({ "cache-control": "private, max-age=31536000, immutable", "content-type": "image/jpeg", "x-content-type-options": "nosniff", "content-disposition": "inline", "content-security-policy": "default-src 'none'; sandbox" });
    // An unlinked slip is readable only by its uploader.
    expect(await failure(read(slipContext(["VIEW"], `${ACTOR}-other`), fileId))).toMatchObject({ status: 404, code: "PAYABLE_NOT_FOUND" });
    expect(await failure(read(slipContext(["APPROVE"], APPROVER), fileId))).toMatchObject({ status: 403, code: "PERMISSION_DENIED" });

    const pu = await approvedPurchase(vendorA, "100.00");
    const saved = await payable.create(ACTOR, input(vendorA, [[pu.id, "5.00"]], [{ method: "BANK_TRANSFER", amount: "5.00", bankAccountId: BANK_ACCOUNT, paidAt: "2026-12-01T10:00:00Z", slipFileId: fileId }]));
    expect((await read(slipContext(["VIEW"], `${ACTOR}-other`), fileId)).status).toBe(200);
    expect(await failure(read(slipContext(["APPROVE"], APPROVER), fileId))).toMatchObject({ code: "PERMISSION_DENIED" });
    await payable.submit(actor, saved.id, 1);
    expect((await read(slipContext(["APPROVE"], APPROVER), fileId)).status).toBe(200);
    const detail = await payable.get(saved.id);
    expect(detail.payments[0].slip).toEqual({ fileId, contentType: "image/jpeg", sizeBytes: jpeg.length, url: `/api/v1/payable/slips/${fileId}` });
    // A second BANK_TRANSFER is refused by the method rule.
    expect(schemas.createPayableSchema.safeParse({ ...input(vendorA, [[pu.id, "5.00"]]), payments: [
      { method: "BANK_TRANSFER", amount: "2.00", bankAccountId: BANK_ACCOUNT, paidAt: "2026-12-01T10:00:00Z" }, { method: "BANK_TRANSFER", amount: "3.00", bankAccountId: BANK_ACCOUNT, paidAt: "2026-12-01T10:00:00Z" },
    ] }).success).toBe(false);
  });

  it("IT-PA-B12 list, get and picker: keyset order, filters, q escaping, mixed currencies, sorts and query budgets (no per-row query)", async () => {
    const vendor = await vendorFixture("PA IT Vendor D");
    const purchases = [
      await approvedPurchase(vendor, "100.00", HOME, null, "R%1"), await approvedPurchase(vendor, "300.00", HOME, null, "R_2"),
      await approvedPurchase(vendor, "10.00", FOREIGN, "35", "R-3"), await approvedPurchase(vendor, "2.00", FOREIGN, "35", "R-4"),
    ];
    // Picker sorts by the company-currency value: 2 USD = 70, 100, 10 USD = 350, 300.
    const byOutstanding = await picker(vendor, { sort: "outstanding", dir: "asc" });
    expect(byOutstanding.items.map((row) => row.outstanding)).toEqual(["70.00", "100.00", "300.00", "350.00"]);
    expect(byOutstanding.total).toBe(4);
    const pageOne = await picker(vendor, { sort: "grandTotal", dir: "desc", limit: 2 });
    const pageTwo = await picker(vendor, { sort: "grandTotal", dir: "desc", limit: 2, cursor: pageOne.nextCursor });
    expect([...pageOne.items, ...pageTwo.items].map((row) => row.grandTotal)).toEqual(["350.00", "300.00", "100.00", "70.00"]);
    expect(pageTwo.nextCursor).toBeNull();
    expect(await failure(picker(vendor, { sort: "docNo", cursor: pageOne.nextCursor }))).toMatchObject({ code: "VALIDATION_ERROR" });
    expect((await picker(vendor, { q: "R%" })).items.map((row) => row.ref)).toEqual(["R%1"]);
    expect((await picker(vendor, { q: "R_" })).items.map((row) => row.ref)).toEqual(["R_2"]);
    expect((await picker(vendor, { from: "2026-11-21" })).items).toHaveLength(0);

    // Query budgets with 1 row vs 4 rows: constant.
    const one = await counted(() => picker(vendor, { limit: 1 }));
    const four = await counted(() => picker(vendor, { limit: 50 }));
    expect(one.count).toBe(2);
    expect(four.count).toBe(2);

    const small = await payable.create(ACTOR, input(vendor, [[purchases[0].id, "1.00"]]));
    const big = await payable.create(ACTOR, input(vendor, purchases.map((pu) => [pu.id, "35.00"]), undefined, { ref: "BIG" }));
    const getOne = await counted(() => payable.get(small.id));
    const getFour = await counted(() => payable.get(big.id));
    expect(getOne.count).toBeLessThanOrEqual(4);
    expect(getFour.count).toBe(getOne.count);
    expect(getFour.result.lines).toHaveLength(4);
    const list = await counted(() => payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id })));
    expect(list.count).toBe(2);
    expect(list.result.items.map((item) => item.id)).toEqual([big.id, small.id]);
    expect(list.result.items[0]).toMatchObject({ docNo: big.docNo, vendorName: "PA IT Vendor D", currency: HOME, grandTotal: "140.00", lineCount: 4, status: "DRAFT", reviewAction: null, reviewNote: null, deletedAt: null });
    const firstPage = await payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id, limit: 1 }));
    const secondPage = await payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id, limit: 1, cursor: firstPage.nextCursor }));
    expect([firstPage.items[0].id, secondPage.items[0].id]).toEqual([big.id, small.id]);
    expect((await payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id, q: "BIG" }))).items.map((item) => item.id)).toEqual([big.id]);
    expect((await payable.list(schemas.payableListSchema.parse({ vendorId: vendor.id, q: "%" }))).items).toHaveLength(0);

    // Save statements are constant in the line count (no per-line statement).
    const saveOne = await counted(() => payable.update(ACTOR, small.id, 1, input(vendor, [[purchases[0].id, "2.00"]])));
    const saveFour = await counted(() => payable.update(ACTOR, big.id, 1, input(vendor, purchases.map((pu) => [pu.id, "30.00"]))));
    expect(saveFour.count).toBe(saveOne.count);
    console.info(`payable query budgets: picker ${four.count}, list ${list.count}, get ${getFour.count}, update ${saveFour.count}`);
    await assertInvariants();
  });

  it("IT-PA-B14 approval framework: setting OFF refused while waiting; Approve Center lists pending payables; notifications", async () => {
    const pu = await approvedPurchase(vendorA, "100.00", HOME, null, "AC-REF");
    const saved = await payable.create(ACTOR, input(vendorA, [[pu.id, "40.00"]]));
    const sent = await payable.submit(actor, saved.id, 1);
    const setting = await prisma.approvalSetting.findUniqueOrThrow({ where: { type: "payable" } });
    expect(await failure(settingService.update({ userId: ACTOR, userName: null }, { type: "payable", requireApproval: false, expectedVersion: setting.version }))).toMatchObject({ code: "APPROVAL_SETTING_HAS_WAITING" });
    const summary = await approvalService.summary({ isSuperAdmin: true, grants: [] });
    expect(summary.types.map((type) => type.type)).toContain("payable");
    const page = await approvalService.pending({ type: "payable", sort: "submittedAt", dir: "asc", limit: 50, q: pu.docNo });
    expect(page.items.find((row) => row.id === saved.id)).toMatchObject({ type: "payable", docNo: saved.docNo, dueDate: null, totalPcs: 0, totalWeightCt: "0.000", stoneNames: [], lineCount: 1, grandTotal: "40.00", currency: HOME });
    const byQty = await approvalService.pending({ type: "payable", sort: "qty", dir: "desc", limit: 1 });
    expect(byQty.items).toHaveLength(1);
    if (byQty.nextCursor) await approvalService.pending({ type: "payable", sort: "qty", dir: "desc", limit: 1, cursor: byQty.nextCursor });
    await payable.approve(APPROVER, saved.id, sent.version);
    const events = await prisma.notificationEvent.findMany({ where: { documentType: "payable", documentId: saved.id }, orderBy: { createdAt: "asc" }, select: { type: true, docNo: true, summary: true } });
    expect(events.map((event) => event.type)).toEqual(["approval.pending", "document.approved"]);
    expect(events[1]).toMatchObject({ docNo: saved.docNo, summary: { amount: "40.00", currency: HOME } });
    const recipients = await prisma.notificationRecipient.findMany({ where: { event: { documentId: saved.id, type: "document.approved" } }, select: { userId: true } });
    expect(recipients.map((row) => row.userId)).toEqual([ACTOR]);
    await assertInvariants();
  });
});
