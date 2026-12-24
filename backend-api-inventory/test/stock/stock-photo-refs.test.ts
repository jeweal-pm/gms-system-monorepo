import { describe, expect, it, vi } from "vitest";
import { checkPhotos } from "../../src/modules/sale/repository";
import { lotGroupRow, lotPhotoIds } from "../../src/modules/stock/lots";

/**
 * Tester list 2026-12 #2 (owner 2026-12-24, "reference into the photo list"): own-stock lots carry their stock photos; a Sale
 * From Stock / From Reserve line may reference them (no copy). Prisma is mocked; SQL text is checked where it matters.
 */
const ROW = {
  lot_key: "OL1", lot: "L", stone_code: "", stone: "Ruby", shape: "", size: "", color: "", clarity: "", cutting: "", quality: "", cer_type: "", cer_no: "",
  location: "Safe", item_note: "", price_unit: "PER_CT", currency_code: "THB", load_id: "x", ref_doc_no: "LS-1", ref_doc_date: "2026-12-01",
  ref_count: 1, on_hand_pcs: 1, on_hand_weight_ct: "1.000", d: "2026-12-01", sale_num: null, sale_den: null,
};

describe("own lot photos", () => {
  it("a lot row lists its stock photo ids (none → [])", () => {
    expect(lotGroupRow({ ...ROW, photo_ids: ["f1", "f2"] }).photoIds).toEqual(["f1", "f2"]);
    expect(lotGroupRow({ ...ROW, photo_ids: null }).photoIds).toEqual([]);
  });

  it("lotPhotoIds reads only own lot keys, resolves OS… keys to their group and drops lots without photos", async () => {
    const STOCK = "00000000-0000-7000-8000-000000000001";
    const queries: string[] = [];
    const db = {
      $queryRaw: vi.fn(async (query: { sql: string }) => {
        queries.push(query.sql);
        if (query.sql.includes("unnest")) return [{ lot_key: "OL1", photo_ids: ["f1"] }, { lot_key: "OL2", photo_ids: [] }];
        return [{ id: STOCK, lot_key: "OL1" }];
      }),
    };
    const photos = await lotPhotoIds(db as never, ["OL1", "OL2", `OS${STOCK}`, "ML-memo"]);
    expect(Object.fromEntries(photos)).toEqual({ OL1: ["f1"], [`OS${STOCK}`]: ["f1"] });
    expect(queries.at(-1)).toContain('"inventory"."stock_photo"');
    expect(await lotPhotoIds(db as never, ["ML-memo"])).toEqual(new Map());
  });
});

describe("Sale line photo check", () => {
  it("accepts an own stock's photo on a stock line, refuses it on a manual line", async () => {
    const tx = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray) => (strings.join("?").includes("stock_photo\" p WHERE p.\"file_id\" = ANY") ? [{ id: "f1" }] : [])),
    };
    await expect(checkPhotos(tx as never, null, "u", [{ photoIds: ["f1"], source: "STOCK", lotKey: "OL1" }])).resolves.toBeUndefined();
    await expect(checkPhotos(tx as never, null, "u", [{ photoIds: ["f1"], source: "MANUAL" }])).rejects.toMatchObject({ code: "SALE_PHOTO_INVALID" });
    await expect(checkPhotos(tx as never, null, "u", [{ photoIds: ["other"], source: "STOCK" }])).rejects.toMatchObject({ code: "SALE_PHOTO_INVALID" });
  });
});

describe("GET /stock/photos/{id} (MergeSplitPhotoService.openStockPhoto)", () => {
  it("serves only a READY file an own stock links; anything else is 404 PHOTO_NOT_FOUND", async () => {
    const { MergeSplitPhotoService } = await import("../../src/modules/merge-split/photos");
    const sql: string[] = [];
    const db = { $queryRaw: vi.fn(async (strings: TemplateStringsArray) => { sql.push(strings.join("?")); return []; }) };
    const limiter = { run: <T>(task: () => Promise<T>) => task() };
    const service = new MergeSplitPhotoService(db as never, "C:/nonexistent-storage-root", limiter as never, limiter as never);
    await expect(service.openStockPhoto("00000000-0000-7000-8000-000000000001")).rejects.toMatchObject({ status: 404, code: "PHOTO_NOT_FOUND" });
    expect(sql[0]).toContain('EXISTS (SELECT 1 FROM "inventory"."stock_photo" p WHERE p."file_id" = f."id")');
    expect(sql[0]).not.toContain("created_by");
  });
});

describe("From Reserve / From Memo Out photo references (tester list 2026-12 #2)", () => {
  it("keys match master's photoRefKey; a manual line references nothing", async () => {
    const { photoRefKey } = await import("../../src/modules/sale/repository");
    expect(photoRefKey({ photoIds: [], source: "RESERVE", reserveLineId: "r1" }, "f")).toBe("f|R|r1");
    expect(photoRefKey({ photoIds: [], source: "MEMO_OUT", memoOutLineId: "o1" }, "f")).toBe("f|O|o1");
    expect(photoRefKey({ photoIds: [], source: "STOCK", lotKey: "ML1" }, "f")).toBe("f||ML1");
    expect(photoRefKey({ photoIds: [], source: "MANUAL" }, "f")).toBeNull();
  });

  it("a Reserve line photo master confirmed is accepted on its From Reserve row only", async () => {
    const tx = { $queryRaw: vi.fn(async () => []) };
    const line = { photoIds: ["f1"], source: "RESERVE", reserveLineId: "r1" };
    await expect(checkPhotos(tx as never, null, "u", [line], new Set(["f1|R|r1"]))).resolves.toBeUndefined();
    await expect(checkPhotos(tx as never, null, "u", [{ ...line, reserveLineId: "r2" }], new Set(["f1|R|r1"]))).rejects.toMatchObject({ code: "SALE_PHOTO_INVALID" });
  });

  it("the preview query names the source line (UUIDs only) and prepare asks master about it", async () => {
    const { previewRefFromQuery } = await import("../../src/modules/sale/photos");
    const { prepareRequest } = await import("../../src/modules/sale/prepare");
    const R = "00000000-0000-7000-8000-00000000000A";
    expect(previewRefFromQuery({ reserveLineId: R })).toEqual({ memoStockId: null, lotKey: null, reserveLineId: R.toLowerCase(), memoOutLineId: null });
    expect(previewRefFromQuery({ reserveLineId: "x" })).toBeUndefined();
    const request = prepareRequest({ customerId: "c", shippingAddressId: "s", invoiceAddressId: "i", currency: "USD", lines: [{ source: "RESERVE", reserveLineId: R, photoIds: ["f1"] }] as never });
    expect(request.photoRefs).toEqual([{ fileId: "f1", reserveLineId: R }]);
  });
});
