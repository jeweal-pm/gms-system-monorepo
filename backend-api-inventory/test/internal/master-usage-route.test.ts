import { createHash } from "node:crypto";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { createMasterRoutes } from "../../src/internal/master-routes";
import { usageSql } from "../../src/modules/master-usage/usage";
import { errorResponse } from "../../src/platform/http";

/**
 * Tester list 2026-12 #1 "master in use cannot be deleted": `POST /master-data/usage` answers whether any inventory row names a
 * master record. Tables come from the catalog (schema inventory only); ids must be uuids; names are trimmed and lower-cased.
 */
describe("UT-INV-MU master data usage route", () => {
  const token = "t".repeat(40);
  const logger = { error: () => undefined, warn: () => undefined, info: () => undefined } as never;
  const state = { catalog: [] as unknown[][], columns: [] as { schema: string; table: string; column: string }[], sql: [] as unknown[][], used: false };
  const db = {
    $queryRaw: async (...args: unknown[]) => { state.catalog.push(args); return state.columns; },
    $queryRawUnsafe: async (...args: unknown[]) => { state.sql.push(args); return [{ used: state.used }]; },
  } as never;
  const app = new Hono();
  app.route("/", createMasterRoutes({ db, logger, tokenDigest: createHash("sha256").update(token, "utf8").digest() }));
  app.onError((error, c) => errorResponse(c as never, error, logger));
  const post = (body: unknown) => app.request("/master-data/usage", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

  beforeEach(() => Object.assign(state, { catalog: [], columns: [], sql: [], used: false }));

  it("answers used for a location a stock row names (trimmed, lower-cased) and probes only inventory tables", async () => {
    state.columns = [{ schema: "inventory", table: "stock", column: "location" }, { schema: "inventory", table: "stock_transfer_line", column: "to_location" }];
    state.used = true;
    const res = await post({ field: "location", value: " Bangkok " });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await res.json()).toEqual({ used: true });
    expect(state.sql[0]).toEqual([
      'SELECT (EXISTS (SELECT 1 FROM "inventory"."stock" WHERE lower(btrim("location")) = $1) OR EXISTS (SELECT 1 FROM "inventory"."stock_transfer_line" WHERE lower(btrim("to_location")) = $1)) AS used',
      "bangkok",
    ]);
    expect(String((state.catalog[0][0] as TemplateStringsArray).join("?"))).toContain("c.table_schema = 'inventory'");
  });

  it("answers not used without a statement when no table has the column", async () => {
    const res = await post({ field: "customer", value: "01a23ff5-ec6e-706c-a223-7e6dbc795c8f" });
    expect(await res.json()).toEqual({ used: false });
    expect(state.sql).toEqual([]);
  });

  it("refuses an unknown field, a non-uuid id and an empty name", async () => {
    expect((await post({ field: "password", value: "x" })).status).toBe(422);
    expect((await post({ field: "vendor", value: "Tiara" })).status).toBe(422);
    expect((await post({ field: "shape", value: "  " })).status).toBe(422);
  });

  it("usageSql quotes identifiers and casts ids to uuid", () => {
    expect(usageSql("vendor", [{ schema: "inventory", table: 'a"b', column: "vendor_id" }])).toBe('SELECT (EXISTS (SELECT 1 FROM "inventory"."a""b" WHERE "vendor_id" = $1::uuid)) AS used');
    expect(usageSql("vendor", [])).toBeNull();
  });
});
