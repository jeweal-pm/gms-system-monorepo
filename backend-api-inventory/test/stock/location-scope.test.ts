import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../src/platform/errors";
import {
  assertLinesInScope, assertStocksInScope, inScope, locationForbidden, locationScopeSql, outOfScopeLines, resolveLocationScope, scopeFilter,
} from "../../src/modules/stock/location-scope";

/** ADR-0068 Phase 2 (BE-UL-003): UT-UL-I01…05, the inventory location scope. */
const SAFE = "11111111-1111-4111-8111-111111111111";
const VAULT = "22222222-2222-4222-8222-222222222222";
const master = (rows = [{ id: SAFE, name: " Safe A " }, { id: VAULT, name: "Vault" }]) => ({ locationOptions: vi.fn(async () => rows) });

describe("UT-UL-I01 resolveLocationScope", () => {
  it("Super Admin and `all` are unrestricted without a master call", async () => {
    const m = master();
    expect(await resolveLocationScope({ isSuperAdmin: true, locationKeys: [SAFE] }, m)).toBeNull();
    expect(await resolveLocationScope({ isSuperAdmin: false, locationKeys: ["all"] }, m)).toBeNull();
    expect(m.locationOptions).not.toHaveBeenCalled();
  });

  it("ids become the lower-case trimmed names of ACTIVE master rows; an unknown / inactive id drops out; none → empty", async () => {
    expect([...(await resolveLocationScope({ isSuperAdmin: false, locationKeys: [SAFE, "33333333-3333-4333-8333-333333333333"] }, master()))!]).toEqual(["safe a"]);
    expect((await resolveLocationScope({ isSuperAdmin: false, locationKeys: [] }, master()))!.size).toBe(0);
  });

  it("master down fails closed (the error propagates)", async () => {
    const down = { locationOptions: vi.fn(async () => { throw new AppError(503, "MASTER_UNAVAILABLE"); }) };
    await expect(resolveLocationScope({ isSuperAdmin: false, locationKeys: [SAFE] }, down)).rejects.toMatchObject({ status: 503 });
  });
});

describe("UT-UL-I02 inScope and SQL", () => {
  it("matches case-insensitively after trimming; null = everything", () => {
    expect(inScope(null, "anything")).toBe(true);
    expect(inScope(new Set(["safe a"]), "  SAFE A ")).toBe(true);
    expect(inScope(new Set(["safe a"]), "Vault")).toBe(false);
    expect(inScope(new Set(["safe a"]), undefined)).toBe(false);
  });

  it("binds the names as one array (no user text in SQL); null scope adds nothing", () => {
    const sql = locationScopeSql([" Safe A ", "x'; DROP TABLE stock; --"]);
    expect(sql.sql).toBe(`lower(btrim(s."location")) = ANY(?::text[])`);
    expect(sql.values).toEqual([["safe a", "x'; drop table stock; --"]]);
    expect(scopeFilter(null).sql).toBe("");
  });
});

describe("UT-UL-I03 outOfScopeLines (new or increased lines only)", () => {
  const scope = new Set(["safe a"]);
  const line = (stockUuid: string, location: string, pcs: number, weightCt = "1.000") => ({ stockUuid, location, pcs, weightCt });

  it("a new line outside the scope is refused; inside is fine; unrestricted never refuses", () => {
    expect(outOfScopeLines(scope, [line("a", "Safe A", 1), line("b", "Vault", 1)])).toEqual([{ index: 1, location: "Vault" }]);
    expect(outOfScopeLines(null, [line("b", "Vault", 1)])).toEqual([]);
  });

  it("a stored line kept or reduced stays; increased pcs or weight is refused", () => {
    const stored = [line("b", "Vault", 2, "2.000")];
    expect(outOfScopeLines(scope, [line("b", "Vault", 2, "2.000")], stored)).toEqual([]);
    expect(outOfScopeLines(scope, [line("b", "Vault", 1, "0.500")], stored)).toEqual([]);
    expect(outOfScopeLines(scope, [line("b", "Vault", 3, "2.000")], stored)).toEqual([{ index: 0, location: "Vault" }]);
    expect(outOfScopeLines(scope, [line("b", "Vault", 2, "2.100")], stored)).toEqual([{ index: 0, location: "Vault" }]);
  });

  it("assertLinesInScope throws 422 LOCATION_FORBIDDEN with row errors and details", () => {
    expect(() => assertLinesInScope(scope, [line("b", "Vault", 1)])).toThrow(AppError);
    const error = locationForbidden([{ index: 2, location: "Vault" }]);
    expect(error).toMatchObject({ status: 422, code: "LOCATION_FORBIDDEN" });
    expect(error.details).toEqual({ fieldErrors: [{ path: "lines.2.stockUuid", code: "location_forbidden", params: { location: "Vault" } }], lines: [{ index: 2, location: "Vault" }] });
  });
});

describe("UT-UL-I04 assertStocksInScope (whole-stock documents)", () => {
  it("reads only the new stocks once; a stored stock stays; unrestricted reads nothing", async () => {
    const client = { $queryRaw: vi.fn(async () => [{ id: "b", location: "Vault" }]) };
    await expect(assertStocksInScope(client as never, new Set(["safe a"]), ["a", "b"], new Set(["a"]))).rejects.toMatchObject({ code: "LOCATION_FORBIDDEN", details: { lines: [{ index: 1, location: "Vault" }] } });
    expect(client.$queryRaw).toHaveBeenCalledTimes(1);
    client.$queryRaw.mockClear();
    await assertStocksInScope(client as never, null, ["b"]);
    await assertStocksInScope(client as never, new Set(["safe a"]), ["b"], new Set(["b"]));
    expect(client.$queryRaw).not.toHaveBeenCalled();
  });
});
