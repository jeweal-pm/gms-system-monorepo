import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * receivable SA rev 1 IT-RC-B17 (master part, BE-RC-001): `receivable/reference` (active customers ≤ 1,000 in name order +
 * the included inactive one, company currency, numbering configured for key `receivable`) and `receivable/prepare`
 * (found / missing / inactive), plus `document-numbering/resolve` with `receivable`, on PostgreSQL. The HTTP boundary
 * (service token) is covered end to end by the inventory suite `test/receivable/receivable.db.integration.test.ts`.
 * Opt-in: PARTNER_TEST_DATABASE_URL (disposable, migrated); every row created here is removed in afterAll.
 */
const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const TAG = `rc-m-${randomUUID().slice(0, 8)}`;

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
let prisma: PrismaClient;
let internal: InstanceType<typeof import("../../src/inventory-internal/inventory-internal.service").InventoryInternalService>;
const customers: string[] = [];
let createdProfile = false;
let createdSetup = false;
const queries: string[] = [];
let counting = false;

async function customer(name: string, active = true) {
  const id = randomUUID();
  const code = `RCM${customers.length}${TAG.slice(-4)}`.toUpperCase();
  await prisma.customer.create({ data: {
    id, name, nameKey: name.toLowerCase(), code, codeKey: code.toLowerCase(), currencyCode: "THB", active, firstName: "It", email: "rc-m@example.test", createdBy: TAG, updatedBy: TAG,
  } });
  customers.push(id);
  return id;
}

describe.runIf(canRun)("IT-RC-B17 master receivable internal reads on PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = await import("../../src/database/prisma-client"));
    (prisma as unknown as { $on(event: "query", listener: (event: { query: string }) => void): void }).$on("query", (event) => { if (counting) queries.push(event.query); });
    const { InventoryInternalService } = await import("../../src/inventory-internal/inventory-internal.service");
    internal = new InventoryInternalService();
    if (!(await prisma.currency.findUnique({ where: { code: "THB" } }))) await prisma.currency.create({ data: { code: "THB", name: "THB", createdBy: TAG, updatedBy: TAG } });
    if (!(await prisma.companyProfile.findUnique({ where: { id: 1 } }))) {
      createdProfile = true;
      await prisma.companyProfile.create({ data: { id: 1, name: "IT Co.", contactName: "IT", phoneCountry: "TH", phoneE164: "+66800000000", email: "it@example.test", address: "1 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: "THB", updatedBy: TAG } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
    if (createdSetup) await prisma.documentSetup.deleteMany({ where: { transactionKey: "receivable" } });
    else await prisma.documentNumbering.updateMany({ where: { transactionKey: "receivable" }, data: { externalUsedAt: null } });
    if (createdProfile) await prisma.companyProfile.deleteMany({ where: { id: 1, updatedBy: TAG } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("reference: active customers + the included inactive one, {id, code, name, active} only, company currency, bank accounts; ≤ 4 statements (company-bank-accounts +1)", async () => {
    const active = await customer(`RC M Active ${TAG}`);
    const inactive = await customer(`RC M Inactive ${TAG}`, false);
    queries.length = 0;
    counting = true;
    const plain = await internal.receivableReference({});
    counting = false;
    expect(queries.length).toBeLessThanOrEqual(4);
    expect(Array.isArray(plain.bankAccounts)).toBe(true);
    expect(plain.companyCurrency).toEqual(expect.any(String));
    expect(plain.customers.find((row) => row.id === active)).toEqual({ id: active, code: expect.any(String), name: `RC M Active ${TAG}`, active: true });
    expect(plain.customers.some((row) => row.id === inactive)).toBe(false);
    expect(plain.customers.length).toBeLessThanOrEqual(1_000);
    expect(Object.keys(plain.customers[0]).sort()).toEqual(["active", "code", "id", "name"]);
    const included = await internal.receivableReference({ includeCustomerId: inactive });
    expect(included.customers.find((row) => row.id === inactive)).toMatchObject({ active: false });
  });

  it("reference reports numbering.configured for key receivable; numbering resolve accepts receivable and marks used once", async () => {
    let setup = await prisma.documentSetup.findUnique({ where: { transactionKey: "receivable" } });
    if (!setup) {
      const { DocumentSetupService } = await import("../../src/document-setup/document-setup.service");
      await new DocumentSetupService().save(TAG, { transactionKey: "receivable", name: "Receivable", code: `R${TAG.slice(-4).toUpperCase()}`, startFrom: 2609001, declaration: "", expectedVersion: null,
        rows: [{ effectiveDate: "2026-12-01", prefix: "REGMS", separator: "", startNo: 2609001 }] });
      createdSetup = true;
      setup = await prisma.documentSetup.findUnique({ where: { transactionKey: "receivable" } });
    }
    expect((await internal.receivableReference({})).numbering).toEqual({ configured: true });
    const preview = await internal.resolveNumbering({ transactionKey: "receivable", docDate: "2026-12-02", markUsed: false });
    expect(preview.numbering).toMatchObject({ id: expect.any(String) });
    await internal.resolveNumbering({ transactionKey: "receivable", docDate: "2026-12-02", markUsed: true });
    const row = await prisma.documentNumbering.findUniqueOrThrow({ where: { id: preview.numbering!.id } });
    expect(row.externalUsedAt).not.toBeNull();
  });

  it("prepare: found (active / inactive with its flag), missing → null; company currency; ≤ 2 statements", async () => {
    const active = await customer(`RC M Prep ${TAG}`);
    const inactive = await customer(`RC M Prep Off ${TAG}`, false);
    queries.length = 0;
    counting = true;
    const found = await internal.receivablePrepare({ customerId: active });
    counting = false;
    expect(queries.length).toBeLessThanOrEqual(2);
    expect(found).toEqual({ customer: { id: active, code: expect.any(String), name: `RC M Prep ${TAG}`, active: true }, companyCurrency: expect.any(String), bankAccount: null });
    expect((await internal.receivablePrepare({ customerId: inactive })).customer).toMatchObject({ id: inactive, active: false });
    expect((await internal.receivablePrepare({ customerId: randomUUID() })).customer).toBeNull();
  });
});
