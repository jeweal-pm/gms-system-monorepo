import type { RequestHandler } from "express";
import { errorBody } from "../common/errors";
import type { MasterTrpcHandler } from "../master/trpc-handler";
import { requireMasterGrant, requireMasterSession, type MasterContext } from "../master/authorization";
import { isPrintTarget } from "../print/print-context";
import { TRPCError } from "@trpc/server";
import { getHTTPStatusCodeFromError } from "@trpc/server/http";

export const publicLogoMethodCheck: RequestHandler = (request, response, next) => {
  if (request.method === "GET" || request.method === "PUT") return next();
  response.setHeader("allow", "GET, PUT");
  response.status(405).json(errorBody("METHOD_NOT_ALLOWED"));
};

/** Apply live user authorization before parsing; GET needs VIEW, PUT needs EDIT plus CSRF. */
export function createPublicLogoAccessCheck(masterTrpc: MasterTrpcHandler): RequestHandler {
  return (request, response, next) => {
    void masterTrpc.createContext(request).then((context) => {
      if (request.method === "GET") authorizeLogoRead(context, request.query.for);
      else requireMasterGrant(context, "company-profile", "EDIT", true);
      next();
    }).catch((error: unknown) => {
      const trpcError = error instanceof TRPCError ? error : new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "AUTHORIZATION_UNAVAILABLE" });
      const code = /^[A-Z][A-Z_]{1,63}$/.test(trpcError.message) ? trpcError.message : "AUTHORIZATION_UNAVAILABLE";
      response.status(getHTTPStatusCodeFromError(trpcError)).json({ error: { code, message: code } });
    });
  };
}

/**
 * export-print SA rev 1 api-contract §2 / authorization.md (BE-EP-002): the logo GET. Without `for`: `company-profile:VIEW`
 * (unchanged). With `for=<PrintTarget>`: `company-profile:VIEW` OR `<for>:PRINT`. The live session is checked first; an
 * unknown, repeated or non-string `for` is 400 VALIDATION_FAILED (never ignored, so a typo cannot widen access).
 */
export function authorizeLogoRead(context: MasterContext, forTarget: unknown): string {
  if (forTarget === undefined) return requireMasterGrant(context, "company-profile", "VIEW", false);
  const principal = requireMasterSession(context);
  if (!isPrintTarget(forTarget)) throw new TRPCError({ code: "BAD_REQUEST", message: "VALIDATION_FAILED" });
  if (principal.isSuperAdmin || principal.grants.includes("company-profile:VIEW") || principal.grants.includes(`${forTarget}:PRINT`)) return principal.userId;
  throw new TRPCError({ code: "FORBIDDEN", message: "PERMISSION_DENIED" });
}
