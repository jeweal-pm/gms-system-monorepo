import { beforeEach, describe, expect, it, vi } from "vitest";
import { okPhotoRefs, photoRefKey } from "../../src/inventory-internal/sale-reads";

/**
 * Owner 2026-12-24 ("ฉันเอาของมาจาก RS-1030 เอามาเข้า sale แต่มันยังไม่มีรูปตามมาใน sale"): a Sale row picked From Reserve /
 * From Memo Out references the photos of that source line. Master confirms a reference only while the file is ready and linked
 * to that exact line; the key matches the one Inventory builds.
 */
const db = vi.hoisted(() => ({ sql: [] as string[], rows: [] as unknown[][] }));
vi.mock("../../src/database/prisma-client", () => ({
  prisma: {
    $queryRaw: vi.fn(async (query: { sql: string }) => {
      db.sql.push(query.sql.replace(/\s+/g, " "));
      return db.rows.shift() ?? [];
    }),
  },
}));

const F = "00000000-0000-7000-8000-0000000000f1";
const L = "00000000-0000-7000-8000-0000000000a1";

describe("Sale photo references to Reserve / Memo Out lines", () => {
  beforeEach(() => {
    db.sql = [];
    db.rows = [];
  });

  it("keys a Reserve line as fileId|R|lineId and a Memo Out line as fileId|O|lineId", () => {
    expect(photoRefKey({ fileId: F, reserveLineId: L })).toBe(`${F}|R|${L}`);
    expect(photoRefKey({ fileId: F, memoOutLineId: L })).toBe(`${F}|O|${L}`);
    expect(photoRefKey({ fileId: F, lotKey: "ML1" })).toBe(`${F}||ML1`);
  });

  it("checks line references against the line photo tables only, in one statement", async () => {
    db.rows = [[{ file_id: F, kind: "R", line_id: L }]];
    await expect(okPhotoRefs([{ fileId: F, reserveLineId: L }, { fileId: F, memoOutLineId: L }])).resolves.toEqual([`${F}|R|${L}`]);
    expect(db.sql).toHaveLength(1);
    expect(db.sql[0]).toContain('"partner"."reserve_line_photo"');
    expect(db.sql[0]).toContain('"partner"."memo_out_line_photo"');
    expect(db.sql[0]).toContain("'ready'");
  });

  it("runs no query when nothing is referenced", async () => {
    await expect(okPhotoRefs([])).resolves.toEqual([]);
    expect(db.sql).toHaveLength(0);
  });
});
