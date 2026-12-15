import { AppError } from "../../platform/errors";
import { Prisma } from "../../platform/db";
import type { Principal } from "../../platform/auth/principal";

/**
 * ADR-0068 Phase 2 (BE-UL-003): the caller's location scope for the own-stock pickers and saves served by inventory
 * (Stock Transfer Location From side, Merge/Split, Stock Adjustment, Sale own stock) and for the From Stock lots master asks for.
 * - null = every location: Super Admin or `all` (also locations added later, Q-UL-05).
 * - Otherwise the lower-case trimmed names of the caller's ACTIVE assigned Location Master rows. The ids come from
 *   `auth.current_authorization.location_keys`; the names from master's reference (60 s copy), so a rename keeps access and a
 *   deactivated location drops out. Master unreachable → 503 MASTER_UNAVAILABLE (fail closed).
 * Stock locations are free text: they match a scope name case-insensitively after trimming.
 */
export const ALL_LOCATIONS = "all";
export const LOCATION_SCOPE_MAX = 500;
export type LocationScope = ReadonlySet<string> | null;

export const normalizeLocation = (name: string) => name.trim().toLowerCase();

export async function resolveLocationScope(
  principal: Pick<Principal, "isSuperAdmin" | "locationKeys">,
  master: { locationOptions(options?: { requestId?: string }): Promise<{ id: string; name: string }[]> },
  requestId?: string,
): Promise<LocationScope> {
  if (principal.isSuperAdmin || principal.locationKeys.includes(ALL_LOCATIONS)) return null;
  const ids = new Set(principal.locationKeys);
  if (ids.size === 0) return new Set();
  const options = await master.locationOptions({ requestId });
  return new Set(options.filter((option) => ids.has(option.id)).map((option) => normalizeLocation(option.name)));
}

export const inScope = (scope: LocationScope, location: string | null | undefined) =>
  scope === null || (typeof location === "string" && scope.has(normalizeLocation(location)));

/** SQL condition on stock alias `s`; the names are one bound array (an empty scope matches nothing). */
export const locationScopeSql = (names: readonly string[]) => Prisma.sql`lower(btrim(s."location")) = ANY(${[...names].map(normalizeLocation)}::text[])`;
export const scopeFilter = (scope: LocationScope) => (scope === null ? Prisma.empty : Prisma.sql`AND ${locationScopeSql([...scope])}`);

/** 422 `LOCATION_FORBIDDEN`: new or increased lines from a location outside the caller's scope (row errors + details). */
export function locationForbidden(lines: readonly { index: number; location: string }[]): AppError {
  return new AppError(422, "LOCATION_FORBIDDEN", {
    fieldErrors: lines.slice(0, 50).map((line) => ({ path: `lines.${line.index}.stockUuid`, code: "location_forbidden", params: { location: line.location } })),
    lines: lines.slice(0, 50).map((line) => ({ index: line.index, location: line.location })),
  });
}

export type ScopedLine = { stockUuid: string; location: string; pcs: number; weightCt: string };

/**
 * Positions of the lines that take MORE of a stock outside the scope than the stored document already did (new or increased,
 * per stock, pcs or weight). A line saved earlier by someone else stays as it is (ADR-0068 D5).
 */
export function outOfScopeLines(scope: LocationScope, lines: readonly ScopedLine[], stored: readonly Pick<ScopedLine, "stockUuid" | "pcs" | "weightCt">[] = []): { index: number; location: string }[] {
  if (scope === null) return [];
  const sum = (rows: readonly Pick<ScopedLine, "stockUuid" | "pcs" | "weightCt">[]) => {
    const totals = new Map<string, { pcs: number; weight: Prisma.Decimal }>();
    for (const row of rows) {
      const before = totals.get(row.stockUuid) ?? { pcs: 0, weight: new Prisma.Decimal(0) };
      totals.set(row.stockUuid, { pcs: before.pcs + row.pcs, weight: before.weight.plus(row.weightCt) });
    }
    return totals;
  };
  const now = sum(lines);
  const was = sum(stored);
  const grows = (stockUuid: string) => {
    const after = now.get(stockUuid)!;
    const before = was.get(stockUuid) ?? { pcs: 0, weight: new Prisma.Decimal(0) };
    return after.pcs > before.pcs || after.weight.gt(before.weight);
  };
  return lines.flatMap((line, index) => (!inScope(scope, line.location) && grows(line.stockUuid) ? [{ index, location: line.location }] : []));
}

/** Throws 422 LOCATION_FORBIDDEN when `outOfScopeLines` finds any line. */
export function assertLinesInScope(scope: LocationScope, lines: readonly ScopedLine[], stored: readonly Pick<ScopedLine, "stockUuid" | "pcs" | "weightCt">[] = []): void {
  const forbidden = outOfScopeLines(scope, lines, stored);
  if (forbidden.length > 0) throw locationForbidden(forbidden);
}

/**
 * Whole-stock documents (Merge/Split sources, ADR-0068 Phase 2): every stock of `stockUuids` the stored document did not
 * already use must sit in the scope. One PK statement, none when unrestricted or nothing is new.
 */
export async function assertStocksInScope(
  client: { $queryRaw<T>(query: Prisma.Sql): Promise<T> },
  scope: LocationScope,
  stockUuids: readonly string[],
  storedUuids: ReadonlySet<string> = new Set(),
): Promise<void> {
  if (scope === null) return;
  const fresh = [...new Set(stockUuids.filter((id) => !storedUuids.has(id)))];
  if (fresh.length === 0) return;
  const rows = await client.$queryRaw<{ id: string; location: string }[]>(Prisma.sql`SELECT "id", "location" FROM "inventory"."stock" WHERE "id" = ANY(${fresh}::uuid[])`);
  const locationOf = new Map(rows.map((row) => [row.id, row.location]));
  const forbidden = stockUuids.flatMap((id, index) => {
    const location = locationOf.get(id);
    return !storedUuids.has(id) && location !== undefined && !inScope(scope, location) ? [{ index, location }] : [];
  });
  if (forbidden.length > 0) throw locationForbidden(forbidden);
}
