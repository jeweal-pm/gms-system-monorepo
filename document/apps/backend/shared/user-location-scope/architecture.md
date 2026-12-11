# User location scope — SA note (revision 1)

- Feature: `user-location-scope`. Decision: [ADR-0068](../../../../adr/0068-user-location-access-scope.md) (Accepted 2026-12-11; D3 amended by the owner the same day). TODO: [user-location-scope](../../../../task/todo/user-location-scope.md).
- Services:
  - backend-api-auth: stores the user's location keys.
  - backend-api-master: serves the Location Master options.
  - backend-api-inventory: applies the scope in Phase 2.

## Phase 1 contract (implemented 2026-12-11)

| Where | Change |
|---|---|
| backend-api-master tRPC `locationMaster.userOptions` (query, no input) | `{ items: { id: uuid, name: string }[] }`, active rows only, `name ASC, id ASC`, ≤ 500. Gate: `user-and-permission:VIEW` (Super Admin passes). |
| backend-api-auth `userAdmin.create` / `update` `locationKeys` | 1–20 strings: either `["all"]` alone, or lower-case uuids (Location Master ids). Errors: `LOCATION_UNKNOWN` with field code `unknown` (not a uuid) or `all_exclusive` (`all` + ids). An empty list stays `VALIDATION_ERROR`. |
| backend-api-auth `userAdmin.locationOptions` and `GET internal/v1/user-admin/location-options` | Removed (the static `primary` list). |
| backend-api-auth migration `20261211090000_user_location_all` | Data only: `primary` → `all`; any other key is deleted; a user without a row gets `all`. Rollback SQL in the header. |
| `auth.current_authorization.location_keys` | Unchanged; it now carries `{all}` or the ids. |

backend-api-auth cannot read `partner.location`, so it checks the shape only. An id that does not name an active location is ignored when the scope is applied.

## Phase 2 (pending)

- Effective scope = all, when the user is Super Admin or `location_keys` contains `all`. Otherwise it is the current names of the active `partner.location` rows whose ids are listed.
- Filter, server-side: the own-stock From Stock lots of Quotation / Reserve / Memo Out / Sale, and the Stock Transfer Location (From) / Merge-Split / Stock Adjustment pickers.
- Re-check on save: new or increased own-stock lines must be in scope, otherwise `422 LOCATION_FORBIDDEN`.
- Memo Stock is never scoped.
- backend-api-inventory has no `partner.location` access. master passes the resolved names on its internal calls; for the pickers inventory serves directly, the way inventory gets the names is decided in the Phase 2 design.
