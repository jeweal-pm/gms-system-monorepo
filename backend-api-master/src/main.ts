import "reflect-metadata";
import express, { type ErrorRequestHandler, type RequestHandler } from "express";
import { NestFactory } from "@nestjs/core";
import { Logger } from "nestjs-pino";
import { AppModule } from "./app.module";
import { LOGO_MAX_BYTES, LOGO_TYPES } from "./company-profile/company-profile.schemas";
import { errorBody } from "./common/errors";
import { loadDatabaseUrl, loadServiceTokenDigest } from "./config";
import { serviceTokenMatches } from "./internal-auth/service-token.guard";
import { MasterTrpcHandler } from "./master/trpc-handler";
import { createPublicLogoAccessCheck, publicLogoMethodCheck } from "./company-profile/company-logo.http";
import { createPhotoAccessCheck, photoMethodCheck, QUOTATION_PHOTO_ROUTE, sharedPhotoLimiters } from "./quotation/quotation-photo.http";
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from "./quotation/quotation-photo.storage";
import { MEMO_RECEIVE_PHOTO_ROUTE } from "./trade-document/memo-receive-photo.public.controller";
import { PURCHASE_ORDER_PHOTO_ROUTE } from "./purchase-order/purchase-order-photo.public.controller";
import { LINE_PHOTO_DOCUMENTS } from "./trade-document/line-photos";
import { PAYABLE_SLIP_ROUTE } from "./payable/payable-slip.public.controller";
import { createNotificationStreamGate, NOTIFICATION_STREAM_ROUTE } from "./notification/notification-stream";
import type { MasterMenu } from "./master/authorization";

/** Maps body-parser failures to the partner envelope (413 over 256 KB, 400 malformed JSON). */
const bodyErrorHandler: ErrorRequestHandler = (error: unknown, _request, response, next) => {
  const status = typeof error === "object" && error !== null ? Number((error as { status?: unknown }).status) : NaN;
  if (status === 413) {
    response.status(413).json(errorBody("PAYLOAD_TOO_LARGE"));
    return;
  }
  if (status === 415) {
    response.status(415).json(errorBody("UNSUPPORTED_MEDIA_TYPE"));
    return;
  }
  if (status === 400) {
    response.status(400).json(errorBody("VALIDATION_ERROR", [{ path: "(body)", code: "invalid_json" }]));
    return;
  }
  next(error);
};

/** Company logo route only (company-profile SA-CP-04): checks the token before buffering up to 10 MB. */
const LOGO_ROUTE = "/internal/v1/company-profile/logo";
const PUBLIC_LOGO_ROUTE = "/api/v1/company-profile/logo";

function logoTokenCheck(expected: Buffer): RequestHandler {
  return (request, response, next) => {
    if (request.method === "PUT" && !serviceTokenMatches(request.headers.authorization, expected)) {
      response.status(401).json(errorBody("UNAUTHORIZED"));
      return;
    }
    next();
  };
}

/** The public browser route uses the user's live auth/grant context, not the internal service token. */
async function bootstrap() {
  // Fail fast before opening the port (ADR-0018 §1, infra D3).
  const tokenDigest = loadServiceTokenDigest();
  loadDatabaseUrl();
  const app = await NestFactory.create(AppModule, { bodyParser: false, bufferLogs: true });
  app.useLogger(app.get(Logger));
  app.enableShutdownHooks();
  const expressApp = app.getHttpAdapter().getInstance();
  const masterTrpc = app.get(MasterTrpcHandler);
  expressApp.disable("x-powered-by");
  expressApp.use(LOGO_ROUTE, logoTokenCheck(tokenDigest), express.raw({ type: [...LOGO_TYPES], limit: LOGO_MAX_BYTES }));
  expressApp.use(PUBLIC_LOGO_ROUTE, publicLogoMethodCheck, createPublicLogoAccessCheck(masterTrpc), express.raw({ type: [...LOGO_TYPES], limit: LOGO_MAX_BYTES }), bodyErrorHandler);
  // Line photos (Quotation SA-QT-10, Memo Receive SA-MR-15, Purchase Order SA-PO-11): authorize first, then buffer
  // ≤ 5 MB of JPEG/PNG. All routes take slots from the same process-wide limiters (3 uploads, 6 downloads; INV-20261026-001).
  const photoBody = express.raw({ type: [...PHOTO_TYPES], limit: PHOTO_MAX_BYTES });
  expressApp.use(QUOTATION_PHOTO_ROUTE, photoMethodCheck, createPhotoAccessCheck(masterTrpc, "quotation", sharedPhotoLimiters), photoBody, bodyErrorHandler);
  expressApp.use(MEMO_RECEIVE_PHOTO_ROUTE, photoMethodCheck, createPhotoAccessCheck(masterTrpc, "memo-receive", sharedPhotoLimiters), photoBody, bodyErrorHandler);
  expressApp.use(PURCHASE_ORDER_PHOTO_ROUTE, photoMethodCheck, createPhotoAccessCheck(masterTrpc, "purchase-order", sharedPhotoLimiters), photoBody, bodyErrorHandler);
  // ADR-0048 (owner 2026-11-11): Reserve, Memo Return, Memo Out, Memo Out Return and Purchase, same chain and limiters.
  for (const document of Object.values(LINE_PHOTO_DOCUMENTS)) {
    expressApp.use(document.route, photoMethodCheck, createPhotoAccessCheck(masterTrpc, document.menu as MasterMenu, sharedPhotoLimiters), photoBody, bodyErrorHandler);
  }
  // ADR-0061 SA-PA-17: Payable bank-transfer slips (JPEG/PNG ≤ 5 MB), same chain and shared limiters.
  expressApp.use(PAYABLE_SLIP_ROUTE, photoMethodCheck, createPhotoAccessCheck(masterTrpc, "payable", sharedPhotoLimiters), photoBody, bodyErrorHandler);
  // ADR-0049 D6: the notification stream is refused here (403/401/503) before Nest opens the event stream.
  expressApp.use(NOTIFICATION_STREAM_ROUTE, createNotificationStreamGate(masterTrpc));
  expressApp.use(express.json({ limit: "256kb" }));
  expressApp.use(bodyErrorHandler);
  expressApp.use("/api/master/trpc", masterTrpc.handle.bind(masterTrpc));
  await app.listen(Number(process.env.PORT ?? 3201), "0.0.0.0");
}

bootstrap().catch((error: unknown) => {
  // Configuration messages never contain secret values.
  console.error(`api-master failed to start: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exit(1);
});
