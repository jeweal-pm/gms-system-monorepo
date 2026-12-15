/* eslint-disable @typescript-eslint/no-explicit-any -- JSON bodies are untyped here */
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { OS_RECEIVABLE_CODES, ReportGuard, runReport, STOCK_CARD_CODES, STOCK_VALUE_CODES } from "../../src/modules/reports/guard";
import {
  mapOsReceivableHistory, mapOsReceivablePage, osReceivableHistorySql, osReceivableOptionsSql, osReceivableOrderBy, osReceivableRowsSql, type OsReceivableDbRow,
} from "../../src/modules/reports/os-receivable/read";
import { registerOsReceivableRoutes } from "../../src/modules/reports/os-receivable/routes";
import { OS_RECEIVABLE_SORTS, osReceivableHistoryQuerySchema, osReceivableOptionsQuerySchema, osReceivableRowsQuerySchema } from "../../src/modules/reports/os-receivable/schemas";
import { AppError } from "../../src/platform/errors";
import type { Db } from "../../src/platform/db";
import { errorResponse, requestContext, type AppEnv } from "../../src/platform/http";
import { createLogger } from "../../src/platform/logger";
import type { Principal } from "../../src/platform/auth/principal";

/**
 * os-receivable testing.md: UT-OR-B01 (query schemas), UT-OR-B02 (SQL builders + mapping), UT-OR-B03 (routes), UT-OR-B04 (guard / failures);
 * SA rev 2: UT-OR-B05 (due range / status schema, options query), UT-OR-B06 (SETTLED mapping, counts all / settled, ranged SQL).
 */
const json = async (response: Response) => (await response.json()) as any;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const issues = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; code: string; params?: unknown }[] } }) =>
  (result.error?.issues ?? []).map((issue) => ({ path: issue.path.map(String).join("."), code: (issue.params as { code?: string } | undefined)?.code ?? issue.code }));

describe("UT-OR-B01 query schemas", () => {
  const rows = (query: Record<string, string | undefined>) => osReceivableRowsQuerySchema.safeParse(query);
  it("defaults: all (rev 2), dueDate asc, page 1, pageSize 25; docDate defaults to desc; explicit dir wins", () => {
    expect(osReceivableRowsQuerySchema.parse({})).toEqual({ q: undefined, customerIds: undefined, status: "all", dueFrom: undefined, dueTo: undefined, sort: "dueDate", dir: "asc", page: 1, pageSize: 25 });
    expect(osReceivableRowsQuerySchema.parse({ sort: "docDate" }).dir).toBe("desc");
    for (const sort of OS_RECEIVABLE_SORTS.filter((key) => key !== "docDate")) expect(osReceivableRowsQuerySchema.parse({ sort }).dir).toBe("asc");
    expect(osReceivableRowsQuerySchema.parse({ sort: "docDate", dir: "asc" }).dir).toBe("asc");
  });
  it("unknown key, bad enums, pageSize 20, page 0 / 201, q > 100 are refused; q is trimmed, blank = absent", () => {
    for (const bad of [{ extra: "1" }, { status: "paid" }, { sort: "ref" }, { dir: "up" }, { pageSize: "20" }, { page: "0" }, { page: "201" }, { q: "x".repeat(101) }, { dueFrom: "2026-13-01", dueTo: "2026-12-01" }]) {
      expect(rows(bad).success, JSON.stringify(bad)).toBe(false);
    }
    expect(issues(rows({ extra: "1" }))[0]?.code).toBe("unrecognized_keys");
    expect(osReceivableRowsQuerySchema.parse({ q: "  SL-1  " }).q).toBe("SL-1");
    expect(osReceivableRowsQuerySchema.parse({ q: "   ", dueFrom: "", dueTo: "" })).toMatchObject({ q: undefined, dueFrom: undefined, dueTo: undefined });
    expect(osReceivableRowsQuerySchema.parse({ page: "200", pageSize: "50" })).toMatchObject({ page: 200, pageSize: 50 });
  });
  it("UT-OR-B05 due range: both or neither (required), dueFrom > dueTo -> dueTo/before_from, 367 days -> dueTo/range_too_long, 366 accepted", () => {
    expect(issues(rows({ dueFrom: "2026-02-01" }))).toEqual([{ path: "dueTo", code: "required" }]);
    expect(issues(rows({ dueTo: "2026-02-01" }))).toEqual([{ path: "dueFrom", code: "required" }]);
    expect(issues(rows({ dueFrom: "2026-02-01", dueTo: " " }))).toEqual([{ path: "dueTo", code: "required" }]);
    expect(issues(rows({ dueFrom: "2026-02-01", dueTo: "2026-01-01" }))).toEqual([{ path: "dueTo", code: "before_from" }]);
    expect(issues(rows({ dueFrom: "2025-01-01", dueTo: "2026-01-03" }))).toEqual([{ path: "dueTo", code: "range_too_long" }]);
    expect(rows({ dueFrom: "2025-01-01", dueTo: "2026-01-02" }).success).toBe(true);
    expect(osReceivableRowsQuerySchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-01" })).toMatchObject({ dueFrom: "2026-12-01", dueTo: "2026-12-01", status: "all" });
    expect(issues(rows({ dueFrom: "2026-02-30", dueTo: "2026-03-01" })).map((issue) => issue.path)).toEqual(["dueFrom"]);
  });
  it("UT-OR-B05 revision 1 from / to are refused as unrecognized_keys; status all / settled accepted", () => {
    for (const bad of [{ from: "2026-01-01" }, { to: "2026-01-01" }, { from: "2026-01-01", to: "2026-02-01" }]) {
      expect(issues(rows(bad))[0]?.code, JSON.stringify(bad)).toBe("unrecognized_keys");
    }
    for (const status of ["all", "notSettled", "overdue", "open", "dueIn7Days", "settled"]) expect(osReceivableRowsQuerySchema.parse({ status }).status).toBe(status);
  });
  it("UT-OR-B05 options query: strict, same range rules, empty = no range", () => {
    const options = (query: Record<string, string>) => osReceivableOptionsQuerySchema.safeParse(query);
    expect(osReceivableOptionsQuerySchema.parse({})).toEqual({ dueFrom: undefined, dueTo: undefined });
    expect(osReceivableOptionsQuerySchema.parse({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })).toEqual({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(issues(options({ dueFrom: "2026-12-01" }))).toEqual([{ path: "dueTo", code: "required" }]);
    expect(issues(options({ dueFrom: "2026-12-31", dueTo: "2026-12-01" }))).toEqual([{ path: "dueTo", code: "before_from" }]);
    expect(issues(options({ dueFrom: "2025-01-01", dueTo: "2026-01-03" }))).toEqual([{ path: "dueTo", code: "range_too_long" }]);
    expect(issues(options({ from: "2026-12-01" }))[0]?.code).toBe("unrecognized_keys");
    expect(issues(options({ status: "all" }))[0]?.code).toBe("unrecognized_keys");
  });
  it("customerIds: comma list, de-duplicated, <= 50, each a uuid", () => {
    expect(osReceivableRowsQuerySchema.parse({ customerIds: `${uuid(1)}, ${uuid(2)},${uuid(1).toUpperCase()}` }).customerIds).toEqual([uuid(1), uuid(2)]);
    expect(issues(rows({ customerIds: `${uuid(1)},nope` }))).toEqual([{ path: "customerIds", code: "invalid" }]);
    expect(issues(rows({ customerIds: Array.from({ length: 51 }, (_, i) => uuid(i)).join(",") }))).toEqual([{ path: "customerIds", code: "too_many" }]);
    expect(rows({ customerIds: Array.from({ length: 50 }, (_, i) => uuid(i)).join(",") }).success).toBe(true);
    expect(osReceivableRowsQuerySchema.parse({ customerIds: "" }).customerIds).toBeUndefined();
  });
  it("saleIds: required, 1..25 uuids, de-duplicated, request order kept; unknown keys refused", () => {
    const history = (query: Record<string, string>) => osReceivableHistoryQuerySchema.safeParse(query);
    expect(issues(history({}))).toEqual([{ path: "saleIds", code: "required" }]);
    expect(issues(history({ saleIds: " , " }))).toEqual([{ path: "saleIds", code: "required" }]);
    expect(issues(history({ saleIds: "x" }))).toEqual([{ path: "saleIds", code: "invalid" }]);
    expect(issues(history({ saleIds: Array.from({ length: 26 }, (_, i) => uuid(i)).join(",") }))).toEqual([{ path: "saleIds", code: "too_many" }]);
    expect(osReceivableHistoryQuerySchema.parse({ saleIds: `${uuid(3)},${uuid(1)},${uuid(3)}` }).saleIds).toEqual([uuid(3), uuid(1)]);
    expect(history({ saleIds: Array.from({ length: 25 }, (_, i) => uuid(i)).join(",") }).success).toBe(true);
    expect(history({ saleIds: uuid(1), page: "1" }).success).toBe(false);
  });
});

describe("UT-OR-B02 SQL builders and mapping", () => {
  const params = { status: "all" as const, sort: "dueDate" as const, dir: "asc" as const, page: 1, pageSize: 25 };
  it("order map: key, doc_no, id in one direction; company-value sorts NULLS LAST both ways", () => {
    expect(osReceivableOrderBy("dueDate", "asc")).toBe('"due_date" ASC, "doc_no" ASC, "id" ASC');
    expect(osReceivableOrderBy("docNo", "desc")).toBe('"doc_no" DESC, "id" DESC');
    expect(osReceivableOrderBy("customer", "asc")).toBe('"customer_name_snapshot" ASC, "doc_no" ASC, "id" ASC');
    for (const sort of ["amount", "received", "balance"] as const) {
      expect(osReceivableOrderBy(sort, "asc")).toContain("ASC NULLS LAST");
      expect(osReceivableOrderBy(sort, "desc")).toContain("DESC NULLS LAST");
    }
  });
  it("binds every user value; LIKE metacharacters escaped; open predicate in the base scan; status filter after counts", () => {
    const sql = osReceivableRowsSql({ ...params, q: "a%_\\'; DROP", customerIds: [uuid(1)], status: "overdue", page: 3, pageSize: 10 }, "THB");
    expect(sql.sql).not.toContain("DROP");
    expect(sql.values).toEqual(expect.arrayContaining(["%a\\%\\_\\\\'; DROP%", [uuid(1)], "THB", 10, 20]));
    expect(sql.sql).not.toContain('"due_date" BETWEEN');
    expect(sql.sql).toContain(`s."status" = 'APPROVED' AND s."deleted_at" IS NULL AND NOT s."provisional" AND s."received_amount" < s."grand_total"`);
    expect(sql.sql).toContain('l."stone_code" ILIKE');
    expect(sql.sql.indexOf("c AS (")).toBeLessThan(sql.sql.indexOf('WHERE NOT "settled" AND "overdue_days" > 0)'));
    expect(sql.sql).toContain("AT TIME ZONE 'Asia/Bangkok'");
    for (const [status, text] of [
      ["open", 'WHERE NOT "settled" AND "overdue_days" <= 0)'], ["dueIn7Days", 'WHERE NOT "settled" AND "overdue_days" BETWEEN -7 AND 0)'],
      ["notSettled", 'WHERE NOT "settled")'], ["settled", 'WHERE "settled")'], ["all", "WHERE true)"],
    ] as const) {
      expect(osReceivableRowsSql({ ...params, status }, null).sql).toContain(text);
    }
  });
  it("receivables and options statements: live receivable statuses only, <= 101 per Sale, options <= 1000", () => {
    const history = osReceivableHistorySql([uuid(1)]);
    expect(history.sql).toContain("('APPROVED', 'PENDING_APPROVAL', 'REVISION_REQUESTED')");
    expect(history.sql).toContain('h."deleted_at" IS NULL');
    expect(history.values).toEqual([[uuid(1)], 101]);
    expect(osReceivableOptionsSql().values).toEqual([1000]);
    expect(osReceivableOptionsSql().sql).not.toContain("UNION");
  });
  it("UT-OR-B06 ranged SQL: approved live non-provisional, total > 0, due date in the bound range (open and settled) in the base scan; options UNION", () => {
    const sql = osReceivableRowsSql({ ...params, dueFrom: "2026-12-01", dueTo: "2026-12-31" }, "THB");
    expect(sql.sql).toContain(`s."status" = 'APPROVED' AND s."deleted_at" IS NULL AND NOT s."provisional" AND s."grand_total" > 0 AND s."due_date" BETWEEN`);
    expect(sql.sql).not.toContain(`s."received_amount" < s."grand_total"`);
    expect(sql.sql).toContain(`(s."received_amount" >= s."grand_total") AS "settled"`);
    expect(sql.values).toEqual(expect.arrayContaining(["2026-12-01", "2026-12-31"]));
    expect(sql.sql.indexOf('"due_date" BETWEEN')).toBeLessThan(sql.sql.indexOf("c AS ("));
    const options = osReceivableOptionsSql({ dueFrom: "2026-12-01", dueTo: "2026-12-31" });
    expect(options.sql).toContain("UNION ALL");
    expect(options.sql).toContain(`s."received_amount" < s."grand_total"`);
    expect(options.sql).toContain(`s."received_amount" >= s."grand_total"`);
    expect(options.values).toEqual(["2026-12-01", "2026-12-31", 1000]);
  });
  const base: OsReceivableDbRow = {
    c_all: 4, c_not_settled: 3, c_overdue: 1, c_open: 2, c_due7: 1, c_settled: 1, total: 2, excluded_no_rate: 1, t_amount: "35000", t_received: "14000.5", t_pending: "3500", t_balance: "20999.5", as_of: "2026-12-03",
    sale_id: "s1", doc_no: "SL-1", doc_date: "2026-12-01", due_date: "2026-12-31", ref: "", overdue_days: -28, customer_id: "c1", customer_code_snapshot: "C001",
    customer_name_snapshot: "Siam", line_count: 3, currency_code: "USD", sync_state: "IDLE", settled: false, rate: "35", amount_doc: "1000", received_doc: "400", pending_doc: "100",
    balance_doc: "600", amount: "35000", balance: "21000", received: "14000", pending: "3500", first_stone_code: "RB-1", extra_stone_codes: 1, receivable_count: 2,
  };
  it("row mapping: 2 dp money, 6 dp rate, signed overdueDays -> status, syncPending, null company values", () => {
    const page = mapOsReceivablePage([base, { ...base, sale_id: "s2", overdue_days: 1, rate: null, amount: null, balance: null, received: null, pending: null, sync_state: "SYNCING", first_stone_code: null, extra_stone_codes: 0 }], { page: 1, pageSize: 25 }, "THB");
    expect(page.items[0]).toEqual({
      saleId: "s1", docNo: "SL-1", docDate: "2026-12-01", dueDate: "2026-12-31", ref: "", overdueDays: -28, status: "OPEN", customerId: "c1", customerCode: "C001", customerName: "Siam",
      lineCount: 3, firstStoneCode: "RB-1", extraStoneCodes: 1, currency: "USD", rate: "35.000000", amountDoc: "1000.00", receivedDoc: "400.00", pendingDoc: "100.00", balanceDoc: "600.00",
      amount: "35000.00", balance: "21000.00", received: "14000.00", pending: "3500.00", receivableCount: 2, syncPending: false,
    });
    expect(page.items[1]).toMatchObject({ status: "OVERDUE", overdueDays: 1, rate: null, amount: null, balance: null, received: null, pending: null, syncPending: true, firstStoneCode: "" });
    expect(page.summary).toEqual({ asOf: "2026-12-03", companyCurrency: "THB", counts: { all: 4, notSettled: 3, overdue: 1, open: 2, dueIn7Days: 1, settled: 1 }, totals: { amount: "35000.00", received: "14000.50", pending: "3500.00", balance: "20999.50" }, excludedNoRate: 1 });
    expect(page.items[0].status).toBe("OPEN");
    expect(mapOsReceivablePage([{ ...base, overdue_days: 0 }], { page: 1, pageSize: 25 }, null).items[0].status).toBe("OPEN");
  });
  it("UT-OR-B06 SETTLED row: status precedence SETTLED > OVERDUE > OPEN; balance 0, received = amount, pending 0", () => {
    const settled = { ...base, settled: true, overdue_days: 5, received_doc: "1000", pending_doc: "0", balance_doc: "0", balance: "0", received: "35000", pending: "0" };
    expect(mapOsReceivablePage([settled], { page: 1, pageSize: 25 }, "THB").items[0]).toMatchObject({
      status: "SETTLED", overdueDays: 5, amountDoc: "1000.00", receivedDoc: "1000.00", pendingDoc: "0.00", balanceDoc: "0.00", amount: "35000.00", received: "35000.00", balance: "0.00", pending: "0.00",
    });
    expect(mapOsReceivablePage([{ ...settled, overdue_days: -3 }], { page: 1, pageSize: 25 }, "THB").items[0].status).toBe("SETTLED");
    expect(mapOsReceivablePage([{ ...base, settled: false, overdue_days: 5 }], { page: 1, pageSize: 25 }, "THB").items[0].status).toBe("OVERDUE");
  });
  it("empty page -> items [] with the summary and real total", () => {
    const page = mapOsReceivablePage([{ ...base, sale_id: null }], { page: 9, pageSize: 50 }, null);
    expect(page).toMatchObject({ items: [], total: 2, page: 9, pageSize: 50, summary: { counts: { all: 4, notSettled: 3, settled: 1 }, companyCurrency: null } });
  });
  it("history mapping: per Sale in row order, Sale without receivables answered, > 100 -> 100 + truncated", () => {
    const line = (sale: string, n: number) => ({ sale_id: sale, ord: 1, receivable_id: `r${n}`, doc_no: `RC-${n}`, doc_date: "2026-12-01", status: "APPROVED" as const, received_amount: "10", received_amount_doc: "1", remark: "" });
    const rows = [...Array.from({ length: 101 }, (_, i) => line("a", i)), { ...line("b", 0), receivable_id: null }];
    const mapped = mapOsReceivableHistory(rows);
    expect(mapped.items.map((item) => [item.saleId, item.receivables.length, item.truncated])).toEqual([["a", 100, true], ["b", 0, false]]);
    expect(mapped.items[0].receivables[0]).toEqual({ receivableId: "r0", docNo: "RC-0", docDate: "2026-12-01", status: "APPROVED", receivedAmount: "10.00", receivedAmountDoc: "1.00", remark: "" });
  });
});

function routeApp(grants: string[], options: { db?: Partial<Db>; currency?: () => Promise<string | null>; guard?: ReportGuard } = {}) {
  const logger = createLogger("silent");
  const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: vi.fn(async () => []) }));
  const db = { $transaction: transaction, ...options.db } as unknown as Db;
  const companyCurrency = vi.fn(options.currency ?? (async () => "THB"));
  const app = new Hono<AppEnv>();
  app.use("*", requestContext(logger));
  app.onError((error, c) => errorResponse(c, error, logger));
  app.use("*", async (c, next) => {
    c.set("principal", { userId: "u", sessionId: "s", isSuperAdmin: false, grants: new Set(grants), displayName: null, accessExpiresAt: null, locationKeys: ["all"] } satisfies Principal);
    await next();
  });
  registerOsReceivableRoutes(app, { db, master: { companyCurrency }, guard: options.guard ?? new ReportGuard() });
  return { app, transaction, companyCurrency };
}

describe("UT-OR-B03 routes", () => {
  it("403 PERMISSION_DENIED before any DB / master call without outstanding-receivable:VIEW (sale / receivable VIEW do not grant it)", async () => {
    for (const grants of [[], ["sale:VIEW", "receivable:VIEW", "receivable:APPROVE"], ["outstanding-receivable:PRINT"]]) {
      const { app, transaction, companyCurrency } = routeApp(grants);
      for (const path of ["/os-receivable/options", "/os-receivable/rows", `/os-receivable/receivables?saleIds=${uuid(1)}`]) {
        const response = await app.request(path);
        expect(response.status, `${grants.join()} ${path}`).toBe(403);
        expect((await json(response)).error.code).toBe("PERMISSION_DENIED");
      }
      expect(transaction).not.toHaveBeenCalled();
      expect(companyCurrency).not.toHaveBeenCalled();
    }
  });
  it("200 with no-store; 422 VALIDATION_ERROR before master / DB", async () => {
    const { app, transaction, companyCurrency } = routeApp(["outstanding-receivable:VIEW"]);
    const ok = await app.request("/os-receivable/rows");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await json(ok)).toMatchObject({ items: [], total: 0, page: 1, pageSize: 25, summary: { companyCurrency: "THB" } });
    expect(await (await app.request("/os-receivable/options")).json()).toEqual({ companyCurrency: "THB", customers: [] });
    expect(await (await app.request(`/os-receivable/receivables?saleIds=${uuid(1)}`)).json()).toEqual({ items: [] });
    transaction.mockClear();
    companyCurrency.mockClear();
    const bad = await app.request("/os-receivable/rows?pageSize=20");
    expect(bad.status).toBe(422);
    expect((await json(bad)).error).toMatchObject({ code: "VALIDATION_ERROR", details: { fieldErrors: [{ path: "pageSize" }] } });
    const range = await app.request("/os-receivable/rows?dueFrom=2026-02-01&dueTo=2026-01-01");
    expect((await json(range)).error.details.fieldErrors).toEqual([{ path: "dueTo", code: "before_from" }]);
    const oneSide = await app.request("/os-receivable/rows?dueFrom=2026-02-01");
    expect((await json(oneSide)).error.details.fieldErrors).toEqual([{ path: "dueTo", code: "required" }]);
    const old = await app.request("/os-receivable/rows?from=2026-01-01");
    expect(old.status).toBe(422);
    const optionsBad = await app.request("/os-receivable/options?dueTo=2026-01-01");
    expect(optionsBad.status).toBe(422);
    expect((await json(optionsBad)).error.details.fieldErrors).toEqual([{ path: "dueFrom", code: "required" }]);
    expect((await app.request("/os-receivable/options?extra=1")).status).toBe(422);
    const many = await app.request(`/os-receivable/receivables?saleIds=${Array.from({ length: 26 }, (_, i) => uuid(i)).join(",")}`);
    expect((await json(many)).error.details.fieldErrors).toEqual([{ path: "saleIds", code: "too_many" }]);
    const repeated = await app.request("/os-receivable/rows?q=a&q=b");
    expect(repeated.status).toBe(422);
    expect(transaction).not.toHaveBeenCalled();
    expect(companyCurrency).not.toHaveBeenCalled();
  });
});

describe("UT-OR-B04 guard and failures", () => {
  it("codes; a third concurrent report among the four waits, then OS_RECEIVABLE_BUSY + Retry-After 2", async () => {
    expect(OS_RECEIVABLE_CODES).toEqual({ busy: "OS_RECEIVABLE_BUSY", timeout: "OS_RECEIVABLE_TIMEOUT" });
    const guard = new ReportGuard(2, 20);
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const first = guard.run(() => hold, STOCK_CARD_CODES.busy);
    const second = guard.run(() => hold, STOCK_VALUE_CODES.busy);
    const { app } = routeApp(["outstanding-receivable:VIEW"], { guard });
    const response = await app.request("/os-receivable/rows");
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("2");
    expect((await json(response)).error).toMatchObject({ code: "OS_RECEIVABLE_BUSY", details: { retryAfterSeconds: 2 } });
    release();
    await Promise.all([first, second]);
    // a waiter that gets the slot within 250 ms runs
    const slow = new ReportGuard(1, 200);
    let free!: () => void;
    const busy = slow.run(() => new Promise<void>((resolve) => { free = resolve; }));
    const waiting = slow.run(async () => "ran", OS_RECEIVABLE_CODES.busy);
    setTimeout(() => free(), 20);
    await expect(waiting).resolves.toBe("ran");
    await busy;
  });
  it("workMem (SA-OR-15 / R2-D7): allowed value set transaction-local after the SET; absent -> unchanged; unknown value refused before work", async () => {
    const recorder = () => {
      const seen: { sql: string; values: unknown[] }[] = [];
      const db = { $transaction: async (work: (tx: unknown) => Promise<unknown>) => work({ $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => { seen.push({ sql: strings.join("?"), values }); return []; } }) } as unknown as Db;
      return { seen, db };
    };
    const withMem = recorder();
    await runReport(withMem.db, new ReportGuard(), { codes: OS_RECEIVABLE_CODES, noJit: true, workMem: "16MB" }, async () => 1);
    expect(withMem.seen).toHaveLength(2);
    expect(withMem.seen[0].sql).toContain("set_config('jit', 'off', true)");
    expect(withMem.seen[1]).toEqual({ sql: "SELECT set_config('work_mem', ?, true)", values: ["16MB"] }); // is_local = true -> transaction-local
    const without = recorder();
    await runReport(without.db, new ReportGuard(), { codes: OS_RECEIVABLE_CODES, noJit: true }, async () => 1);
    expect(without.seen).toHaveLength(1);
    expect(without.seen[0].sql).not.toContain("work_mem");
    const bad = recorder();
    const work = vi.fn(async () => 1);
    await expect(runReport(bad.db, new ReportGuard(), { workMem: "1GB" as "16MB" }, work)).rejects.toThrow("Unsupported report work_mem");
    expect(work).not.toHaveBeenCalled();
  });
  it("routes: rows / options use workMem 16MB only with a due range; receivables never", async () => {
    const seen: string[][] = [];
    const transaction = vi.fn(async (work: (tx: unknown) => Promise<unknown>) => {
      const calls: string[] = [];
      seen.push(calls);
      return work({ $queryRaw: vi.fn(async (strings: TemplateStringsArray | { sql: string }) => { calls.push("sql" in strings ? "data" : strings.join("?")); return []; }) });
    });
    const { app } = routeApp(["outstanding-receivable:VIEW"], { db: { $transaction: transaction } as unknown as Partial<Db> });
    const range = "dueFrom=2026-12-01&dueTo=2026-12-31";
    for (const path of [`/os-receivable/rows?${range}`, `/os-receivable/options?${range}`, "/os-receivable/rows", "/os-receivable/options", `/os-receivable/receivables?saleIds=${uuid(1)}`]) {
      expect((await app.request(path)).status, path).toBe(200);
    }
    const usesWorkMem = seen.map((calls) => calls.some((sql) => sql.includes("work_mem")));
    expect(usesWorkMem).toEqual([true, true, false, false, false]);
  });
  it("57014 -> OS_RECEIVABLE_TIMEOUT without raw text", async () => {
    const db = { $transaction: async () => { throw Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }); } } as unknown as Db;
    const error = await runReport(db, new ReportGuard(), { codes: OS_RECEIVABLE_CODES }, async () => 1).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ status: 503, code: "OS_RECEIVABLE_TIMEOUT", details: { limitSeconds: 5 } });
    const { app } = routeApp(["outstanding-receivable:VIEW"], { db: { $transaction: db.$transaction } });
    const response = await app.request("/os-receivable/rows");
    const text = await response.text();
    expect(response.status).toBe(503);
    expect(text).toContain("OS_RECEIVABLE_TIMEOUT");
    expect(text).not.toContain("canceling");
  });
  it("master failure with no copy -> 503 MASTER_UNAVAILABLE and no transaction opened (rows, options); receivables do not read master", async () => {
    const { app, transaction } = routeApp(["outstanding-receivable:VIEW"], { currency: async () => { throw new AppError(503, "MASTER_UNAVAILABLE", undefined, { "Retry-After": "5" }); } });
    for (const path of ["/os-receivable/rows", "/os-receivable/options"]) {
      const response = await app.request(path);
      expect(response.status).toBe(503);
      expect((await json(response)).error.code).toBe("MASTER_UNAVAILABLE");
    }
    expect(transaction).not.toHaveBeenCalled();
    expect((await app.request(`/os-receivable/receivables?saleIds=${uuid(1)}`)).status).toBe(200);
  });
});
