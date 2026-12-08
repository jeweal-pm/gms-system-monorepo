import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canRun, startHarness, type Harness } from "../support/harness";
import { deleteHeaders, insertHeaders, type Executor, type HeaderSeed } from "../support/daybook-fixtures";

/**
 * IT-DBK-05 / IT-DBK-06 / IT-DBK-07 (daybook-filters SA rev 1 testing.md) through the real Hono app (auth, grants,
 * routes, validation) against real PostgreSQL, for the six inventory Daybook lists (table-driven): statuses, party,
 * period, both sort directions over ties without duplicates or gaps, cursor direction mismatch, provisional excluded,
 * Load to Stock `grandTotal` / `currency`, Stock Adjustment `lineCount` after the LATERAL rewrite, and
 * `GET /<path>/daybook-counts` (direct SQL equality, zero-fill, party, All time, 403 before parse, not shadowed by
 * `/:id`, one statement). Headers are inserted directly (doc dates in 2079) and removed in `afterAll`.
 */
const STATUSES = ["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED"] as const;
type Doc = { path: string; table: string; leaf: string; party?: { key: "customerId" | "vendorId"; column: string }; provisional?: boolean; createdAt: boolean };
const DOCS: Doc[] = [
  { path: "sale", table: "sale", leaf: "sale", party: { key: "customerId", column: "customer_id" }, provisional: true, createdAt: true },
  { path: "receivable", table: "receivable", leaf: "receivable", party: { key: "customerId", column: "customer_id" }, createdAt: true },
  { path: "load-to-stock", table: "load_to_stock", leaf: "load-to-stock", party: { key: "vendorId", column: "vendor_id" }, provisional: true, createdAt: true },
  { path: "merge-split", table: "merge_split", leaf: "merge-split", createdAt: true },
  { path: "stock-adjustment", table: "stock_adjustment", leaf: "stock-adjustment", createdAt: false },
  { path: "stock-transfer-location", table: "stock_transfer", leaf: "stock-transfer-location", createdAt: true },
];

let h: Harness;
let owner: Executor;
const inserted = new Map<string, string[]>();
const parties = new Map<string, { a: string; b: string }>();
const adjustmentLines: string[] = [];

/**
 * Party A (or every row for the party-less documents): 3 rows on 2079-03-10 sharing created_at, one per status on
 * 2079-03-11…15, one deleted DRAFT; party B one APPROVED; one REJECTED in May; for sale / load to stock one provisional
 * APPROVED row in March. The party-less documents distinguish "B" rows by doc date (2079-04-02).
 */
function seedsFor(doc: Doc, a: string, b: string, prefix: string): HeaderSeed[] {
  const tie = "2079-03-10T02:00:00.000Z";
  const seeds: HeaderSeed[] = [
    { docNo: `${prefix}-T1`, docDate: "2079-03-10", createdAt: tie, status: "DRAFT", partyId: a },
    { docNo: `${prefix}-T2`, docDate: "2079-03-10", createdAt: tie, status: "APPROVED", partyId: a },
    { docNo: `${prefix}-T3`, docDate: "2079-03-10", createdAt: tie, status: "PENDING_APPROVAL", partyId: a },
    ...STATUSES.map((status, index) => ({ docNo: `${prefix}-S${index}`, docDate: `2079-03-1${index + 1}`, createdAt: `2079-03-1${index + 1}T0${index}:00:00.000Z`, status, partyId: a })),
    { docNo: `${prefix}-D`, docDate: "2079-03-12", createdAt: "2079-03-12T09:00:00.000Z", status: "DRAFT", partyId: a, deleted: true },
    { docNo: `${prefix}-B`, docDate: doc.party ? "2079-03-12" : "2079-04-02", createdAt: "2079-03-12T10:00:00.000Z", status: "APPROVED", partyId: b },
    { docNo: `${prefix}-O`, docDate: "2079-05-01", createdAt: "2079-05-01T01:00:00.000Z", status: "REJECTED", partyId: a },
  ];
  if (doc.provisional) seeds.push({ docNo: `${prefix}-P`, docDate: "2079-03-14", createdAt: "2079-03-14T11:00:00.000Z", status: "APPROVED", partyId: a, provisional: true });
  return seeds.map((seed) => ({ ...seed, extra: doc.table === "load_to_stock" ? { total_cost_base: "1234.50" } : doc.table === "stock_adjustment" ? { location: "Safe A" } : undefined }));
}

describe.skipIf(!canRun)("daybook-filters inventory integration (IT-DBK-05…07)", () => {
  beforeAll(async () => {
    h = await startHarness();
    owner = h.ownerDb as unknown as Executor;
    for (const doc of DOCS) {
      const ids = { a: randomUUID(), b: randomUUID() };
      parties.set(doc.path, ids);
      inserted.set(doc.path, await insertHeaders(owner, "inventory", doc.table, doc.party?.column ?? null, seedsFor(doc, ids.a, ids.b, `DBK-${doc.table.slice(0, 5)}-${randomUUID().slice(0, 6)}`)));
    }
    // Stock Adjustment lineCount: two lines on the newest March adjustment (S4), none elsewhere.
    const [adjustment] = await owner.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "inventory"."stock_adjustment" WHERE id = ANY($1::uuid[]) AND doc_no LIKE '%-S4'`, inserted.get("stock-adjustment"));
    await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      for (const position of [1, 2]) {
        const id = randomUUID();
        adjustmentLines.push(id);
        await tx.$executeRawUnsafe(
          `INSERT INTO "inventory"."stock_adjustment_line" ("id", "adjustment_id", "position", "stock_uuid", "stock_id", "lot_key", "stock_pcs", "stock_weight_ct", "stock_price", "physical_pcs", "physical_weight_ct", "remark")
           VALUES ($1::uuid, $2::uuid, $3, $4::uuid, 'IT', 'IT', 1, 1, 1, 1, 1, '')`, id, adjustment.id, position, randomUUID(),
        );
      }
    });
  }, 120_000);

  afterAll(async () => {
    if (!h) return;
    await owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL session_replication_role = replica");
      await tx.$executeRawUnsafe(`DELETE FROM "inventory"."stock_adjustment_line" WHERE id = ANY($1::uuid[])`, adjustmentLines);
    });
    for (const doc of DOCS) await deleteHeaders(owner, "inventory", doc.table, inserted.get(doc.path) ?? []);
    await h.close();
  });

  describe.each(DOCS)("$path", (doc) => {
    const march = "from=2079-03-01&to=2079-03-31";
    const partyQ = () => (doc.party ? `&${doc.party.key}=${parties.get(doc.path)!.a}` : "");
    const viewer = () => h.user([`${doc.leaf}:VIEW`]);
    type Item = { id: string; status: string; docNo: string; grandTotal?: string; currency?: string; lineCount?: number };
    async function all(query: string) {
      const user = await viewer();
      const ids: Item[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const response = await user.call("GET", `/${doc.path}?${query}&limit=2${cursor ? `&cursor=${cursor}` : ""}`);
        expect(response.status).toBe(200);
        ids.push(...(response.body.items as Item[]));
        cursor = response.body.nextCursor as string | null;
        pages += 1;
      } while (cursor && pages < 50);
      return ids;
    }

    it("IT-DBK-05 both sorts page over ties without duplicates or gaps; provisional and deleted excluded", async () => {
      const user = await viewer();
      const newest = await user.call("GET", `/${doc.path}?${march}${partyQ()}&limit=50`);
      const oldest = await user.call("GET", `/${doc.path}?${march}${partyQ()}&sort=oldest&limit=50`);
      expect(newest.status).toBe(200);
      const newestIds = (newest.body.items as Item[]).map((item) => item.id);
      expect(newestIds).toHaveLength(8);
      expect((oldest.body.items as Item[]).map((item) => item.id)).toEqual([...newestIds].reverse());
      expect((await all(`${march}${partyQ()}`)).map((item) => item.id)).toEqual(newestIds);
      expect((await all(`${march}${partyQ()}&sort=oldest`)).map((item) => item.id)).toEqual([...newestIds].reverse());
      expect((newest.body.items as Item[]).some((item) => /-(P|D)$/.test(item.docNo))).toBe(false);
    });

    it("IT-DBK-05 statuses / party / period filters, legacy status, cursor direction mismatch", async () => {
      const user = await viewer();
      const awaiting = await user.call("GET", `/${doc.path}?${march}${partyQ()}&statuses=PENDING_APPROVAL,REVISION_REQUESTED`);
      expect((awaiting.body.items as Item[]).map((item) => item.status).sort()).toEqual(["PENDING_APPROVAL", "PENDING_APPROVAL", "REVISION_REQUESTED"]);
      const legacy = await user.call("GET", `/${doc.path}?${march}${partyQ()}&status=DRAFT`);
      expect((legacy.body.items as Item[]).map((item) => item.status)).toEqual(["DRAFT", "DRAFT"]);
      if (doc.party) {
        const b = await user.call("GET", `/${doc.path}?${march}&${doc.party.key}=${parties.get(doc.path)!.b}`);
        expect((b.body.items as Item[]).map((item) => item.docNo)).toEqual([expect.stringMatching(/-B$/)]);
      }
      const first = await user.call("GET", `/${doc.path}?${march}${partyQ()}&limit=2`);
      const mismatch = await user.call("GET", `/${doc.path}?${march}${partyQ()}&limit=2&sort=oldest&cursor=${first.body.nextCursor}`);
      expect(mismatch.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(mismatch.body)).toContain('"path":"cursor"');
      const conflict = await user.call("GET", `/${doc.path}?status=DRAFT&statuses=DRAFT`);
      expect(JSON.stringify(conflict.body)).toContain('"code":"conflict"');
      if (doc.table === "receivable") expect(first.body.total).toBe(8);
    });

    it("IT-DBK-06 daybook-counts: direct SQL equality, zero-fill, All time, party, one statement", async () => {
      const user = await viewer();
      const { result, queries } = await h.measured(() => user.call("GET", `/${doc.path}/daybook-counts?${march}${partyQ()}`));
      expect(result.status).toBe(200);
      expect(queries).toBe(1);
      const expected = { DRAFT: 2, PENDING_APPROVAL: 2, REVISION_REQUESTED: 1, APPROVED: 2, REJECTED: 1 };
      if (doc.party) expect(result.body).toEqual({ counts: expected, total: 8 });
      const ids = inserted.get(doc.path)!;
      const direct = await owner.$queryRawUnsafe<{ status: string; n: number }[]>(
        `SELECT status, count(*)::int AS n FROM "inventory"."${doc.table}" WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL ${doc.provisional ? "AND NOT provisional" : ""} AND doc_date BETWEEN '2079-03-01' AND '2079-03-31' ${doc.party ? `AND "${doc.party.column}" = $2::uuid` : "AND $2::text IS NOT NULL"} GROUP BY status`,
        ids, doc.party ? parties.get(doc.path)!.a : "-",
      );
      if (doc.party) expect(Object.fromEntries(direct.map((row) => [row.status, row.n]))).toEqual(expected);
      else for (const row of direct) expect((result.body.counts as Record<string, number>)[row.status]).toBeGreaterThanOrEqual(row.n);
      if (doc.party) {
        const allTime = await user.call("GET", `/${doc.path}/daybook-counts${partyQ().replace("&", "?")}`);
        expect(allTime.body).toMatchObject({ counts: { REJECTED: 2 }, total: 9 });
        const unknown = await user.call("GET", `/${doc.path}/daybook-counts?${doc.party.key}=${randomUUID()}`);
        expect(unknown.body).toEqual({ counts: { DRAFT: 0, PENDING_APPROVAL: 0, REVISION_REQUESTED: 0, APPROVED: 0, REJECTED: 0 }, total: 0 });
        const list = await user.call("GET", `/${doc.path}?${march}${partyQ()}&statuses=DRAFT,REJECTED`);
        expect(list.body.items).toHaveLength(3); // SA-DBK-17: DRAFT 2 + REJECTED 1
      } else {
        const april = await user.call("GET", `/${doc.path}/daybook-counts?from=2079-04-02&to=2079-04-02`);
        expect(april.body.counts.APPROVED).toBeGreaterThanOrEqual(1);
        const party = await user.call("GET", `/${doc.path}/daybook-counts?customerId=${randomUUID()}`);
        expect(party.status).toBeGreaterThanOrEqual(400);
      }
    });

    it("IT-DBK-06 403 before parse; the route is not shadowed by /:id; validation field errors", async () => {
      const denied = await h.user([`${doc.leaf}:ADD`]);
      expect((await denied.call("GET", `/${doc.path}/daybook-counts?from=bad`)).status).toBe(403);
      const user = await viewer();
      const ok = await user.call("GET", `/${doc.path}/daybook-counts`);
      expect(ok.status).toBe(200);
      const bad = await user.call("GET", `/${doc.path}/daybook-counts?from=2079-03-02&to=2079-03-01`);
      expect(bad.status).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(bad.body)).toContain('"code":"before_from"');
      const statuses = await user.call("GET", `/${doc.path}/daybook-counts?statuses=DRAFT`);
      expect(statuses.status).toBeGreaterThanOrEqual(400);
    });

    it("IT-DBK-07 list = one statement for any page size", async () => {
      const user = await viewer();
      const one = await h.measured(() => user.call("GET", `/${doc.path}?${march}${partyQ()}&limit=1`));
      const many = await h.measured(() => user.call("GET", `/${doc.path}?${march}${partyQ()}&limit=50&sort=oldest`));
      const budget = doc.table === "receivable" ? 2 : 1; // receivable keeps its existing total count
      expect(one.queries).toBe(budget);
      expect(many.queries).toBe(budget);
    });
  });

  it("IT-DBK-05 Load to Stock items carry grandTotal (2 dp) and currency", async () => {
    const user = await h.user(["load-to-stock:VIEW"]);
    const response = await user.call("GET", `/load-to-stock?from=2079-03-01&to=2079-03-31&vendorId=${parties.get("load-to-stock")!.a}`);
    for (const item of response.body.items as { grandTotal: string; currency: string }[]) expect(item).toMatchObject({ grandTotal: "1234.50", currency: "THB" });
  });

  it("IT-DBK-05 Stock Adjustment lineCount from the LATERAL count", async () => {
    const user = await h.user(["stock-adjustment:VIEW"]);
    const response = await user.call("GET", "/stock-adjustment?from=2079-03-15&to=2079-03-15");
    const items = (response.body.items as { docNo: string; lineCount: number }[]).filter((item) => item.docNo.startsWith("DBK-"));
    expect(items.find((item) => item.docNo.endsWith("-S4"))?.lineCount).toBe(2);
    const others = await user.call("GET", "/stock-adjustment?from=2079-03-11&to=2079-03-11");
    for (const item of (others.body.items as { docNo: string; lineCount: number }[]).filter((row) => row.docNo.startsWith("DBK-"))) expect(item.lineCount).toBe(0);
  });
});
