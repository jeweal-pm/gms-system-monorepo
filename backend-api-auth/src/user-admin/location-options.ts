/**
 * ADR-0068 D1 (user-location-scope Phase 1, owner 2026-12-11): a user's Location field holds either the single key
 * `all` (every location, including ones added later) or 1–20 Location Master ids (lower-case uuids, read by the page
 * from backend-api-master `locationMaster.userOptions`). backend-api-auth cannot read `partner.location`, so it checks
 * the shape only; an id that no longer names an active location is ignored when the scope is applied (Phase 2).
 */
export const ALL_LOCATIONS = "all";
const LOCATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** `null` when valid; otherwise the field-error code: `all_exclusive` (all + ids) or `unknown` (not a location id). */
export function locationKeysError(keys: readonly string[]): "all_exclusive" | "unknown" | null {
  if (keys.includes(ALL_LOCATIONS)) return keys.length === 1 ? null : "all_exclusive";
  return keys.every((key) => LOCATION_ID.test(key)) ? null : "unknown";
}
