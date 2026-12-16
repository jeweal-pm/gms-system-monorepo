# INV-20261211-001 — user-location-scope Phase 1 focused security review

Shared record for the `sec-auditor` and `security-auditor` focused reviews of the same source revision.
Each role appends its own section; findings are recorded once.

## sec-auditor section

### Tracking

- Ticket revision: 1
- Status: closed — owner declined the delegated-admin location limit (BE-UL-004) on 2026-12-14 ("ไม่ต้อง"); accepted risk recorded in ADR-0068 "Phase 2 implementation note"
- Owner: sa (design decision), then backend (backend-api-auth)
- Priority: awaiting user review
- Auditor / mode / run ID: sec-auditor / focused read-only review / no run tree (not a full audit)
- Date and audit scope: 2026-12-11; `git diff` of feature `user-location-scope` Phase 1 (ADR-0068, Accepted 2026-12-11) — backend-api-master `location-master.service.ts`, `master/router.ts`, `master/authorization.ts`; backend-api-auth `user-admin/{location-options,user-admin.service,user-admin.controller}.ts`, `trpc/auth-trpc.router.ts`, migration `20261211090000_user_location_all`; frontend `features/user-permission/**`
- Source commit, dirty paths, and relevant content hashes: HEAD `28dea8e` + uncommitted working tree on `fix/11-12-26-ui-bug`; blobs `location-options.ts` d34cc338, `user-admin.service.ts` 7d4872c4, `master/router.ts` b2bd8648
- Related ticket / root-cause fingerprint: `delegated-admin-location-scope-unbounded` (related design: ADR-0023 DA-02, INV-20261017-002)
- Category: hardening (latent authorization gap; effective once Phase 2 filtering ships)
- Verdict: not-applicable (hardening); confirmed by static trace

### Result

`advisory` for Phase 1. Boundaries checked clear: `locationMaster.userOptions` is gated by
`requireMasterGrant("user-and-permission","VIEW")` (session, current authorization, license, grant; Super Admin
passes) and has a router test; it returns only active `{id,name}`, bounded to `LOCATION_OPTIONS_LIMIT` (500), no
input. `locationKeys` input is bounded (zod 1–20, ≤ 64 chars, duplicates rejected) and shape-checked
(`all` alone or lower-case uuid). Removed static endpoint has no remaining callers in the diff. Migration is
data-only, ends with every user on `all` (no access loss, no wider access than Phase 1 already gives), and
carries rollback SQL. Frontend change renders names as text only. No confirmed vulnerability.

### Evidence and impact

- Affected files and line numbers: `backend-api-auth/src/user-admin/location-options.ts:11` (`locationKeysError`, shape only); `backend-api-auth/src/user-admin/user-admin.service.ts:416-437` (`validateSets`) and `:140-141`, `:201-204` (create/update call no location equivalent of `assertGrantable`).
- Attacker prerequisites and reachable entry point: a non-Super-Admin delegated user admin holding `user-and-permission:ADD` or `:EDIT`, whose own location scope is a subset (Phase 2), calls `userAdmin.create` / `userAdmin.update` with `locationKeys: ["all"]` (or ids outside their own scope) on a manageable target.
- Concrete trust boundary and source-to-sink trace: request `locationKeys` -> `validateSets` -> `locationKeysError` (shape only) -> `transaction.userLocation.createMany` -> `auth.current_authorization.location_keys` -> Phase 2 picker/write filters. Permissions have DA-02 (`ungrantableKeys`: cannot grant what you do not hold); locations have no equivalent bound against the actor's own `UserLocation` rows.
- Observed impact and independent verification evidence: in Phase 1 none (no stock is filtered). After Phase 2, a location-restricted delegated admin can give another account (one they create or manage) `all` or locations they lack, bypassing the location scope the owner set. DA-05 blocks self-edit, so this needs a second account. Static trace only; no runtime test run.
- Missing validation fact / capability (if any): owner/SA decision whether delegated admins must be bounded by their own location scope (ADR-0068 does not state it).
- Sanitized evidence sufficient for owner review: yes (code paths above).

### Proposed work

- Allowed code scope and assigned implementation role: backend-api-auth `src/user-admin/**` and tests (backend), after SA records the rule in ADR-0068.
- Suggested remediation: for a non-Super-Admin actor, load the actor's own `UserLocation` keys (auth DB, no `partner.location` read needed) and reject `all` unless the actor holds `all`, and reject ids the actor does not hold (unless the actor holds `all`), with a field error such as `locationKeys: ungrantable`. Also consider extending `isManageableTarget` so a restricted admin cannot edit a target whose scope is wider than theirs. Land before or with Phase 2.
- SA design / contract / flow / dependency change needed: yes, a new rule in ADR-0068 D4 (and a new field-error code for the frontend).
- Acceptance criteria: restricted delegated admin cannot assign `all` or an id outside their own scope on create or update; Super Admin and `all` admins unchanged; unit tests cover each case.
- Safe verification plan and prerequisites: backend-api-auth unit tests for `validateSets`; existing user-admin service tests.

### User selection and approval

- Approved ticket revision:
- Actual user instruction / approval evidence:
- Approval date:
- Separate approved SA bundle/revision, if required:

Do not infer approval from creation of this ticket or approval of a different revision.

### Implementation and resolution

- Selected work ID / root-cause fingerprint: delegated-admin-location-scope-unbounded
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 0
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|

## security-auditor section

- Auditor / mode: security-auditor / focused read-only technical review (once), 2026-12-11
- Source revision: HEAD `28dea8e` + uncommitted tree on `fix/11-12-26-ui-bug`; sha256 prefix of the scoped `git diff` (backend-api-master/src, backend-api-auth/src, frontend/src/features/user-permission) + `migration.sql` = `9f5461f370a70b5b`
- Result: `advisory`. No new finding. Independently reproduced the sec-auditor hardening item by static trace
  (same root cause `delegated-admin-location-scope-unbounded`; not recorded a second time): `locationKeys` reach
  `auth.UserLocation` with a shape check only (`user-admin.service.ts:140-141`, `:201-204`, `:416-437`), and
  `isManageableTarget` (`delegation.ts:31-38`) compares permission grants only. Category hardening, verdict
  not-applicable, owner sa then backend; close before Phase 2 enforcement.
- Boundaries checked clear:
  - `locationMaster.userOptions` (`backend-api-master/src/master/router.ts:514`): `requireMasterGrant` session ->
    CURRENT authorization -> eligible license -> `user-and-permission:VIEW` (Super Admin passes), before any read;
    query with no input; returns active `{id,name}` only, bounded by `LOCATION_OPTIONS_LIMIT`; errors via `domainCall`.
    Exposure of active location names to user admins matches ADR-0068 D3.
  - Removed REST `GET user-admin/location-options` and tRPC `userAdmin.locationOptions`; frontend switched to master.
  - Update with only `permissions`: `validateSets(..., [])` -> `locationKeysError([])` returns null and
    `UserLocation` is untouched (`input.locationKeys !== undefined` guard); update with only `locationKeys` still
    validated; `assertGrantable` still runs whenever `permissions` is present. No validation bypass.
  - Regex anchored, lower-case uuid; Zod `max(64)`, 1–20, duplicates rejected; `all` exclusive. Unknown well-formed
    ids are inert by design (D3).
  - Migration: data only; the old allow-list was only `primary`, so the `DELETE ... <> 'primary'` drops no valid
    data; ends with every user on `all` (no access change in Phase 1); rollback SQL correct, drops ids assigned after
    release (accepted in ADR D7).
  - Frontend: location names rendered as React text; selection normalisation is UX only, the server re-validates.
- Limits: static review only; tests not run; no live DB or service contacted.
