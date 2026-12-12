import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { setApproval } from "../partner-shared/approval";

/**
 * company-bank-accounts SA rev 1 testing.md (ADR-0067) against real PostgreSQL: IT-CBA-B01…B07, B09 (migration + rollback),
 * B11 (query budgets / N+1 review). Company Profile list save / get / logo output, printContext unchanged, Payable options
 * and the BANK_TRANSFER id + snapshot rule (active, edited, removed, other removed id, legacy free-text row), and the master
 * internal `receivable/reference` / `receivable/prepare` reads.
 *
 * Opt-in like the other DB integrations: runs only with `PARTNER_TEST_DATABASE_URL` pointing at a disposable `f1_system`
 * database on 127.0.0.1 with a port other than 5432, migrated with `prisma migrate deploy`. The single Company Profile row
 * is created here when missing (and removed afterwards); the bank account rows, vendors and payables made here are removed
 * in `afterAll`, and a pre-existing profile is restored to its original list.
 */

const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const ACTOR = `cba-it-${randomUUID().slice(0, 8)}`;

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
type ProfileSvc = InstanceType<typeof import("../../src/company-profile/company-profile.service").CompanyProfileService>;
type PayableSvc = InstanceType<typeof import("../../src/payable/payable.service").PayableService>;
type PurchaseSvc = InstanceType<typeof import("../../src/purchase/purchase.service").PurchaseService>;
type InternalSvc = InstanceType<typeof import("../../src/inventory-internal/inventory-internal.service").InventoryInternalService>;
type SaveInput = import("../../src/company-profile/company-profile.schemas").SaveCompanyProfileInput;
type Vendor = { id: string; addressId: string };

let prisma: PrismaClient;
let profiles: ProfileSvc;
let payable: PayableSvc;
let purchase: PurchaseSvc;
let internal: InternalSvc;
let profileSchemas: typeof import("../../src/company-profile/company-profile.schemas");
let payableSchemas: typeof import("../../src/payable/payable.schemas");
let HOME = "THB";
let vendor: Vendor;
const created = { profile: false, payableSetup: false, currency: false };
let original: { exists: boolean; accounts: { id: string; deletedAt: Date | null }[] } = { exists: false, accounts: [] };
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
      const body = error.getResponse() as { error: { code: string; fieldErrors?: { path: string; code: string }[] } };
      return { status: error.getStatus(), code: body.error.code, fieldErrors: body.error.fieldErrors };
    }
    throw error;
  }
  throw new Error("expected a failure");
}

const fields = () => ({
  name: "CBA IT Co.", taxId: "", contactName: "It", phone: { country: "TH", e164: "+6621234567" }, email: "cba-it@example.test", website: "",
  address: "1 Test Rd", address2: "", roadStreet: "", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: HOME,
  bankDetails: "Bank: KBank\nAccount: 000-0-00000-0", showBankDetailsOnInvoice: true,
});
const acct = (bankName: string, accountDetails: string, id: string | null = null, showOnInvoice = false) => ({ id, bankName, accountDetails, showOnInvoice });
const parse = (body: Record<string, unknown>): SaveInput => profileSchemas.saveCompanyProfileBodySchema.parse(body);
const version = async () => (await prisma.companyProfile.findUniqueOrThrow({ where: { id: 1 }, select: { version: true } })).version;
const save = async (bankAccounts?: ReturnType<typeof acct>[], expectedVersion?: number | null) =>
  profiles.save(ACTOR, parse({ ...fields(), expectedVersion: expectedVersion === undefined ? await version() : expectedVersion, ...(bankAccounts ? { bankAccounts } : {}) }));

async function vendorFixture(name: string): Promise<Vendor> {
  const id = randomUUID();
  const addressId = randomUUID();
  const code = `CBAIT${ACTOR.slice(-4)}`.toUpperCase();
  await prisma.vendor.create({ data: {
    id, name, nameKey: name.toLowerCase(), code, codeKey: code.toLowerCase(), currencyCode: HOME, firstName: "It", email: "cba-it@example.test", createdBy: ACTOR, updatedBy: ACTOR,
    addresses: { create: [{ id: addressId, position: 1, name: `${name} Co.`, address: "1 Test Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", isDefault: true }] },
  } });
  return { id, addressId };
}

/** An auto-approved (approval OFF) Purchase of one manual line = `amount` in the home currency. */
async function approvedPurchase(amount: string) {
  await setApproval(prisma, "purchase", false);
  try {
    return await purchase.create(ACTOR, {
      docDate: "2026-11-20", dueDate: "2026-12-20", currency: HOME, exchangeRate: null, ref: "", documentNote: "",
      discount: { type: "NONE", value: "0" }, tax: { enabled: false, rate: "7", includeInPrice: false }, serviceCharges: [], labor: null,
      vendorId: vendor.id, addressId: vendor.addressId,
      lines: [{
        source: "MANUAL", stoneCodeId: null, stoneCode: "", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", lot: "CBA-1",
        location: "Shelf 1", cerType: "", cerNo: "", pcs: 1, weightCt: "0.5", priceUnit: "PER_PCS", unitPrice: amount, discount: { type: "NONE", value: "0" }, itemNote: "", photoIds: [],
      }],
    } as never);
  } finally {
    await setApproval(prisma, "purchase", true);
  }
}

const transfer = (purchaseId: string, bankAccountId: string, amount = "10.00") => payableSchemas.createPayableSchema.parse({
  docDate: "2026-12-08", vendorId: vendor.id, ref: "", documentNote: "",
  lines: [{ purchaseId, paidAmount: amount, remark: "" }],
  payments: [{ method: "BANK_TRANSFER", amount, bankAccountId, paidAt: "2026-12-08T10:00:00+07:00", slipFileId: null }],
});

describe.runIf(canRun)("IT-CBA company bank accounts on PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = await import("../../src/database/prisma-client"));
    (prisma as unknown as { $on(event: "query", listener: (event: { query: string }) => void): void }).$on("query", (event) => { if (counting) queries.push(event.query); });
    await (await import("../partner-shared/locations")).ensureTestLocations(prisma);
    profileSchemas = await import("../../src/company-profile/company-profile.schemas");
    payableSchemas = await import("../../src/payable/payable.schemas");
    profiles = new (await import("../../src/company-profile/company-profile.service")).CompanyProfileService();
    payable = new (await import("../../src/payable/payable.service")).PayableService();
    purchase = new (await import("../../src/purchase/purchase.service")).PurchaseService();
    internal = new (await import("../../src/inventory-internal/inventory-internal.service")).InventoryInternalService();
    const profile = await prisma.companyProfile.findUnique({ where: { id: 1 }, select: { currencyCode: true } });
    if (profile) HOME = profile.currencyCode;
    original = { exists: profile !== null, accounts: await prisma.companyBankAccount.findMany({ select: { id: true, deletedAt: true } }) };
    if (!(await prisma.currency.findUnique({ where: { code: HOME } }))) {
      await prisma.currency.create({ data: { code: HOME, name: HOME, createdBy: ACTOR, updatedBy: ACTOR } });
      created.currency = true;
    }
    if (!(await prisma.documentSetup.findUnique({ where: { transactionKey: "payable" } }))) {
      await prisma.documentSetup.create({ data: {
        transactionKey: "payable", name: "Payable", code: "PY", startFrom: 1, updatedBy: ACTOR,
        rows: { create: [{ id: randomUUID(), effectiveDate: new Date("2026-01-01T00:00:00Z"), prefix: "PACBA", separator: "", startNo: 1 }] },
      } });
      created.payableSetup = true;
    }
    await setApproval(prisma, "payable", true);
  });

  afterAll(async () => {
    if (!prisma) return;
    if (vendor) {
      await prisma.payable.deleteMany({ where: { vendorId: vendor.id } });
      await prisma.purchase.deleteMany({ where: { vendorId: vendor.id } });
      await prisma.vendor.deleteMany({ where: { id: vendor.id } });
    }
    const keep = original.accounts.map((row) => row.id);
    await prisma.companyBankAccount.deleteMany({ where: { id: { notIn: keep } } });
    for (const row of original.accounts) await prisma.companyBankAccount.update({ where: { id: row.id }, data: { deletedAt: row.deletedAt, deletedBy: row.deletedAt ? "restored" : null } }).catch(() => undefined);
    if (created.payableSetup && (await prisma.payable.count()) === 0) await prisma.documentSetup.deleteMany({ where: { transactionKey: "payable" } });
    if (created.profile) await prisma.companyProfile.deleteMany({ where: { id: 1 } });
    if (created.currency) await prisma.currency.deleteMany({ where: { code: HOME } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("IT-CBA-B09 migration 20261208090000: table, partial index, CHECKs and FK exist; the CHECKs refuse bad rows; the rollback drops only the new objects", async () => {
    const [index] = await prisma.$queryRaw<{ def: string }[]>`SELECT pg_get_indexdef('"partner"."company_bank_account_active_idx"'::regclass) AS "def"`;
    expect(index.def).toBe("CREATE INDEX company_bank_account_active_idx ON partner.company_bank_account USING btree (company_profile_id, \"position\", id) WHERE (deleted_at IS NULL)");
    const constraints = (await prisma.$queryRaw<{ name: string }[]>`
      SELECT conname AS "name" FROM pg_constraint WHERE conrelid IN ('"partner"."company_bank_account"'::regclass, '"partner"."payable_payment"'::regclass)
        AND contype <> 'n' AND (conname LIKE 'company_bank_account_%' OR conname LIKE 'payable_payment_bank_account%') ORDER BY 1`).map((row) => row.name);
    expect(constraints).toEqual([
      "company_bank_account_deleted_check", "company_bank_account_name_check", "company_bank_account_pkey",
      "company_bank_account_position_check", "company_bank_account_profile_check", "company_bank_account_profile_fkey",
      "payable_payment_bank_account_check", "payable_payment_bank_account_id_fkey",
    ]);
    const [validated] = await prisma.$queryRaw<{ ok: boolean }[]>`SELECT convalidated AS "ok" FROM pg_constraint WHERE conname = 'payable_payment_bank_account_check'`;
    expect(validated.ok).toBe(true);
    const [applied] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "partner"."_prisma_migrations" WHERE "migration_name" = '20261208090000_company_bank_account' AND "finished_at" IS NOT NULL`;
    expect(applied.n).toBe(1);

    const columns = (client: { $queryRaw: PrismaClient["$queryRaw"] }) => client.$queryRaw<{ name: string }[]>`
      SELECT column_name AS "name" FROM information_schema.columns WHERE table_schema = 'partner' AND table_name = 'payable_payment' ORDER BY 1`;
    const tables = (client: { $queryRaw: PrismaClient["$queryRaw"] }) => client.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM information_schema.tables WHERE table_schema = 'partner' AND table_name = 'company_bank_account'`;
    const before = (await columns(prisma)).map((row) => row.name);
    expect(before).toEqual(expect.arrayContaining(["bank_account_id", "bank_account_details", "bank_name"]));
    const down = readFileSync(resolve(__dirname, "../../prisma/rollback/20261210090000_company_bank_account_free_text.down.sql"), "utf8")
      + ";" + readFileSync(resolve(__dirname, "../../prisma/rollback/20261208090000_company_bank_account.down.sql"), "utf8");
    let inside: string[] = [];
    let insideTables = -1;
    const rollback = new Error("rollback");
    await expect(prisma.$transaction(async (tx) => {
      for (const statement of down.split(";").map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean)) await tx.$executeRawUnsafe(statement);
      inside = (await columns(tx)).map((row) => row.name);
      insideTables = (await tables(tx))[0].n;
      throw rollback;
    })).rejects.toBe(rollback);
    expect(inside).toEqual(before.filter((name) => name !== "bank_account_id" && name !== "bank_account_details"));
    expect(insideTables).toBe(0);
    expect((await columns(prisma)).map((row) => row.name)).toEqual(before);
    expect((await tables(prisma))[0].n).toBe(1);
  });

  it("IT-CBA-B02 first create (expectedVersion: null) may carry accounts (all id: null)", async () => {
    if (original.exists) return; // a profile already exists in this database: the create path is covered by UT-CBA-B07
    const { profile } = await profiles.save(ACTOR, parse({ ...fields(), expectedVersion: null, bankAccounts: [acct("Kasikornbank", "Init 1"), acct("Bank of Tokyo", "Acc 77")] }));
    created.profile = true;
    expect(profile).toMatchObject({ version: 1, bankAccounts: [{ position: 1, bankName: "Kasikornbank" }, { position: 2, bankName: "Bank of Tokyo", accountDetails: "Acc 77" }] });
  });

  it("IT-CBA-B01/B02 save the list: order, one version bump, update only changed rows, soft delete, absent = unchanged, [] = all removed", async () => {
    if (!(await prisma.companyProfile.findUnique({ where: { id: 1 } }))) {
      await profiles.save(ACTOR, parse({ ...fields(), expectedVersion: null }));
      created.profile = true;
    }
    const v0 = await version();
    const first = await save([acct("Bangkok Bank", "Acc A"), acct("Siam Commercial Bank", "Acc B", null, true), acct("Krungthai Bank", "Acc C")]);
    expect(first.profile.version).toBe(v0 + 1);
    const [a, b, c] = first.profile.bankAccounts;
    expect(first.profile.bankAccounts.map((row) => [row.position, row.bankName, row.accountDetails, row.showOnInvoice])).toEqual([
      [1, "Bangkok Bank", "Acc A", false], [2, "Siam Commercial Bank", "Acc B", true], [3, "Krungthai Bank", "Acc C", false],
    ]);
    expect(first.profile.bankAccounts[0]).not.toHaveProperty("bankCode");
    // rev 2: the deprecated bank_code is never written.
    expect(await prisma.companyBankAccount.count({ where: { id: { in: first.profile.bankAccounts.map((row) => row.id) }, bankCode: null } })).toBe(3);
    expect((await profiles.get()).profile!.bankAccounts).toEqual(first.profile.bankAccounts);
    const stamp = await prisma.companyBankAccount.findUniqueOrThrow({ where: { id: c.id }, select: { updatedAt: true } });
    await new Promise((done) => setTimeout(done, 15));

    // Edit A, remove B, keep C unchanged (moves to position 2 → rewritten), add D.
    const second = await save([acct("Bangkok Bank", "Acc A2", a.id), acct("Krungthai Bank", "Acc C", c.id), acct("UOB Thailand", "Acc D")]);
    expect(second.profile.version).toBe(v0 + 2);
    expect(second.profile.bankAccounts.map((row) => [row.id, row.position, row.accountDetails])).toEqual([[a.id, 1, "Acc A2"], [c.id, 2, "Acc C"], [expect.any(String), 3, "Acc D"]]);
    const removed = await prisma.companyBankAccount.findUniqueOrThrow({ where: { id: b.id } });
    expect(removed).toMatchObject({ deletedBy: ACTOR, deletedAt: expect.any(Date), position: 2 });
    // Unchanged row (same position / fields) is not rewritten.
    const third = await save([acct("Bangkok Bank", "Acc A2", a.id), acct("Krungthai Bank", "Acc C", c.id), acct("UOB Thailand", "Acc D", second.profile.bankAccounts[2].id)]);
    expect(third.profile.bankAccounts).toEqual(second.profile.bankAccounts);
    const cAfter = await prisma.companyBankAccount.findUniqueOrThrow({ where: { id: c.id }, select: { updatedAt: true } });
    expect(cAfter.updatedAt.getTime()).toBeGreaterThan(stamp.updatedAt.getTime()); // rewritten once by the position move in `second`
    const cThird = await prisma.companyBankAccount.findUniqueOrThrow({ where: { id: c.id }, select: { updatedAt: true } });
    expect(cThird.updatedAt.getTime()).toBe(cAfter.updatedAt.getTime());

    const kept = await save(undefined);
    expect(kept.profile.bankAccounts).toEqual(third.profile.bankAccounts);
    const cleared = await save([]);
    expect(cleared.profile.bankAccounts).toEqual([]);
    expect(await prisma.companyBankAccount.count({ where: { id: { in: [a.id, c.id] }, deletedBy: ACTOR } })).toBe(2);
  });

  it("IT-CBA-B09 rev 2 migration 20261210090000: bank_name + CHECK, nullable deprecated bank_code; down restores codes; up backfills names", async () => {
    const [applied] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS "n" FROM "partner"."_prisma_migrations" WHERE "migration_name" = '20261210090000_company_bank_account_free_text' AND "finished_at" IS NOT NULL`;
    expect(applied.n).toBe(1);
    const shape = (client: { $queryRaw: PrismaClient["$queryRaw"] }) => client.$queryRaw<{ name: string; nullable: string; type: string; max: number | null }[]>`
      SELECT column_name AS "name", is_nullable AS "nullable", data_type AS "type", character_maximum_length AS "max" FROM information_schema.columns
      WHERE table_schema = 'partner' AND table_name = 'company_bank_account' AND column_name IN ('bank_code', 'bank_name') ORDER BY 1`;
    expect(await shape(prisma)).toEqual([
      { name: "bank_code", nullable: "YES", type: "character varying", max: 20 }, { name: "bank_name", nullable: "NO", type: "character varying", max: 100 },
    ]);
    const [check] = await prisma.$queryRaw<{ def: string; ok: boolean }[]>`SELECT pg_get_constraintdef(oid) AS "def", convalidated AS "ok" FROM pg_constraint WHERE conname = 'company_bank_account_name_check'`;
    expect(check).toEqual({ def: "CHECK ((btrim((bank_name)::text) <> ''::text))", ok: true });

    // Statements end with ";" at a line end; the ";" inside the bank_code COMMENT literal is not a separator.
    const statements = (name: string) => readFileSync(resolve(__dirname, `../../prisma/${name}`), "utf8").replace(/\r\n/g, "\n")
      .split(/;[ \t]*(?:\n|$)/).map((part) => part.replace(/^\s*--.*$/gm, "").trim()).filter(Boolean);
    const down = statements("rollback/20261210090000_company_bank_account_free_text.down.sql");
    const up = statements("migrations/20261210090000_company_bank_account_free_text/migration.sql");
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const rollback = new Error("rollback");
    let afterDown: { id: string; bank_code: string; account_details: string }[] = [];
    let afterUp: { id: string; bank_name: string; bank_code: string | null }[] = [];
    let downShape: unknown[] = [];
    let blankRefused = false;
    // Runs after IT-CBA-B01/B02, so the profile row (FK target) exists.
    await expect(prisma.$transaction(async (tx) => {
      // Rev 2 rows: a rev 1 label, a free-typed name with details, a free-typed name without details.
      await tx.$executeRaw`INSERT INTO "partner"."company_bank_account" ("id", "position", "bank_name", "account_details", "created_by", "updated_by")
        VALUES (${ids[0]}::uuid, 20, 'kasikornbank', 'K 1', ${ACTOR}, ${ACTOR}), (${ids[1]}::uuid, 20, 'ธนาคารออมสิน', 'GSB 1', ${ACTOR}, ${ACTOR}),
               (${ids[2]}::uuid, 20, 'Bank of Tokyo', '', ${ACTOR}, ${ACTOR})`;
      for (const sql of down) await tx.$executeRawUnsafe(sql);
      downShape = await shape(tx);
      afterDown = await tx.$queryRaw`SELECT "id"::text AS "id", "bank_code", "account_details" FROM "partner"."company_bank_account" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "account_details"`;
      // A rev 1 OTHER row whose name sits after a blank first line.
      await tx.$executeRaw`INSERT INTO "partner"."company_bank_account" ("id", "position", "bank_code", "account_details", "created_by", "updated_by")
        VALUES (${ids[3]}::uuid, 20, 'OTHER', E'  \n  HSBC HK  \nAcc 9', ${ACTOR}, ${ACTOR})`;
      for (const sql of up) await tx.$executeRawUnsafe(sql);
      afterUp = await tx.$queryRaw`SELECT "id"::text AS "id", "bank_name", "bank_code" FROM "partner"."company_bank_account" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "bank_name"`;
      blankRefused = await tx.$executeRawUnsafe(`SAVEPOINT s`).then(() => tx.$executeRaw`UPDATE "partner"."company_bank_account" SET "bank_name" = '  ' WHERE "id" = ${ids[0]}::uuid`)
        .then(() => false, async () => { await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT s`); return true; });
      throw rollback;
    })).rejects.toBe(rollback);
    expect(downShape).toEqual([{ name: "bank_code", nullable: "NO", type: "character varying", max: 20 }]);
    expect(afterDown).toEqual([
      { id: ids[2], bank_code: "OTHER", account_details: "Bank of Tokyo" },
      { id: ids[0], bank_code: "KBANK", account_details: "K 1" },
      { id: ids[1], bank_code: "OTHER", account_details: "ธนาคารออมสิน\nGSB 1" },
    ]);
    expect(afterUp).toEqual([
      { id: ids[2], bank_name: "Bank of Tokyo", bank_code: "OTHER" },
      { id: ids[3], bank_name: "HSBC HK", bank_code: "OTHER" },
      { id: ids[0], bank_name: "Kasikornbank", bank_code: "KBANK" },
      { id: ids[1], bank_name: "ธนาคารออมสิน", bank_code: "OTHER" },
    ]);
    expect(blankRefused).toBe(true);
    expect(await shape(prisma)).toHaveLength(2);
    expect(await prisma.companyBankAccount.count({ where: { id: { in: ids } } })).toBe(0);
  });

  it("IT-CBA-B03 refusals: 21 entries, unknown / deleted id, stale version (no list change), concurrent saves (one wins)", async () => {
    expect(profileSchemas.saveCompanyProfileBodySchema.safeParse({ ...fields(), expectedVersion: 1, bankAccounts: Array.from({ length: 21 }, (_, index) => acct("Bangkok Bank", `#${index}`)) }).success).toBe(false);
    const base = await save([acct("Bangkok Bank", "R1"), acct("Siam Commercial Bank", "R2")]);
    const [r1, r2] = base.profile.bankAccounts;
    const removedId = (await prisma.companyBankAccount.findFirstOrThrow({ where: { deletedBy: ACTOR }, select: { id: true } })).id;
    expect(await failure(save([acct("Bangkok Bank", "R1", removedId)]))).toEqual({ status: 400, code: "VALIDATION_ERROR", fieldErrors: [{ path: "bankAccounts.0.id", code: "invalid_reference" }] });
    expect(await failure(save([acct("Bangkok Bank", "R1", r1.id), acct("Siam Commercial Bank", "R2", randomUUID())]))).toMatchObject({ fieldErrors: [{ path: "bankAccounts.1.id", code: "invalid_reference" }] });
    expect(await failure(save([acct("Bangkok Bank", "changed", r1.id)], base.profile.version - 1))).toMatchObject({ status: 409, code: "CONFLICT" });
    expect((await profiles.get()).profile!.bankAccounts).toEqual(base.profile.bankAccounts);
    expect(await version()).toBe(base.profile.version);

    const results = await Promise.allSettled([save([acct("Bangkok Bank", "X", r1.id)], base.profile.version), save([acct("Siam Commercial Bank", "Y", r2.id)], base.profile.version)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    const lost = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    expect(await failure(Promise.reject(lost.reason))).toMatchObject({ status: 409, code: "CONFLICT" });
    expect((await profiles.get()).profile!.bankAccounts).toHaveLength(1);
  });

  it("IT-CBA-B04 Bank Details text, its invoice flag and printContext stay byte-identical when the list changes (owner decision 2026-12-08)", async () => {
    const { PrintContextService } = await import("../../src/print/print-context");
    const print = new PrintContextService();
    const beforePrint = JSON.stringify(await print.get("payable"));
    const beforeProfile = (await profiles.get()).profile!;
    const after = await save([acct("TMBThanachart Bank", "Print 1", null, true), acct("Krungsri (Bank of Ayudhya)", "Print 2", null, true)]);
    expect(JSON.stringify(await print.get("payable"))).toBe(beforePrint);
    expect(after.profile.bankDetails).toBe(beforeProfile.bankDetails);
    expect(after.profile.showBankDetailsOnInvoice).toBe(beforeProfile.showBankDetailsOnInvoice);
  });

  it("IT-CBA-B05/B06 Payable: options = active accounts; id + snapshot; edit keeps the old snapshot; removed + same id keeps it; other removed id refused; legacy row", async () => {
    vendor = await vendorFixture("CBA IT Vendor");
    const listed = await save([acct("Kasikornbank", "Pay 1"), acct("Bank of Tokyo", "Acc 9"), acct("Siam Commercial Bank", "Pay 3")]);
    const [k, other, s] = listed.profile.bankAccounts;
    const options = await payable.options();
    expect(options.bankAccounts).toEqual([
      { id: k.id, bankName: "Kasikornbank", accountDetails: "Pay 1" },
      { id: other.id, bankName: "Bank of Tokyo", accountDetails: "Acc 9" },
      { id: s.id, bankName: "Siam Commercial Bank", accountDetails: "Pay 3" },
    ]);
    expect(options.bankAccounts[0]).not.toHaveProperty("showOnInvoice");

    const pu = await approvedPurchase("100.00");
    const saved = await payable.create(ACTOR, transfer(pu.id, k.id.toUpperCase()));
    let detail = await payable.get(saved.id);
    expect(detail.payments[0]).toMatchObject({ method: "BANK_TRANSFER", bankAccountId: k.id, bankName: "Kasikornbank", bankAccountDetails: "Pay 1" });

    // Edit the account: the saved document keeps its snapshot.
    await save([acct("Kasikornbank", "Pay 1 (new branch)", k.id), acct("Bank of Tokyo", "Acc 9", other.id), acct("Siam Commercial Bank", "Pay 3", s.id)]);
    expect((await payable.get(saved.id)).payments[0]).toMatchObject({ bankAccountDetails: "Pay 1" });
    // Re-save while the account is active → fresh snapshot.
    await payable.update(ACTOR, saved.id, 1, transfer(pu.id, k.id));
    expect((await payable.get(saved.id)).payments[0]).toMatchObject({ bankAccountDetails: "Pay 1 (new branch)" });

    // Remove K and OTHER: the update keeping K succeeds with the stored snapshot; OTHER (never stored here) is refused.
    await save([acct("Siam Commercial Bank", "Pay 3", s.id)]);
    expect((await payable.options()).bankAccounts.map((row) => row.id)).toEqual([s.id]);
    await payable.update(ACTOR, saved.id, 2, transfer(pu.id, k.id));
    detail = await payable.get(saved.id);
    expect(detail.payments[0]).toMatchObject({ bankAccountId: k.id, bankName: "Kasikornbank", bankAccountDetails: "Pay 1 (new branch)" });
    expect(await failure(payable.update(ACTOR, saved.id, 3, transfer(pu.id, other.id)))).toEqual({
      status: 422, code: "PAYABLE_REFERENCE_INVALID", fieldErrors: [{ path: "payments.0.bankAccountId", code: "invalid_reference" }],
    });
    expect(await failure(payable.create(ACTOR, transfer(pu.id, k.id)))).toMatchObject({ code: "PAYABLE_REFERENCE_INVALID", fieldErrors: [{ path: "payments.0.bankAccountId", code: "invalid_reference" }] });
    expect(await failure(payable.create(ACTOR, transfer(pu.id, randomUUID())))).toMatchObject({ code: "PAYABLE_REFERENCE_INVALID" });

    // Legacy free-text row (before ADR-0067): reads unchanged with null id / details; re-save needs an account.
    await prisma.$executeRaw`UPDATE "partner"."payable_payment" SET "bank_account_id" = NULL, "bank_account_details" = NULL, "bank_name" = 'KBank (old text)' WHERE "payable_id" = ${saved.id}::uuid`;
    detail = await payable.get(saved.id);
    expect(detail.payments[0]).toMatchObject({ method: "BANK_TRANSFER", bankName: "KBank (old text)", bankAccountId: null, bankAccountDetails: null });
    expect(payableSchemas.updatePayableSchema.safeParse({ id: saved.id, expectedVersion: 3, docDate: "2026-12-08", vendorId: vendor.id, lines: [{ purchaseId: pu.id, paidAmount: "10.00" }],
      payments: [{ method: "BANK_TRANSFER", amount: "10.00", paidAt: "2026-12-08T10:00:00Z" }] }).error?.issues.map((issue) => issue.path.join("."))).toEqual(["payments.0.bankAccountId"]);
    // The legacy row's removed-account id cannot be revived: K is not stored any more on this payable.
    expect(await failure(payable.update(ACTOR, saved.id, 3, transfer(pu.id, k.id)))).toMatchObject({ code: "PAYABLE_REFERENCE_INVALID" });
    await payable.update(ACTOR, saved.id, 3, transfer(pu.id, s.id));
    expect((await payable.get(saved.id)).payments[0]).toMatchObject({ bankAccountId: s.id, bankName: "Siam Commercial Bank", bankAccountDetails: "Pay 3" });

    // The CHECK refuses an id on a non BANK_TRANSFER row and an id without details.
    await expect(prisma.$executeRaw`UPDATE "partner"."payable_payment" SET "bank_account_details" = NULL WHERE "payable_id" = ${saved.id}::uuid`).rejects.toThrow();
  });

  it("IT-CBA-B07 master internal receivable/reference and receivable/prepare", async () => {
    const listed = await save([acct("UOB Thailand", "Rc 1"), acct("Bangkok Bank", "Rc 2")]);
    const [u, bb] = listed.profile.bankAccounts;
    const reference = await internal.receivableReference({});
    expect(reference.bankAccounts).toEqual([
      { id: u.id, bankName: "UOB Thailand", accountDetails: "Rc 1" },
      { id: bb.id, bankName: "Bangkok Bank", accountDetails: "Rc 2" },
    ]);
    const customerId = randomUUID();
    expect((await internal.receivablePrepare({ customerId })).bankAccount).toBeNull();
    expect((await internal.receivablePrepare({ customerId, bankAccountId: u.id })).bankAccount).toEqual({ id: u.id, bankName: "UOB Thailand", accountDetails: "Rc 1", active: true });
    expect((await internal.receivablePrepare({ customerId, bankAccountId: randomUUID() })).bankAccount).toBeNull();
    await save([acct("Bangkok Bank", "Rc 2", bb.id)]);
    expect((await internal.receivablePrepare({ customerId, bankAccountId: u.id })).bankAccount).toMatchObject({ id: u.id, active: false });
  });

  it("IT-CBA-B11 query budgets (N+1 review): constant statements whatever the list size", async () => {
    const many = Array.from({ length: 20 }, (_, index) => acct(index % 2 ? "Siam Commercial Bank" : "Kasikornbank", `Budget ${index}`));
    const one = [acct("Kasikornbank", "Budget one")];
    // companyProfile.get: profile + accounts (2 statements) for 1 and 20 accounts.
    await save(one);
    const getOne = await counted(() => profiles.get());
    const savedMany = await save(many);
    const getMany = await counted(() => profiles.get());
    expect([getOne.count, getMany.count]).toEqual([2, 2]);
    expect(getMany.result.profile!.bankAccounts).toHaveLength(20);

    // save: rewrite all 20 (positions reversed) vs 1: the same statement count (set-based update / insert / soft delete).
    const reversed = [...savedMany.profile.bankAccounts].reverse().map((row) => acct(row.bankName, `${row.accountDetails}!`, row.id));
    const saveMany = await counted(() => save(reversed));
    const saveOne = await counted(() => save([acct("Kasikornbank", "Budget one again")]));
    const saveNone = await counted(() => save(undefined));
    // version read (helper) + currency / profile reads + guarded update + re-read, then the list: active read, ≤ 1 soft delete,
    // ≤ 1 set-based update, ≤ 1 insert, final read. 20 rewritten rows = 1 update statement (no per-row query).
    const bankStatements = (run: { statements: string[] }) => run.statements.filter((sql) => /company_bank_account/.test(sql)).length;
    expect(bankStatements(saveMany)).toBe(3); // active read + one UPDATE … FROM (VALUES 20 rows) + final read
    expect(bankStatements(saveOne)).toBe(4); // active read + one soft delete of 20 + one insert + final read
    expect(bankStatements(saveNone)).toBe(1); // final read only
    expect(saveMany.count).toBeLessThanOrEqual(12);
    expect(saveOne.count).toBe(saveMany.count + 1);
    expect(saveNone.count).toBe(saveMany.count - 2);

    // payable.options: + 1 statement (parallel) for 1 and 20 accounts.
    const optionsOne = await counted(() => payable.options());
    await save(many);
    const optionsMany = await counted(() => payable.options());
    expect(optionsMany.count).toBe(optionsOne.count);
    expect(optionsMany.statements.filter((sql) => /company_bank_account/.test(sql))).toHaveLength(1);
    // receivable/reference + 1; receivable/prepare + 1 only with bankAccountId.
    const reference = await counted(() => internal.receivableReference({}));
    expect(reference.count).toBe(4);
    const prepareWithout = await counted(() => internal.receivablePrepare({ customerId: randomUUID() }));
    const prepareWith = await counted(() => internal.receivablePrepare({ customerId: randomUUID(), bankAccountId: randomUUID() }));
    expect([prepareWithout.count, prepareWith.count]).toEqual([2, 3]);
  });
});
