import { describe, expect, it, vi } from "vitest";

/** Tester list 2026-12 #2: stand-ins are written only for UUIDs, at most 500, idempotently, with the stock-photo source. */
const db = vi.hoisted(() => ({ calls: [] as { sql: string; values: unknown[] }[] }));
vi.mock("../../src/database/prisma-client", () => ({
  prisma: { $executeRaw: vi.fn(async (query: { sql: string; values: unknown[] }) => { db.calls.push(query); return 1; }) },
}));

import { registerStockPhotos, STOCK_PHOTO_FILE_SOURCE, stockPhotoUrl } from "../../src/trade-document/memo-photo-ref";

describe("registerStockPhotos", () => {
  it("inserts one stand-in per distinct UUID (ON CONFLICT DO NOTHING) and skips anything else", async () => {
    const A = "00000000-0000-7000-8000-00000000000A";
    await registerStockPhotos([A, A.toLowerCase(), "not-a-uuid", "'; DROP TABLE x; --"]);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0].sql).toContain('ON CONFLICT ("id") DO NOTHING');
    expect(db.calls[0].values).toEqual([STOCK_PHOTO_FILE_SOURCE, [A.toLowerCase()]]);
    await registerStockPhotos(["x"]);
    expect(db.calls).toHaveLength(1);
    expect(stockPhotoUrl(A)).toBe(`/api/inventory/v1/stock/photos/${A}`);
  });
});
