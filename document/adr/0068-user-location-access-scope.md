# ADR-0068: User location access — users see only the stock of their assigned locations

- Status: Accepted (owner 2026-12-11 "อนุมัติ เริ่มเฟส 1 เลย"); D3 amended by the owner the same day (options from backend-api-master); Phase 1 implemented 2026-12-11; Phase 2 implemented 2026-12-14 (owner "ทำ location phase 2"); BE-UL-004 (delegated-admin location limit) declined by the owner 2026-12-14
- Date: 2026-12-11
- Feature / source UI revision: `user-location-scope` / owner request 2026-12-11 (screenshot of Setup › User and Permission, Location field); no ui-spec yet
- SA revision: 1 (draft, written by the parent applying the SA skill inline)
- Deciders: owner; approval pending
- Approval evidence: chat 2026-12-11 "อนุมัติ เริ่มเฟส 1 เลย"; D3 choice "ดึงจาก master (Recommended)"
- Supersedes / related ADRs: amends [ADR-0017](0017-super-admin-managed-users.md) / [ADR-0020](0020-username-login-and-permission-matrix-v2.md) / [ADR-0023](0023-delegated-user-administration.md) (the user Location field, decisions C-08 A "static options, no data scoping"), [ADR-0026](0026-gms-access-tokens-and-live-authorization.md) (live authorization view), [ADR-0053](0053-location-master.md) (Location Master; documents keep the location name); related [ADR-0055](0055-lot-based-stock-picking-and-allocation.md) (stock pickers), [ADR-0060](0060-stock-transfer-location-document.md)

## Context

The owner wants two changes (2026-12-11):

1. **Source:** the Location field on Setup › User and Permission must list the locations of the Location Master.
2. **Meaning:** the field becomes a permission. A user sees only the stock in the locations they are given.

What exists today:

- **Auth.** `auth.user_location (user_id, location_key)` stores 1–20 keys. The keys are checked against a static list, `LOCATION_OPTIONS = [{ key: "primary" }]` in `backend-api-auth/src/user-admin/location-options.ts`. That file says "no data scoping". Nothing else reads the field.
- **Location Master.** `partner.location (id, name, active)` lives in backend-api-master (ADR-0053). Documents and stock copy the location **name** as text (`varchar(40)`, no foreign key).
- **Stock rows with a location:**
  - own stock: `inventory.stock.location`, in backend-api-inventory;
  - Memo Stock: `partner.memo_stock.location`, always `Memo`;
  - document lines: copies of the name.
- **Live authorization.** Each request in backend-api-master and backend-api-inventory reads the view `auth.current_authorization` (permissions, role, active). A field added to this view reaches both services without a new call.
- **Places that show or pick stock:**
  - **Inventory:** Stock lists and pickers (From Stock lots), Stock Transfer Location, Merge/Split, Stock Adjustment, Load to Stock; the Stock Value, Aging Stock and Stock Card reports; Sale own-stock lines.
  - **Master:** the From Stock pickers of Quotation, Reserve and Memo Out (through inventory-internal); Memo Stock / Memo Outstanding.

## Decision (proposed)

1. **Options come from the Location Master.**
   - The user form lists **active** locations from `partner.location`, plus one option **All locations**.
   - A user stores either the single key `all` or the location **ids** they were given. Both live in the existing `auth.UserLocation.location_key` column, so there is no schema change. `all` cannot be combined with ids.
   - Ids are stored, not names, so renaming a location keeps the user's access.
   - Inactive or deleted locations drop out of the effective set. They stay on the user row until it is next saved.
2. **Who sees what.** Effective scope = `all_locations` ? all : the **current names** of the assigned active locations.
   - Super Admin is always all.
   - Every user has at least one location or "All locations" (Q-UL-01).
3. **Data path (amended by the owner 2026-12-11).**
   - The page reads the options from backend-api-master `locationMaster.userOptions`. This returns the active `{ id, name }` rows (≤ 500, name order) and is gated by `user-and-permission:VIEW`, so user admins need no `location-master` grant.
   - backend-api-auth checks only the shape (`all` alone, or lower-case uuids). It cannot read `partner.location`, so no new database role and no new env are needed. An id that no longer names an active location is ignored when the scope is applied (Phase 2).
   - The static `user-admin/location-options` endpoint and its tRPC `userAdmin.locationOptions` are removed.
4. **Authorization.**
   - `auth.current_authorization` **already** exposes `location_keys` (`{all}` or the ids), so it is unchanged.
   - Phase 2: backend-api-master and backend-api-inventory read `location_keys` with the session they already read, and turn the ids into names from `partner.location`. There are no new calls to backend-api-auth.
5. **What is filtered (owner, Q-UL-02).** Only the **pickers that pull our own stock into a document** are filtered. Every filter is server-side (`lower(location) = ANY(scope)`).
   - **Filtered:**
     - the **From Stock** button (own-stock lots) of Quotation, Reserve, Memo Out and Sale;
     - the stock pickers of Stock Transfer Location (From side), Merge/Split and Stock Adjustment.
   - **Writes also check.** Saving one of these documents re-checks that every **new or increased** own-stock line is in scope. Otherwise it fails with `422 LOCATION_FORBIDDEN`. A line already saved by someone else stays as it is.
   - **Stock Transfer Location:** the To location may be any active location (Q-UL-03).
   - **Not filtered:**
     - document lists and views, Daybook, Approve centre, print/export;
     - the stock reports (Stock Value, Aging Stock, Stock Card) and the outstanding reports;
     - Load to Stock, Purchase Order / Purchase.
     All of these stay as they are now.
6. **Memo Stock** (location `Memo`) is **not** scoped; every user sees it (owner, Q-UL-04).
7. **Migration.**
   - Every existing user (today only `primary`), and any user without a location, becomes `all`, so nobody loses access on release. This is the data migration `backend-api-auth` `20261211090000_user_location_all`; its rollback SQL is in its header.
   - The static `LOCATION_OPTIONS` is removed.
   - Rollback restores `primary`.
8. **Frontend.**
   - The Location field loads the master list and adds "All locations" first. Choosing it clears the others; choosing a location drops it. A new user starts with no location (Q-UL-01).
   - The scoped pickers show only what the server returns.
   - A forbidden location on save maps to the row error "Row N: you have no access to location X".

## Alternatives

- **Store location names on the user:** simpler, but renaming a location in the master would silently remove access. Rejected.
- **Filter in the frontend only:** not a permission, because the API would still return all stock. Rejected.
- **backend-api-auth reads `partner.location` through a new reader role (the first D3):** full id validation, but needs a manually provisioned role and a new env/compose entry for backend-api-auth. Replaced by the master endpoint (owner 2026-12-11).
- **Also filter documents, Daybook and reports by location:** many documents mix locations across lines, so the rule for a mixed document is unclear. The owner chose pickers only (Q-UL-02).

## Consequences and capacity

- **Cost per request:** one extra column in the authorization row that is already read. The filters add `lower(location) = ANY($scope)` to the picker queries. `inventory.stock` already has `@@index([location])`. Some queries may need an expression index on `lower(location)`; this is checked per query in testing. No new pool, cache or job.
- **Compatibility:**
  - Every existing user becomes `all_locations`, so behaviour is unchanged until an admin narrows a user.
  - `UserLocation.location_key` keeps its type; only the values change (data migration with a rollback).
- **Risk:** stock locations are free text from before the Location Master. A stock whose name matches no master row can be picked only by `all` users. Before release, measure the distinct stock locations that have no master row.

## Size and effort (estimate)

| Part | Work | Size |
|---|---|---|
| backend-api-auth | migration (`all_locations`, `location_id`), reader view on `partner.location_option`, validation, `current_authorization.location_scope`, tests | small–medium |
| frontend user page | Location field from the master plus "All locations", tests | small |
| backend-api-inventory | read `location_scope`; filter the own-stock lot picker (served to master), the Sale own-stock picker and the Stock Transfer / Merge-Split / Stock Adjustment pickers; write-time check; DB integration tests | medium |
| backend-api-master | pass the user's scope to the inventory From Stock read; write-time check on Quotation / Reserve / Memo Out own-stock lines | small–medium |
| frontend pickers | show `LOCATION_FORBIDDEN` row errors; otherwise no change | small |
| checks | both security reviews (this is an authorization change), manual test with 2 users in different locations | medium |

Overall: **medium**, about 2–3 working days of implementation and tests. Pickers only; no documents, Daybook or reports are filtered. It can ship in two phases:

- **Phase 1:** points 1–4 and 7. The options come from the master and the scope is stored and exposed. Nothing is filtered yet. About 1 day.
- **Phase 2:** points 5 and 8. Picker filtering and write checks. About 1–2 days.

## Open questions

Owner answers 2026-12-11:

- **Q-UL-01 — at least one is required.** A user must have at least one location, or "All locations", or the save is refused (`locationKeys` min 1, as today). A user whose only locations are later deactivated sees no own stock until an admin fixes the user.
- **Q-UL-02 — pickers only.** The owner said "เห็น" means only the From Stock button and the other buttons that pull stock into a document. Daybook, document lists and views, and reports show everything as now. See decision point 5.
- **Q-UL-03 — no.** For Stock Transfer Location the To location does not need to be in the user's scope.
- **Q-UL-04 — no.** The scope covers only Location Master locations. Memo Stock (the `Memo` warehouse) is **not** scoped, so every user sees it. Decision point 6 changes accordingly: no `Memo` master row.
- **Q-UL-05 — yes.** "All locations" also covers locations added later.

## Acceptance and approval

- A user given only location A is offered only A's own stock in the From Stock button and the Stock Transfer / Merge-Split / Stock Adjustment pickers, through the UI **and** the API. Memo Stock, Daybook, documents and reports are unchanged.
- Saving a new or increased own-stock line from location B returns `422 LOCATION_FORBIDDEN` and changes nothing.
- Super Admin and `all_locations` users can pick everything; a user cannot be saved without a location.
- Renaming a location keeps access; deactivating a location removes it.
- Existing users are unchanged after migration. The rollback works.
- Both security reviews pass on the final revision.
- Covers this ADR, the SA note [user-location-scope/architecture.md](../apps/backend/shared/user-location-scope/architecture.md) and the TODO [user-location-scope.md](../task/todo/user-location-scope.md).

## Phase 2 implementation note (2026-12-14)

- **D4 detail.** backend-api-inventory turns ids into names from master's internal reference (new additive `locationOptions`), using the existing 60 s in-process copy. Inventory still has no access to `partner.location` and no new call per request.
- **Fail closed.** Master down gives 503 for scoped users. Unrestricted users do not need the lookup.
- **Contract.** The full Phase 2 contract is in [architecture.md](../apps/backend/shared/user-location-scope/architecture.md).
- **Delegated admins (BE-UL-004).** A delegated admin may still give any location, including "All locations". The owner chose this (2026-12-14) and accepts the risk noted in INV-20261211-001.
