import { AsyncLocalStorage } from "node:async_hooks";
import { HttpStatus } from "@nestjs/common";
import { partnerException } from "../common/errors";
import { prisma } from "../database/prisma-client";

/**
 * ADR-0068 Phase 2 (BE-UL-003): the caller's location scope for the own-stock pickers and saves.
 * - The tRPC base procedure stores the caller's `location_keys` (from `auth.current_authorization`) per request.
 * - `locationScope()` returns null (every location: Super Admin, `all`, or no request context such as the saga / approve),
 *   or the lower-case trimmed names of the caller's ACTIVE assigned Location Master rows (one PK query, memoised per request).
 * Renaming a location keeps access (ids are stored); deactivating it removes access.
 * Memo Stock is never scoped (Q-UL-04).
 */
export const ALL_LOCATIONS = "all";
const LOCATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type Access = { unrestricted: boolean; keys: readonly string[]; names?: Promise<ReadonlySet<string>> };
type LocationReader = { location: { findMany(args: { where: { id: { in: string[] }; active: true }; select: { name: true } }): Promise<{ name: string }[]> } };

const store = new AsyncLocalStorage<Access>();

export function withLocationAccess<T>(principal: { isSuperAdmin: boolean; locationKeys?: readonly string[] } | null | undefined, fn: () => T): T {
  if (!principal) return fn();
  const keys = principal.locationKeys ?? [];
  return store.run({ unrestricted: principal.isSuperAdmin || keys.includes(ALL_LOCATIONS), keys }, fn);
}

export const normalizeLocation = (name: string) => name.trim().toLowerCase();

export async function locationScope(client: LocationReader = prisma as unknown as LocationReader): Promise<ReadonlySet<string> | null> {
  const access = store.getStore();
  if (!access || access.unrestricted) return null;
  access.names ??= (async () => {
    const ids = access.keys.filter((key) => LOCATION_ID.test(key));
    if (ids.length === 0) return new Set<string>();
    const rows = await client.location.findMany({ where: { id: { in: ids }, active: true }, select: { name: true } });
    return new Set(rows.map((row) => normalizeLocation(row.name)));
  })();
  return access.names;
}

export const inScope = (scope: ReadonlySet<string> | null, location: string | null | undefined) => scope === null || (typeof location === "string" && scope.has(normalizeLocation(location)));

/** 422 `LOCATION_FORBIDDEN`: a new or increased own-stock line from a location the caller has no access to (row errors + details). */
export const locationForbidden = (lines: readonly { index: number; location: string }[]) =>
  partnerException(
    "LOCATION_FORBIDDEN", HttpStatus.UNPROCESSABLE_ENTITY,
    lines.map((line) => ({ path: `lines.${line.index}.reference`, code: "location_forbidden", params: { location: line.location } })),
    { lines: lines.map((line) => ({ index: line.index, location: line.location })) },
  );
