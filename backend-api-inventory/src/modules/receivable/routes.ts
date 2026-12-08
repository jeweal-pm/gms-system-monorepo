import { Readable } from "node:stream";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../../platform/errors";
import type { Db } from "../../platform/db";
import type { MasterApi } from "../../platform/master-api";
import { canApprove, requireGrant } from "../../platform/auth/principal";
import { jsonBody, parse, queryObject, type AppContext, type AppEnv } from "../../platform/http";
import { daybookCounts, getDetail, printDetail, listDocuments, nextNumber, options, outstanding } from "./read";
import type { ReceivableService } from "./service";
import type { ReceivableSlipService } from "./slips";
import {
  daybookCountsQuerySchema, listQuerySchema, nextNumberSchema, optionsQuerySchema, outstandingQuerySchema, receivableInputSchema, receivableUpdateSchema, rejectSchema, reviseSchema, versionSchema,
} from "./schemas";
import { printDetailQuerySchema } from "../../platform/print-detail";

/**
 * `/api/inventory/v1/receivable*` (receivable SA rev 1 api-contract "Endpoints", authorization.md): every route checks its
 * live grant on the server; CSRF and the body caps are applied by the platform middleware (app.ts; the slip path has the
 * photo body cap). Static paths are registered before `/receivable/:id`; a non-uuid id → 404 RECEIVABLE_NOT_FOUND. There
 * is no `/restore` route (SQ-RC-10).
 */
const LEAF = "receivable" as const;
const receivableId = (value: string) => {
  if (!z.uuid().safeParse(value).success) throw new AppError(404, "RECEIVABLE_NOT_FOUND");
  return value;
};

export function registerReceivableRoutes(api: Hono<AppEnv>, deps: { db: Db; master: MasterApi; service: ReceivableService; slips: ReceivableSlipService }) {
  const { db, master, service, slips } = deps;

  // ---------- reference ----------
  api.get("/receivable/options", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    const { customerId } = parse(optionsQuerySchema, queryObject(c));
    return c.json(await options(db, master, customerId, c.get("requestId")));
  });
  api.get("/receivable/next-number", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    const { docDate } = parse(nextNumberSchema, queryObject(c));
    return c.json(await nextNumber(db, master, docDate, c.get("requestId")));
  });
  api.get("/receivable/outstanding", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    return c.json(await outstanding(db, master, parse(outstandingQuerySchema, queryObject(c)), c.get("requestId")));
  });

  // ---------- slips (SA-RC-17) ----------
  api.post("/receivable/slips", async (c) => {
    requireGrant(c.get("principal"), LEAF, "ADD", "EDIT");
    const type = c.req.header("content-type") ?? "";
    if (!/^multipart\/form-data/i.test(type)) throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE");
    // The upload slot is taken BEFORE the multipart body is read (429 RATE_LIMITED when 3 are in flight).
    const saved = await slips.writes.run(async () => {
      let form: FormData;
      try { form = await c.req.formData(); } catch { throw new AppError(400, "BAD_REQUEST"); }
      const file = form.get("file");
      return slips.uploadHeld(c.get("principal").userId, file instanceof File ? file : null);
    });
    return c.json(saved, 201);
  });
  api.get("/receivable/slips/:id", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    const id = c.req.param("id");
    if (!z.uuid().safeParse(id).success) throw new AppError(404, "PHOTO_NOT_FOUND");
    const file = await slips.reads.run(() => slips.open(c.get("principal").userId, id));
    return new Response(Readable.toWeb(file.stream) as unknown as ReadableStream, {
      status: 200,
      headers: {
        "Content-Type": file.contentType, "Content-Length": String(file.size), "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Content-Disposition": "inline",
      },
    });
  });

  // ---------- documents ----------
  api.get("/receivable", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    return c.json(await listDocuments(db, parse(listQuerySchema, queryObject(c))));
  });
  // daybook-filters SA-DBK-09/13: VIEW before parsing; registered before /receivable/:id.
  api.get("/receivable/daybook-counts", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    return c.json(await daybookCounts(db, parse(daybookCountsQuerySchema, queryObject(c))));
  });
  api.post("/receivable", async (c) => {
    requireGrant(c.get("principal"), LEAF, "ADD");
    const input = await jsonBody(c, receivableInputSchema);
    const result = await service.create(c.get("principal"), input, c.get("requestId"));
    return c.json({ id: result.id, docNo: result.docNo, version: result.version, status: result.status, grandTotal: result.grandTotal }, 201);
  });
  // export-print SA rev 1 (BE-EP-005): Daybook Report · Detail; VIEW then PRINT before parsing; registered before /receivable/:id.
  api.get("/receivable/print-detail", async (c) => {
    requireGrant(c.get("principal"), "receivable", "VIEW");
    requireGrant(c.get("principal"), "receivable", "PRINT");
    const { ids } = parse(printDetailQuerySchema, queryObject(c));
    return c.json(await printDetail(db, ids));
  });
  api.get("/receivable/:id", async (c) => {
    requireGrant(c.get("principal"), LEAF, "VIEW");
    const id = receivableId(c.req.param("id"));
    return c.json(await getDetail(db, id, c.get("principal")));
  });
  api.put("/receivable/:id", async (c) => {
    requireGrant(c.get("principal"), LEAF, "EDIT");
    const id = receivableId(c.req.param("id"));
    const { expectedVersion, ...input } = await jsonBody(c, receivableUpdateSchema);
    const result = await service.update(c.get("principal"), id, input, expectedVersion, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status, grandTotal: result.grandTotal });
  });
  api.post("/receivable/:id/submit", async (c) => {
    requireGrant(c.get("principal"), LEAF, "ADD", "EDIT");
    const id = receivableId(c.req.param("id"));
    const { expectedVersion } = await jsonBody(c, versionSchema);
    const result = await service.submit(c.get("principal"), id, expectedVersion, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status, submittedAt: result.submittedAt });
  });
  const approver = (c: AppContext) => {
    if (!canApprove(c.get("principal"), LEAF)) throw new AppError(403, "PERMISSION_DENIED");
  };
  api.post("/receivable/:id/approve", async (c) => {
    approver(c);
    const id = receivableId(c.req.param("id"));
    const { expectedVersion } = await jsonBody(c, versionSchema);
    const result = await service.approve(c.get("principal"), id, expectedVersion, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status });
  });
  api.post("/receivable/:id/request-revision", async (c) => {
    approver(c);
    const id = receivableId(c.req.param("id"));
    const { expectedVersion, note } = await jsonBody(c, reviseSchema);
    const result = await service.review(c.get("principal"), id, expectedVersion, "REVISE", note, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status });
  });
  api.post("/receivable/:id/reject", async (c) => {
    approver(c);
    const id = receivableId(c.req.param("id"));
    const { expectedVersion, reason } = await jsonBody(c, rejectSchema);
    const result = await service.review(c.get("principal"), id, expectedVersion, "REJECT", reason, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status });
  });
  api.post("/receivable/:id/delete", async (c) => {
    requireGrant(c.get("principal"), LEAF, "DELETE");
    const id = receivableId(c.req.param("id"));
    const { expectedVersion } = await jsonBody(c, versionSchema);
    const result = await service.remove(c.get("principal"), id, expectedVersion, c.get("requestId"));
    return c.json({ id: result.id, version: result.version, status: result.status });
  });
}
