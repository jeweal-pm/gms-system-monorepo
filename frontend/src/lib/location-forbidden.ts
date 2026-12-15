import { isTRPCClientError } from "@trpc/client";
import { isInventoryApiError } from "./inventory-client";

/**
 * ADR-0068 Phase 2 (FE-UL-002): `422 LOCATION_FORBIDDEN`, a new or increased stock row from a location the user has no
 * access to. Both services send one field error per row (`lines.N.*`, code `location_forbidden`, `params.location`).
 * Returns the rows (0-based) and the message "Row N: you have no access to location X", or null for any other error.
 */
export type LocationForbidden = { rows: { index: number; location: string }[]; message: string };

export function readLocationForbidden(error: unknown): LocationForbidden | null {
  let code: unknown = null;
  let entries: unknown = null;
  if (isInventoryApiError(error)) {
    code = error.code;
    entries = error.fieldErrors;
  } else if (isTRPCClientError(error)) {
    const data = error.data as { domainCode?: unknown; fieldErrors?: unknown } | undefined;
    code = data?.domainCode;
    entries = data?.fieldErrors;
  }
  if (code !== "LOCATION_FORBIDDEN") return null;
  const rows = (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const { path, code: fieldCode, params } = (entry ?? {}) as { path?: unknown; code?: unknown; params?: { location?: unknown } };
    const match = typeof path === "string" ? /^lines\.(\d+)\./.exec(path) : null;
    if (fieldCode !== "location_forbidden" || !match) return [];
    return [{ index: Number(match[1]), location: typeof params?.location === "string" && params.location ? params.location : "this location" }];
  });
  const message = rows.length > 0
    ? `${rows.slice(0, 3).map((row) => `Row ${row.index + 1}: you have no access to location ${row.location}`).join(". ")}${rows.length > 3 ? ` (and ${rows.length - 3} more)` : ""}. Remove the row or pick stock from your locations.`
    : "You have no access to a location on this document. Pick stock from your locations.";
  return { rows, message };
}
