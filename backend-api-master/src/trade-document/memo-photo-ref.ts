import type { Tx } from "../common/persistence";
import { prisma } from "../database/prisma-client";
import { Prisma } from "../generated/prisma/client";

/**
 * sale-own-stock follow-up (owner 2026-11-24, option 2): a document line may REFERENCE the photos of the Memo Receive line behind
 * the Memo Stock it picked (no copy). Security rule: a memo-receive photo file is accepted on a line ONLY when it is a photo of
 * the memo receive line of the Memo Stock the line names (`memoStockId`, or any stock of its `lotKey`); any other file id sent
 * by the client is refused, whatever its source. The document's own uploads keep working unchanged.
 */
export const MEMO_RECEIVE_PHOTO_FILE_SOURCE = "memo_receive.line-photo";
/**
 * Owner 2026-12-24 ("รูปภาพที่อัปโหลดใน PO ไม่แสดงใน PU"): a Purchase line picked from a PO line may REFERENCE that PO line's
 * photos (no copy). Same rule as Memo Stock: a PO photo is accepted on a line ONLY when it is a photo of the PO line the line
 * names (`purchaseOrderLineId`). Equals `PURCHASE_ORDER_PHOTO_SOURCE` (purchase-order.service; kept here to avoid an import cycle).
 */
export const PURCHASE_ORDER_PHOTO_FILE_SOURCE = "purchase_order.line-photo";

/**
 * Tester list 2026-12 #2 (owner 2026-12-24, "reference into the photo list"): a line picked from OUR stock references the stock's
 * photos, which live in inventory. Master keeps a stand-in `stored_files` row per such file (same id, this source, no bytes here),
 * written only for ids inventory itself returned as stock photos (`registerStockPhotos`, called by the From Stock picker), so the
 * existing line photo links, FKs and checks work unchanged; the photo routes hand a stand-in's read to inventory
 * (`/api/inventory/v1/stock/photos/{id}`, which serves stock photos only).
 */
export const STOCK_PHOTO_FILE_SOURCE = "inventory.stock-photo";
export const stockPhotoUrl = (id: string) => `/api/inventory/v1/stock/photos/${id}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stand-ins for stock photo ids inventory returned (≤ 500 per call, idempotent). The size / hash are placeholders: no bytes here. */
export async function registerStockPhotos(ids: readonly string[]): Promise<void> {
  const valid = [...new Set(ids.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))].slice(0, 500);
  if (valid.length === 0) return;
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "partner"."stored_files" ("id", "kind", "bucket", "object_key", "filename", "content_type", "size_bytes", "sha256", "status", "source_type", "source_id", "ready_at")
    SELECT v.id, 'stock-photo-ref', 'files', 'inventory/' || v.id::text, v.id::text, 'image/jpeg', 1, repeat('0', 64), 'ready', ${STOCK_PHOTO_FILE_SOURCE}, v.id::text, now()
    FROM unnest(${valid}::uuid[]) AS v(id)
    ON CONFLICT ("id") DO NOTHING`);
}

export type PhotoLine = { photoIds: readonly string[]; memoStockId?: string | null; lotKey?: string | null; purchaseOrderLineId?: string | null };

/** `memoStockId` / `lotKey` of a Memo Stock line (`M…` lot keys only); an own-stock or manual line references nothing. */
const memoRef = (line: PhotoLine) => ({ memoStockId: line.memoStockId ?? null, lotKey: line.lotKey && line.lotKey.startsWith("M") ? line.lotKey : null });

/**
 * The first bad photo of the lines as `{ line, position }`, or null when every id is a ready file of `ownSource`, a referenced
 * photo of the line's own Memo Stock or of the PO line it was picked from. At most 3 statements for any number of lines (files
 * by id, then one check per reference kind).
 */
export async function findInvalidPhoto(tx: Tx, ownSource: string, lines: readonly PhotoLine[]): Promise<{ line: number; position: number } | null> {
  const ids = [...new Set(lines.flatMap((line) => line.photoIds))];
  if (ids.length === 0) return null;
  const files = await tx.storedFile.findMany({ where: { id: { in: ids }, sourceType: { in: [ownSource, MEMO_RECEIVE_PHOTO_FILE_SOURCE, PURCHASE_ORDER_PHOTO_FILE_SOURCE, STOCK_PHOTO_FILE_SOURCE] }, status: "ready" }, select: { id: true, sourceType: true } });
  const kind = new Map(files.map((file) => [file.id, file.sourceType]));
  const pairs: { index: number; fileId: string; memoStockId: string | null; lotKey: string | null }[] = [];
  const poPairs: { index: number; fileId: string; lineId: string }[] = [];
  let bad: { line: number; position: number } | null = null;
  lines.forEach((line, index) => {
    line.photoIds.forEach((fileId, position) => {
      const source = kind.get(fileId);
      if (!source) {
        bad ??= { line: index, position };
        return;
      }
      if (source === ownSource || source === STOCK_PHOTO_FILE_SOURCE) return;
      if (source === MEMO_RECEIVE_PHOTO_FILE_SOURCE) pairs.push({ index, fileId, ...memoRef(line) });
      else if (line.purchaseOrderLineId) poPairs.push({ index, fileId, lineId: line.purchaseOrderLineId });
      else bad ??= { line: index, position };
    });
  });
  if (bad) return bad;
  const badPo = await firstBadPoPhoto(tx, poPairs, lines);
  if (pairs.length === 0) return badPo;
  const badMemo = await firstBadMemoPhoto(tx, pairs, lines);
  if (!badMemo || !badPo) return badMemo ?? badPo;
  return badMemo.line < badPo.line || (badMemo.line === badPo.line && badMemo.position < badPo.position) ? badMemo : badPo;
}

/** The first PO photo that is not a photo of the PO line its line names (one statement). */
async function firstBadPoPhoto(tx: Tx, pairs: readonly { index: number; fileId: string; lineId: string }[], lines: readonly PhotoLine[]): Promise<{ line: number; position: number } | null> {
  if (pairs.length === 0) return null;
  const values = pairs.map((pair) => Prisma.sql`(${pair.index}::int, ${pair.fileId}::uuid, ${pair.lineId}::uuid)`);
  const ok = await tx.$queryRaw<{ idx: number; file_id: string }[]>(Prisma.sql`
    SELECT v.idx, v.file_id::text AS file_id FROM (VALUES ${Prisma.join(values)}) AS v(idx, file_id, line_id)
    WHERE EXISTS (SELECT 1 FROM "partner"."purchase_order_line_photo" p WHERE p."file_id" = v.file_id AND p."line_id" = v.line_id)`);
  const good = new Set(ok.map((row) => `${row.idx}|${row.file_id}`));
  const missing = pairs.find((pair) => !good.has(`${pair.index}|${pair.fileId}`));
  return missing ? { line: missing.index, position: lines[missing.index].photoIds.indexOf(missing.fileId) } : null;
}

/** The first Memo Receive photo that is not a photo of the line's own Memo Stock (one statement). */
async function firstBadMemoPhoto(tx: Tx, pairs: readonly { index: number; fileId: string; memoStockId: string | null; lotKey: string | null }[], lines: readonly PhotoLine[]): Promise<{ line: number; position: number } | null> {
  const values = pairs.map((pair) => Prisma.sql`(${pair.index}::int, ${pair.fileId}::uuid, ${pair.memoStockId}::uuid, ${pair.lotKey}::varchar)`);
  const ok = await tx.$queryRaw<{ idx: number; file_id: string }[]>(Prisma.sql`
    SELECT v.idx, v.file_id::text AS file_id FROM (VALUES ${Prisma.join(values)}) AS v(idx, file_id, ms, lk)
    WHERE EXISTS (
      SELECT 1 FROM "partner"."memo_receive_line_photo" p JOIN "partner"."memo_stock" s ON s."memo_receive_line_id" = p."line_id"
      WHERE p."file_id" = v.file_id AND ((v.ms IS NOT NULL AND s."id" = v.ms) OR (v.lk IS NOT NULL AND s."lot_key" = v.lk)))`);
  const good = new Set(ok.map((row) => `${row.idx}|${row.file_id}`));
  const missing = pairs.find((pair) => !good.has(`${pair.index}|${pair.fileId}`));
  if (!missing) return null;
  return { line: missing.index, position: lines[missing.index].photoIds.indexOf(missing.fileId) };
}
