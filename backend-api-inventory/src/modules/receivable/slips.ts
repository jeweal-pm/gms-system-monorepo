import { Readable } from "node:stream";
import { buildKey, createStorage, uuidV7, type StorageDriver } from "@gms/storage";
import { AppError } from "../../platform/errors";
import type { Db } from "../../platform/db";
import { PHOTO_MAX_BYTES, sizeGuard, sniffType, type Limiter } from "../load-to-stock/photos";
import { RECEIVABLE_SLIP_SOURCE } from "./repository";

/**
 * Receivable bank-transfer slips (receivable SA rev 1 SA-RC-17, ADR-0062 D8, ADR-0030; BE-RC-007): optional, JPEG / PNG
 * ≤ 5 MiB checked by signature, multipart field `file` (inventory convention), written only under `files/receivable-slip/`
 * through `@gms/storage` (the inventory storage root, shared key builder), metadata in `inventory.stored_file`
 * (`source_type` `receivable.slip`). No delete API: replacing / removing a slip, editing or deleting the receivable only
 * unlinks it; bytes and metadata are kept. Transfers share the process limiters (≤ 3 uploads, ≤ 6 downloads).
 */
export const SLIP_MODULE = "receivable-slip";

export class ReceivableSlipService {
  private readonly storage: StorageDriver;

  constructor(private readonly db: Db, storageRoot: string, readonly writes: Limiter, readonly reads: Limiter) {
    this.storage = createStorage(storageRoot, { writePrefixes: [SLIP_MODULE], readPrefixes: [SLIP_MODULE] });
  }

  /**
   * `POST /receivable/slips`. The caller holds a `writes` slot from BEFORE the multipart body is parsed (routes.ts), so at
   * most 3 bodies are buffered per process. The type is sniffed from the first bytes; the file is streamed to storage.
   */
  async uploadHeld(actorId: string, file: File | null): Promise<{ id: string }> {
    if (!file || typeof file.stream !== "function") throw new AppError(400, "BAD_REQUEST");
    if (file.size === 0 || file.size > PHOTO_MAX_BYTES) throw new AppError(413, "PHOTO_TOO_LARGE");
    const type = sniffType(new Uint8Array(await file.slice(0, 8).arrayBuffer()));
    if (!type) throw new AppError(415, "PHOTO_TYPE_INVALID");
    const id = uuidV7();
    const key = buildKey({ module: SLIP_MODULE, ext: type === "image/png" ? "png" : "jpg" });
    const body = Readable.fromWeb(file.stream() as unknown as import("node:stream/web").ReadableStream).pipe(sizeGuard(PHOTO_MAX_BYTES));
    const stored = await this.storage.putStream("files", key, body, { contentType: type, contentLength: file.size });
    await this.db.stored_file.create({ data: {
      id, bucket: "files", object_key: stored.key, filename: key.split("/").pop()!, content_type: type, size_bytes: BigInt(stored.size), sha256: stored.sha256,
      status: "ready", source_type: RECEIVABLE_SLIP_SOURCE, source_id: id, created_by: actorId, ready_at: new Date(),
    } });
    return { id };
  }

  /**
   * `GET /receivable/slips/{id}` (receivable VIEW; approvers hold VIEW too): a READY slip linked to a receivable payment, or
   * the caller's own unlinked upload; anything else → 404 (never reveals another user's unlinked file). One statement.
   */
  async open(actorId: string, id: string): Promise<{ contentType: string; size: number; stream: Readable }> {
    const [file] = await this.db.$queryRaw<{ object_key: string; content_type: string; size_bytes: bigint }[]>`
      SELECT f."object_key", f."content_type", f."size_bytes" FROM "inventory"."stored_file" f
      WHERE f."id" = ${id}::uuid AND f."status" = 'ready' AND f."source_type" = ${RECEIVABLE_SLIP_SOURCE} AND f."bucket" = 'files'
        AND (EXISTS (SELECT 1 FROM "inventory"."receivable_payment" p WHERE p."slip_file_id" = f."id")
          OR (f."created_by" = ${actorId} AND NOT EXISTS (SELECT 1 FROM "inventory"."receivable_payment" p WHERE p."slip_file_id" = f."id")))
      LIMIT 1`;
    if (!file || !file.object_key.startsWith(`${SLIP_MODULE}/`)) throw new AppError(404, "PHOTO_NOT_FOUND");
    const size = Number(file.size_bytes);
    let stream: Readable;
    try { stream = await this.storage.get("files", file.object_key); } catch { throw new AppError(404, "PHOTO_NOT_FOUND"); }
    return { contentType: file.content_type, size, stream: stream.pipe(sizeGuard(size)) };
  }
}
