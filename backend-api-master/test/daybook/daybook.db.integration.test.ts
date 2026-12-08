import { randomUUID } from "node:crypto";
import { HttpException } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { deleteHeaders, insertHeaders, type Executor, type HeaderSeed } from "./header-fixtures";

/**
 * IT-DBK-01…04 and IT-DBK-07 (daybook-filters SA rev 1 testing.md) against real PostgreSQL, for the nine master Daybook
 * documents (table-driven): `statuses`, party, `from` / `to`, `sort=oldest` paging over rows sharing `doc_date` and
 * `created_at` (no duplicates or gaps in either direction), legacy `status`, quotation's CANCELLED rule, `total`, and
 * `daybookCounts` (equals a direct SQL count, zero-filled, deleted excluded, party narrows, All time, sum of the
 * selected statuses = filtered list length, SA-DBK-17). Statement budgets come from Prisma query events.
 *
 * Opt-in like the other DB integrations: `PARTNER_TEST_DATABASE_URL` = a disposable migrated `f1_system` on 127.0.0.1
 * (port ≠ 5432). Headers are inserted with doc dates in 2079 under party ids created here and removed in `afterAll`.
 */
const testUrl = process.env.PARTNER_TEST_DATABASE_URL;
const canRun = Boolean(testUrl && /^postgresql:\/\/[^/]+@127\.0\.0\.1:(?!5432\/)[0-9]+\/f1_system$/.test(testUrl));

type Service = {
  list(input: Record<string, unknown>): Promise<{ items: { id: string; status: string; docNo: string }[]; nextCursor: string | null; total: number }>;
  daybookCounts(input: Record<string, unknown>): Promise<{ counts: Record<string, number>; total: number }>;
};
type Doc = { name: string; table: string; partyKey: "partyId" | "customerId" | "vendorId"; partyColumn: string; service: () => Service };

const STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
const services: Record<string, Service> = {};
const DOCS: Doc[] = [
  { name: "quotation", table: "quotation", partyKey: "customerId", partyColumn: "customer_id", service: () => services.quotation },
  { name: "reserve", table: "reserve", partyKey: "partyId", partyColumn: "customer_id", service: () => services.reserve },
  { name: "memoOut", table: "memo_out", partyKey: "partyId", partyColumn: "customer_id", service: () => services.memoOut },
  { name: "memoOutReturn", table: "memo_out_return", partyKey: "partyId", partyColumn: "customer_id", service: () => services.memoOutReturn },
  { name: "memoReceive", table: "memo_receive", partyKey: "partyId", partyColumn: "vendor_id", service: () => services.memoReceive },
  { name: "memoReturn", table: "memo_return", partyKey: "partyId", partyColumn: "vendor_id", service: () => services.memoReturn },
  { name: "purchaseOrder", table: "purchase_order", partyKey: "partyId", partyColumn: "vendor_id", service: () => services.purchaseOrder },
  { name: "purchase", table: "purchase", partyKey: "partyId", partyColumn: "vendor_id", service: () => services.purchase },
  { name: "payable", table: "payable", partyKey: "vendorId", partyColumn: "vendor_id", service: () => services.payable },
];

let prisma: Executor & { $on(event: "query", listener: (event: { query: string }) => void): void };
const inserted = new Map<string, string[]>();
const queries: string[] = [];
let counting = false;

async function measured<T>(run: () => Promise<T>) {
  queries.length = 0;
  counting = true;
  try {
    const result = await run();
    return { result, statements: queries.filter((sql) => !/^\s*(BEGIN|COMMIT|ROLLBACK|SET )/i.test(sql)).length };
  } finally {
    counting = false;
  }
}

async function failure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    if (error instanceof HttpException) return (error.getResponse() as { error: { code: string; fieldErrors?: unknown } }).error;
    throw error;
  }
  throw new Error("expected a failure");
}

/**
 * Per document: party A gets 2079-03-10 × 3 rows sharing created_at (ties) + one row per status on 2079-03-11…15, one
 * deleted DRAFT, party B one APPROVED row, and one row outside the period (2079-05-01).
 */
function seedsFor(doc: Doc, partyA: string, partyB: string, prefix: string): HeaderSeed[] {
  const tie = "2079-03-10T02:00:00.000Z";
  const seeds: HeaderSeed[] = [
    { docNo: `${prefix}-T1`, docDate: "2079-03-10", createdAt: tie, status: "DRAFT", partyId: partyA },
    { docNo: `${prefix}-T2`, docDate: "2079-03-10", createdAt: tie, status: "APPROVED", partyId: partyA },
    { docNo: `${prefix}-T3`, docDate: "2079-03-10", createdAt: tie, status: "PENDING_APPROVAL", partyId: partyA },
    ...STATUSES.map((status, index) => ({ docNo: `${prefix}-S${index}`, docDate: `2079-03-1${index + 1}`, createdAt: `2079-03-1${index + 1}T0${index}:00:00.000Z`, status, partyId: partyA })),
    { docNo: `${prefix}-D`, docDate: "2079-03-12", createdAt: "2079-03-12T09:00:00.000Z", status: "DRAFT", partyId: partyA, deleted: true },
    { docNo: `${prefix}-B`, docDate: "2079-03-12", createdAt: "2079-03-12T10:00:00.000Z", status: "APPROVED", partyId: partyB },
    { docNo: `${prefix}-O`, docDate: "2079-05-01", createdAt: "2079-05-01T01:00:00.000Z", status: "REJECTED", partyId: partyA },
  ];
  if (doc.name === "quotation") seeds.push({ docNo: `${prefix}-C`, docDate: "2079-03-13", createdAt: "2079-03-13T11:00:00.000Z", status: "CANCELLED", partyId: partyA });
  return seeds;
}

async function pageAll(service: Service, input: Record<string, unknown>, limit: number) {
  const ids: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await service.list({ ...input, limit, deleted: false, cursor });
    ids.push(...page.items.map((item) => item.id));
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor && pages < 50);
  return ids;
}

const party = new Map<string, { a: string; b: string }>();

describe.skipIf(!canRun)("daybook-filters master integration (IT-DBK-01…04, 07)", () => {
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
    for (const doc of DOCS) {
      const ids = { a: randomUUID(), b: randomUUID() };
      party.set(doc.name, ids);
      inserted.set(doc.name, await insertHeaders(prisma, "partner", doc.table, doc.partyColumn, seedsFor(doc, ids.a, ids.b, `DBK-${doc.name.slice(0, 6)}-${randomUUID().slice(0, 6)}`)));
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    for (const doc of DOCS) await deleteHeaders(prisma, "partner", doc.table, inserted.get(doc.name) ?? []);
    vi.unstubAllEnvs();
  });

  describe.each(DOCS)("$name", (doc) => {
    const march = { from: "2079-03-01", to: "2079-03-31" };
    const partyOf = () => ({ [doc.partyKey]: party.get(doc.name)!.a });

    it("IT-DBK-01 sort oldest / newest page over ties without duplicates or gaps; total ignores the cursor", async () => {
      const filter = { ...march, ...partyOf() };
      for (const sort of ["newest", "oldest"] as const) {
        const all = await doc.service().list({ ...filter, sort, limit: 50, deleted: false, cursor: null });
        expect(all.items).toHaveLength(8);
        expect(all.total).toBe(8);
        const paged = await pageAll(doc.service(), { ...filter, sort }, 2);
        expect(paged).toEqual(all.items.map((item) => item.id));
        expect(new Set(paged).size).toBe(8);
      }
      const newest = await doc.service().list({ ...filter, limit: 50, deleted: false, cursor: null });
      const oldest = await doc.service().list({ ...filter, sort: "oldest", limit: 50, deleted: false, cursor: null });
      expect(oldest.items.map((item) => item.id)).toEqual([...newest.items.map((item) => item.id)].reverse());
      expect(oldest.items[0].docNo).toMatch(/-T\d$/);
    });

    it("IT-DBK-01 statuses, party and period filter; a cursor of the other direction is refused", async () => {
      const awaiting = await doc.service().list({ ...march, ...partyOf(), statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED"], limit: 50, deleted: false, cursor: null });
      expect(awaiting.items.map((item) => item.status).sort()).toEqual(["PENDING_APPROVAL", "PENDING_APPROVAL", "REVISION_REQUESTED"]);
      expect(awaiting.total).toBe(3);
      const partyB = await doc.service().list({ ...march, [doc.partyKey]: party.get(doc.name)!.b, limit: 50, deleted: false, cursor: null });
      expect(partyB.items.map((item) => item.status)).toEqual(["APPROVED"]);
      const may = await doc.service().list({ from: "2079-05-01", to: "2079-05-01", ...partyOf(), limit: 50, deleted: false, cursor: null });
      expect(may.items.map((item) => item.status)).toEqual(["REJECTED"]);
      const first = await doc.service().list({ ...march, ...partyOf(), limit: 2, deleted: false, cursor: null });
      expect(await failure(doc.service().list({ ...march, ...partyOf(), sort: "oldest", limit: 2, deleted: false, cursor: first.nextCursor }))).toMatchObject({ code: "VALIDATION_ERROR", fieldErrors: [{ path: "cursor", code: "invalid" }] });
      if (doc.name !== "payable") {
        const legacy = await doc.service().list({ ...march, ...partyOf(), status: "DRAFT", limit: 50, deleted: false, cursor: null });
        expect(legacy.items.map((item) => item.status)).toEqual(["DRAFT", "DRAFT"]);
      }
    });

    it("IT-DBK-04 daybookCounts = direct SQL count; zero-filled; deleted excluded; party narrows; All time; SA-DBK-17", async () => {
      const a = party.get(doc.name)!.a;
      const { result, statements } = await measured(() => doc.service().daybookCounts({ ...march, [doc.partyKey]: a }));
      expect(statements).toBe(1); // IT-DBK-07: one GROUP BY statement
      expect(result).toEqual({ counts: { DRAFT: 2, PENDING_APPROVAL: 2, REVISION_REQUESTED: 1, APPROVED: 2, REJECTED: 1 }, total: 8 });
      const direct = await prisma.$queryRawUnsafe<{ status: string; n: number }[]>(
        `SELECT status, count(*)::int AS n FROM "partner"."${doc.table}" WHERE deleted_at IS NULL AND status <> 'CANCELLED' AND doc_date BETWEEN $1::date AND $2::date AND "${doc.partyColumn}" = $3::uuid GROUP BY status`,
        march.from, march.to, a,
      );
      expect(Object.fromEntries(direct.map((row) => [row.status, row.n]))).toEqual(Object.fromEntries(Object.entries(result.counts).filter(([, n]) => n > 0)));
      const allTime = await doc.service().daybookCounts({ [doc.partyKey]: a });
      expect(allTime.counts.REJECTED).toBe(2);
      expect(allTime.total).toBe(9);
      const unknown = await doc.service().daybookCounts({ ...march, [doc.partyKey]: randomUUID() });
      expect(unknown).toEqual({ counts: { DRAFT: 0, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 0, REJECTED: 0 }, total: 0 });
      const selected = ["DRAFT", "REJECTED"];
      const list = await doc.service().list({ ...march, [doc.partyKey]: a, statuses: selected, limit: 50, deleted: false, cursor: null });
      expect(list.items).toHaveLength(selected.reduce((sum, status) => sum + result.counts[status], 0));
      const wholeMarch = await doc.service().daybookCounts(march);
      expect(wholeMarch.counts.APPROVED).toBeGreaterThanOrEqual(3);
    });

    it("IT-DBK-07 list statement budget: one page read + the existing total, whatever the page size", async () => {
      const one = await measured(() => doc.service().list({ ...march, ...partyOf(), limit: 1, deleted: false, cursor: null }));
      const many = await measured(() => doc.service().list({ ...march, ...partyOf(), sort: "oldest", limit: 50, deleted: false, cursor: null }));
      expect(one.result.items).toHaveLength(1);
      expect(many.result.items).toHaveLength(8);
      expect(one.statements).toBe(2);
      expect(many.statements).toBe(2);
    });
  });

  it("IT-DBK-02 quotation: CANCELLED stays out of the list unless named, and out of the counts", async () => {
    const a = party.get("quotation")!.a;
    const plain = await services.quotation.list({ from: "2079-03-01", to: "2079-03-31", customerId: a, limit: 50, deleted: false, cursor: null });
    expect(plain.items.map((item) => item.status)).not.toContain("CANCELLED");
    const named = await services.quotation.list({ from: "2079-03-01", to: "2079-03-31", customerId: a, statuses: ["CANCELLED"], limit: 50, deleted: false, cursor: null });
    expect(named.items.map((item) => item.status)).toEqual(["CANCELLED"]);
    const counts = await services.quotation.daybookCounts({ customerId: a });
    expect(counts.total).toBe(9);
  });
});
