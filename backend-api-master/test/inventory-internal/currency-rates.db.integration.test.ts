import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Reflector } from "@nestjs/core";
import { HttpException, type ExecutionContext } from "@nestjs/common";

/**
 * stock-value SA rev 2 IT-SV-R2-7 (BE-SV-201): `GET internal/v1/inventory/currency-rates` on PostgreSQL: the company currency
 * and null rates are omitted, ordered by code, at most 500 rows, two statements, a changed Setup rate is returned on the next
 * call; the route sits behind the inventory service-token guard (class-level, 401 without the token). Opt-in:
 * PARTNER_TEST_DATABASE_URL (disposable, migrated); every row created here is removed in afterAll.
 */
const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));
const TAG = `sv-r2-${randomUUID().slice(0, 8)}`;

type PrismaClient = typeof import("../../src/database/prisma-client").prisma;
let prisma: PrismaClient;
let internal: InstanceType<typeof import("../../src/inventory-internal/inventory-internal.service").InventoryInternalService>;
const codes: string[] = [];
let createdProfile = false;
const queries: string[] = [];
let counting = false;

async function currency(code: string, sellingRate: string | null) {
  await prisma.currency.create({ data: { code, name: code, sellingRate, buyingRate: sellingRate, createdBy: TAG, updatedBy: TAG } });
  codes.push(code);
}

describe.runIf(canRun)("IT-SV-R2-7 master currency-rates read on PostgreSQL", () => {
  beforeAll(async () => {
    vi.stubEnv("PARTNER_DATABASE_URL", testUrl!);
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("PRISMA_QUERY_EVENTS", "1");
    ({ prisma } = await import("../../src/database/prisma-client"));
    (prisma as unknown as { $on(event: "query", listener: (event: { query: string }) => void): void }).$on("query", (event) => { if (counting) queries.push(event.query); });
    const { InventoryInternalService } = await import("../../src/inventory-internal/inventory-internal.service");
    internal = new InventoryInternalService();
    if (!(await prisma.currency.findUnique({ where: { code: "THB" } }))) await currency("THB", null);
    if (!(await prisma.companyProfile.findUnique({ where: { id: 1 } }))) {
      createdProfile = true;
      await prisma.companyProfile.create({ data: { id: 1, name: "IT Co.", contactName: "IT", phoneCountry: "TH", phoneE164: "+66800000000", email: "it@example.test", address: "1 Rd", countryCode: "TH", state: "Bangkok", city: "Bangkok", postcode: "10500", currencyCode: "THB", updatedBy: TAG } });
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.currency.deleteMany({ where: { code: { in: codes }, createdBy: TAG } });
    if (createdProfile) await prisma.companyProfile.deleteMany({ where: { id: 1, updatedBy: TAG } });
    await prisma.$disconnect();
    vi.unstubAllEnvs();
  });

  it("lists selling rates as 4-place strings ordered by code; omits the company currency and null rates; ignores the active flag; 2 statements; a changed rate shows on the next call", async () => {
    const company = (await prisma.companyProfile.findUniqueOrThrow({ where: { id: 1 } })).currencyCode;
    const [rated, nullRate, inactive] = ["QXA", "QXB", "QXC"];
    await currency(rated, "10");
    await currency(nullRate, null);
    await currency(inactive, "35.5");
    await prisma.currency.update({ where: { code: inactive }, data: { active: false } });
    queries.length = 0;
    counting = true;
    const result = await internal.currencyRates();
    counting = false;
    expect(queries).toHaveLength(2);
    expect(result.companyCurrency).toBe(company);
    const mine = result.items.filter((item) => [rated, nullRate, inactive].includes(item.code));
    expect(mine).toEqual([{ code: rated, sellingRate: "10.0000" }, { code: inactive, sellingRate: "35.5000" }]);
    expect(result.items.some((item) => item.code === company)).toBe(false);
    expect(result.items.map((item) => item.code)).toEqual([...result.items.map((item) => item.code)].sort());
    expect(result.items.length).toBeLessThanOrEqual(500);
    expect(Object.keys(result.items[0]).sort()).toEqual(["code", "sellingRate"]);
    await prisma.currency.update({ where: { code: rated }, data: { sellingRate: "11.2500" } });
    expect((await internal.currencyRates()).items.find((item) => item.code === rated)).toEqual({ code: rated, sellingRate: "11.2500" });
  });
});

describe("IT-SV-R2-7 route is behind the inventory token guard", () => {
  it("the controller carries InventoryServiceTokenGuard at class level, so the new route answers 401 without the token", async () => {
    const { InventoryInternalController } = await import("../../src/inventory-internal/inventory-internal.controller");
    const { InventoryServiceTokenGuard, INVENTORY_INTERNAL_ROUTE } = await import("../../src/inventory-internal/inventory-token.guard");
    const reflector = new Reflector();
    expect(reflector.get<unknown[]>("__guards__", InventoryInternalController)).toContain(InventoryServiceTokenGuard);
    expect(typeof Reflect.getMetadata("path", InventoryInternalController.prototype.currencyRates)).toBe("string");
    expect(Reflect.getMetadata("path", InventoryInternalController.prototype.currencyRates)).toBe("currency-rates");
    expect(INVENTORY_INTERNAL_ROUTE).toBeDefined();
    const guard = new InventoryServiceTokenGuard();
    const context = { switchToHttp: () => ({ getRequest: () => ({ headers: {} }) }), getHandler: () => InventoryInternalController.prototype.currencyRates, getClass: () => InventoryInternalController } as unknown as ExecutionContext;
    let status = 200;
    try { guard.canActivate(context); } catch (error) { status = error instanceof HttpException ? error.getStatus() : 500; }
    expect(status).toBe(401);
  });
});
