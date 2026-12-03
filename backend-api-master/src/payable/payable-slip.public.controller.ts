import { pipeline } from "node:stream/promises";
import { uuidV7 } from "@gms/storage";
import { Controller, Get, HttpCode, HttpStatus, Logger, Param, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { partnerException } from "../common/errors";
import { parseId } from "../common/request";
import { prisma } from "../database/prisma-client";
import { PublicRoute } from "../internal-auth/public.decorator";
import type { MasterContext } from "../master/authorization";
import { MasterTrpcHandler } from "../master/trpc-handler";
import { photoReader, photoUploaderId } from "../quotation/quotation-photo.http";
import { createPhotoStore, isPhotoType, PHOTO_MAX_BYTES, signatureMatches, sizeGuard, type PhotoStore } from "../quotation/quotation-photo.storage";
import { payableErrors, payableSlipInvalid } from "./payable.errors";
import { SLIP_ROUTE, SLIP_SOURCE } from "./payable.service";

/**
 * payable SA rev 2 SA-PA-17 / ADR-0061 D8: the bank-transfer slip binary boundary, on the line-photo chain (main.ts
 * applies live authorization — POST `payable:ADD` or `EDIT` + CSRF, GET `payable:VIEW` or `canApprove` — and a slot of
 * the shared process-wide limiter before any body is buffered). JPEG/PNG ≤ 5 MB with a magic-byte check, stored through
 * `@gms/storage` under `files/payable-slip/`, `stored_files.source_type = 'payable.slip'`, kept permanently (ADR-0030).
 *
 * Read rules: a VIEW holder reads a slip linked to any payable, or an unlinked slip they uploaded themselves; an
 * approver without VIEW reads only a slip linked to a live PENDING_APPROVAL payable. Anything else → 404 / 403.
 */
export const PAYABLE_SLIP_ROUTE = SLIP_ROUTE;
export const PAYABLE_SLIP_MODULE = "payable-slip";

let slipStore: PhotoStore | null = null;
/** Late-bound so tests can replace the storage root before the first use. */
export const payableSlipStore = () => (slipStore ??= createPhotoStore(PAYABLE_SLIP_MODULE));

export async function uploadSlip(context: MasterContext, request: Request, logger: Logger, store: PhotoStore = payableSlipStore()) {
  const actorId = photoUploaderId(context, "payable");
  const contentType = (request.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  const body: unknown = request.body;
  if (!isPhotoType(contentType) || !Buffer.isBuffer(body) || body.length === 0 || body.length > PHOTO_MAX_BYTES || !signatureMatches(contentType, body)) {
    throw payableSlipInvalid();
  }
  const stored = await store.store(body, contentType);
  try {
    const id = uuidV7();
    const now = new Date();
    await prisma.storedFile.create({
      data: {
        id, kind: PAYABLE_SLIP_MODULE, bucket: "files", objectKey: stored.key, filename: stored.key.split("/").at(-1)!, contentType,
        sizeBytes: BigInt(stored.sizeBytes), sha256: stored.sha256, status: "ready", sourceType: SLIP_SOURCE,
        // One ready row per (source_type, source_id): each slip is its own source; the uploader is created_by.
        sourceId: id, createdBy: actorId, createdAt: now, readyAt: now,
      },
    });
    logger.log({ event: "payable.slip_uploaded", actorId, id, sizeBytes: stored.sizeBytes });
    return { fileId: id };
  } catch (error) {
    throw payableErrors.map(error, "slip_upload");
  }
}

type SlipRow = { objectKey: string; contentType: string; createdBy: string | null; linked: boolean; pending: boolean };

export async function streamSlip(context: MasterContext, rawId: string, response: Response, logger: Logger, store: PhotoStore = payableSlipStore()) {
  const { userId, approverOnly } = photoReader(context, "payable");
  const id = parseId(rawId);
  let file: SlipRow | undefined;
  try {
    // One indexed read: the ready file plus whether a payment links it and whether that payable is live and pending.
    [file] = await prisma.$queryRaw<SlipRow[]>`
      SELECT f."object_key" AS "objectKey", f."content_type" AS "contentType", f."created_by" AS "createdBy",
        (pp."id" IS NOT NULL) AS "linked",
        COALESCE(h."status" = 'PENDING_APPROVAL' AND h."deleted_at" IS NULL, false) AS "pending"
      FROM "partner"."stored_files" f
      LEFT JOIN "partner"."payable_payment" pp ON pp."slip_file_id" = f."id"
      LEFT JOIN "partner"."payable" h ON h."id" = pp."payable_id"
      WHERE f."id" = ${id}::uuid AND f."source_type" = ${SLIP_SOURCE} AND f."status" = 'ready'
      LIMIT 1`;
  } catch (error) {
    throw payableErrors.map(error, "slip_read");
  }
  if (approverOnly) {
    if (!file || !file.pending) throw partnerException("PERMISSION_DENIED", HttpStatus.FORBIDDEN);
  } else if (!file || (!file.linked && file.createdBy !== userId)) {
    throw payableErrors.notFound();
  }
  const slip = await store.open(file.objectKey);
  if (!slip) throw payableErrors.notFound();
  // Ids are immutable (a replaced slip gets a new id), so the bytes can be cached.
  response.setHeader("cache-control", "private, max-age=31536000, immutable");
  response.setHeader("content-type", file.contentType);
  response.setHeader("content-length", String(slip.size));
  response.setHeader("content-disposition", "inline");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("content-security-policy", "default-src 'none'; sandbox");
  response.status(HttpStatus.OK);
  try {
    await pipeline(slip.stream, sizeGuard(slip.size), response);
  } catch (error) {
    if (!response.destroyed) response.destroy();
    if ((error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") logger.warn({ event: "payable.slip_stream_failed", id });
  }
}

@Controller("api/v1/payable/slips")
@PublicRoute()
export class PayableSlipPublicController {
  private readonly logger = new Logger("PayableSlip");
  constructor(private readonly auth: MasterTrpcHandler) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async upload(@Req() request: Request) {
    return uploadSlip(await this.auth.createContext(request), request, this.logger);
  }

  @Get(":id")
  async read(@Req() request: Request, @Param("id") rawId: string, @Res() response: Response) {
    return streamSlip(await this.auth.createContext(request), rawId, response, this.logger);
  }
}
