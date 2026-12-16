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

## Phase 2 contract (implemented 2026-12-14)

**Effective scope.** The scope is **all** for a Super Admin or when `location_keys` contains `all`; this also covers locations added later. Otherwise it is the lower-case, trimmed **names** of the active `partner.location` rows whose ids are listed. Stock locations are free text and match those names case-insensitively after trimming. **Memo Stock is never scoped.**

**How each service gets the scope:**

- **backend-api-master:**
  - The tRPC base procedure stores the caller's `location_keys` per request (`trade-document/location-scope.ts`, AsyncLocalStorage).
  - `locationScope()` reads the names with one primary-key query, once per request.
  - Code running without a request context (saga, approve) is unrestricted.
- **backend-api-inventory:**
  - The principal now carries `location_keys` from `auth.current_authorization`. A missing or malformed value gives 503 `AUTH_UNAVAILABLE`, the same fail-closed rule as for the grants.
  - Names come from master's internal `GET /internal/v1/inventory/reference`, which gains an additive `locationOptions: {id, name}[]`. Inventory keeps it in the existing 60 s in-process copy.
  - Master down gives 503 `MASTER_UNAVAILABLE`, so scoped calls fail closed.
  - A rename or deactivation takes effect within 60 s.

**Filtered pickers** (one bound `lower(btrim(location)) = ANY($names)` condition):

| Picker | Where filtered |
|---|---|
| From Stock lots of Quotation / Reserve / Memo Out / Sale | master `fromStock.lots` sends `locations` to inventory `POST /internal/v1/master/stock/lots/available` (new optional field: ≤ 500 names, `[]` = none). A scoped user with no locations, or one who asks for another location by name, gets no own rows, and inventory is not called. |
| Stock Transfer Location (From side; To is free, Q-UL-03) | `GET /stock-transfer-location/stock` |
| Merge/Split | `GET /merge-split/stock` |
| Stock Adjustment | `GET /stock-adjustment/stock` |

**Save checks** return `422 LOCATION_FORBIDDEN` with field errors `lines.N.*`, code `location_forbidden` and `params.location`, plus `details.lines[{index, location}]`. Nothing is written when the check fails.

| Document | Rule |
|---|---|
| Quotation / Reserve / Memo Out (master: `completeOwnLotLines`, `completeOwnStockLines`) | A lot line is refused when it asks for more than the document already holds of that lot. A legacy single-stock line is refused unless it is kept or reduced. |
| Sale (inventory) | An OWN_STOCK line is refused when its lot quantity (pcs or weight) is above the stored line's. |
| Stock Transfer Location | A FROM stock is refused when its quantity is above the stored line's. |
| Merge/Split | A source stock that is not already on the document is refused. |
| Stock Adjustment | A stock that is not already on the document is refused. |

Approve, restore and the saga are not checked. The owner decided (Q-UL-02) that only the save of a new or increased line is checked.

**BE-UL-004** (a delegated admin may give only locations they hold) was **declined** by the owner on 2026-12-14 ("ไม่ต้อง").
