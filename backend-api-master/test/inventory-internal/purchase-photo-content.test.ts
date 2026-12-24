import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InventoryInternalService } from "../../src/inventory-internal/inventory-internal.service";

/**
 * Owner 2026-12-24 ("รูปภาพที่อัปโหลดใน PO ไม่แสดงใน PU" / "รูปภาพที่อัปโหลดใน PU แสดงใน load"): a Purchase line's photos include
 * the ones it references from its PO line or Memo Stock; Load to Stock reads them through these internal routes. A file is still
 * served only while a line of an approved, live Purchase links it, and its bytes come from the store of the document that owns it.
 */
const db = vi.hoisted(() => ({ sql: [] as string[], values: [] as unknown[][], rows: [] as unknown[], opened: [] as string[] }));

vi.mock("../../src/database/prisma-client", () => ({
  prisma: {
    $queryRaw: vi.fn(async (query: { sql: string; values: unknown[] }) => {
      db.sql.push(query.sql.replace(/\s+/g, " "));
      db.values.push(query.values);
      return db.rows;
    }),
  },
}));
vi.mock("../../src/quotation/quotation-photo.storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/quotation/quotation-photo.storage")>()),
  createPhotoStore: (module: string) => ({
    store: vi.fn(),
    open: vi.fn(async (key: string) => {
      db.opened.push(`${module}:${key}`);
      return { size: 3, stream: Readable.from([Buffer.from([0x89, 0x50, 0x4e])]) };
    }),
  }),
}));

const FILE = "00000000-0000-7000-8000-000000000001";
const LINE = "00000000-0000-7000-8000-000000000002";
const SOURCES = ["purchase.line-photo", "memo_receive.line-photo", "purchase_order.line-photo"];

beforeEach(() => {
  db.sql = [];
  db.values = [];
  db.rows = [];
  db.opened = [];
});

describe("Purchase line photos for Load to Stock", () => {
  it("line photos list own uploads and referenced PO / Memo Receive photos of an approved purchase line", async () => {
    db.rows = [{ line_id: LINE, file_id: FILE, position: 1, content_type: "image/png", size_bytes: 3n, sha256: "h" }];
    const result = await new InventoryInternalService().linePhotos(LINE);
    expect(result.items).toEqual([{ fileId: FILE, position: 1, contentType: "image/png", sizeBytes: 3, sha256: "h" }]);
    expect(db.sql[0]).toContain(`f."source_type" IN (`);
    expect(db.sql[0]).toContain(`p."status" = 'APPROVED' AND p."deleted_at" IS NULL`);
    expect(db.values[0]).toEqual(expect.arrayContaining(SOURCES));
  });

  it("file bytes come from the store of the document that uploaded the photo; the purchase link is still required", async () => {
    const service = new InventoryInternalService();
    for (const [source, store] of [["purchase.line-photo", "purchase-photo"], ["purchase_order.line-photo", "purchase-order-photo"], ["memo_receive.line-photo", "memo-receive-photo"]]) {
      db.rows = [{ object_key: "k", content_type: "image/png", size_bytes: 3n, sha256: "h", source_type: source }];
      await service.fileContent(FILE);
      expect(db.opened.at(-1)).toBe(`${store}:k`);
    }
    expect(db.sql.at(-1)).toContain(`EXISTS (SELECT 1 FROM "partner"."purchase_line_photo" ph JOIN "partner"."purchase_line" l`);
    expect(db.values.at(-1)).toEqual(expect.arrayContaining(SOURCES));
    db.rows = [];
    await expect(service.fileContent(FILE)).rejects.toMatchObject({ status: 404 });
  });
});
