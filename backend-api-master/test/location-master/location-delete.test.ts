import { HttpException } from "@nestjs/common";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LocationMasterService } from "../../src/location-master/location-master.service";

/** Tester list 2026-12 #1: a location any document or stock still names is LOCATION_IN_USE and stays (replaces SA-LM-06). */
const db = vi.hoisted(() => ({ stored: null as { name: string } | null, deleted: 0, inUse: false, checks: [] as unknown[] }));

vi.mock("../../src/common/master-usage", () => ({
  assertNotInUse: vi.fn(async (checks: unknown[], inUse: () => unknown) => { db.checks.push(...checks); if (db.inUse) throw inUse(); }),
}));
vi.mock("../../src/database/prisma-client", () => {
  const location = {
    findUnique: vi.fn(async () => db.stored),
    deleteMany: vi.fn(async () => { db.deleted += 1; return { count: 1 }; }),
  };
  return { prisma: { location, $transaction: vi.fn(async (callback: (tx: unknown) => unknown) => callback({ location })) } };
});

const ID = "00000000-0000-4000-8000-000000000001";
const AT = "2026-12-24T00:00:00.000Z";
const code = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpException) return [error.getStatus(), (error.getResponse() as { error: { code: string } }).error.code];
    throw error;
  }
  return null;
};

beforeEach(() => Object.assign(db, { stored: { name: "Bangkok" }, deleted: 0, inUse: false, checks: [] }));

describe("location delete (UT-LM-IU)", () => {
  it("UT-LM-IU1 a used location is refused with 409 LOCATION_IN_USE and not deleted", async () => {
    db.inUse = true;
    expect(await code(new LocationMasterService().delete("a", ID, AT))).toEqual([409, "LOCATION_IN_USE"]);
    expect(db.checks).toEqual([["location", "Bangkok"]]);
    expect(db.deleted).toBe(0);
  });

  it("UT-LM-IU2 an unused location is deleted; a missing one is 404 before any usage lookup", async () => {
    await expect(new LocationMasterService().delete("a", ID, AT)).resolves.toEqual({ ok: true });
    expect(db.deleted).toBe(1);
    db.stored = null;
    db.checks = [];
    expect(await code(new LocationMasterService().delete("a", ID, AT))).toEqual([404, "LOCATION_NOT_FOUND"]);
    expect(db.checks).toEqual([]);
  });
});
