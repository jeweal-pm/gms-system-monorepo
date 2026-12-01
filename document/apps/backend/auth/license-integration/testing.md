# Verification plan: auth license integration

- Feature / SA revision: `auth-license` / 2
- Status: planned; not run
- Approved contract/schema: SA revision 2 approved 2026-10-11; verification plan approved, not run

Current manifests provide auth/gateway build, typecheck and lint; no test runner is installed.
Do not claim automated unit/integration tests until the owner approves a test runner or adds
dependency. Backend should first add focused tests using the repository's approved tooling,
or document deterministic manual contract checks if no runner is approved.

Proposed mock-only test emails (scenario behavior is disabled in remote mode):

| Email local part | Signed mock claims/result |
|---|---|
| `license-valid` | active paid, expires in 90 days |
| `license-expiring` | active paid, expires in 7 days |
| `license-expired` | active, license expiry in the past |
| `license-revoked` | revoked |
| `license-suspended` | suspended |
| `license-pending` | no activated token / pending |
| `license-outage` | simulate upstream timeout; use verified cache/grace rules |

Exact scenario days/names are test-fixture proposals, not production business rules. The
expiring fixture (7 days remaining) is independent from the 7-day outage grace. Trial length
remains external license-server policy.

| Case | Setup/action | Expected result | Verification |
|---|---|---|---|
| BE-LIC-001 / 005 signature validation | Valid EdDSA token, altered signature, unsupported alg, unknown kid, wrong issuer/audience/instance/subject, malformed timestamps | Only valid pinned-key token accepted; all others denied, never grace | Unit/contract test |
| BE-LIC-006 state machine | active, expiring, expired, suspended/revoked, none, pending | Matches accepted statuses and boundary instants in UTC | Unit test |
| BE-LIC-003 gateway policy | unauthenticated, licensed, required, expired, revoked, unverifiable, restricted allow-list | Protected procedure enforced server-side; status/activate/logout reachable | Gateway test |
| BE-LIC-004 activation | malformed key, invalid, success, already activated, 429, timeout | Key never stored/logged; retry/idempotency and stable errors match contract | Auth integration test |
| BE-LIC-006 resilience | remote transient error with fresh/stale/no cache | Coalesced requests, bounded timeout/retry, grace only for verified eligible cache | Auth integration test |
| BE-LIC-002 / 008 persistence and email immutability | cache upsert, user deletion, concurrent resolution, email-change attempt | one row/user; cascade; old subject never grants access; licensed email change rejected without changing user/license | Prisma/PostgreSQL + auth integration |
| BE-LIC-007 CRM preflight | pending / usable active / none / expired / invalid signature / timeout / duplicate race | pending and eligible active permit create; others create no user and send no credential | auth/upstream integration |
| BE-LIC-008 immutable licensed email | attempt Better Auth email change for licensed account; create separate user under newly issued license | reject without changing account email or license binding; new account must pass CRM preflight; no transfer/rebind request is sent | Auth integration |
| BE-LIC-009 single session | concurrent successful logins for one user | exactly one deterministic newest session remains; old cookie rejected | PostgreSQL concurrency integration |
| BE-LIC-004 activation lockout | concurrent wrong keys, 3rd-failure boundary, one-minute expiry, success | lock after threshold with no concurrency bypass; success resets attempts | atomic database integration |
| BE-LIC-010 / 011 startup/config/capacity | mock in production, missing remote config, bounded refresh and cached verification | fail startup; no fallback; measure latency/pool/memory and preserve host headroom | process/config + bounded measurement; no unsupported guarantee |

After revision-2 approval: run `pnpm --filter @gem-crm/backend-api-auth lint`, `typecheck`, `build`,
Prisma schema validation/migration checks; run equivalent gateway lint/typecheck/build;
run contract/integration checks and inspect Compose config only if shared environment
configuration changes are approved. Record actual commands/results and never assert the
spec's <5 ms request claim without measurement. Do not execute tests before approval.

## Local token interoperability correction — 2026-11-30

This follow-up covers only GMS verification of the already approved License API contract.
The root cause was a mismatch between the issuer configured in local GMS and the issuer in
the signed token, plus `license_expires_at` arriving as a Unix-seconds number while the
contract requires an ISO-8601 string. The local CRM lookup itself returned HTTP 200 with an
active license, and the signature and remaining identity claims matched.

- Changed source: `backend-api-auth/src/license/license.service.ts`, `license.types.ts`, and
  `test/license/license-current.service.test.ts`; scoped `git diff` SHA-256:
  `cde54dd6de7b53b43316a454821222e9d93b5ccc3d4ba60606ab32475793dbbe`.
- Compatibility is restricted to signed claims: numeric expiry is accepted only as a safe
  integer Unix-seconds value that maps to a valid JavaScript date. Signature, key ID,
  algorithm, issuer, audience, instance, subject, license status, `iat`, and JWT `exp`
  checks remain enforced. ISO-8601 remains the upstream contract target.
- Local-only issuer configuration was aligned in ignored `.env`; only the auth container was
  recreated. Its startup reported no pending migrations. Runtime `resolveStatus` then
  returned `VALID` (`trial`, 31 days remaining) and populated the normal verified cache.
- Verification in the existing auth image: `pnpm exec vitest run --maxWorkers=1` — 112 passed,
  22 database-dependent skipped; `pnpm exec tsc --noEmit` — passed; scoped ESLint on the
  three changed files — passed. `git diff --check` — passed.
- Focused security review of the changed source: `sec-auditor` clear; `security-auditor`
  clear. Custom review agents were unavailable, so the primary agent applied each role's
  read-only review instructions sequentially as required by AGENTS.md. No full audit or
  browser verification was performed. Source revision was unchanged between the two reviews.
- License team follow-up remains open in
  [the handoff](../../../../coordination/handoffs/auth-license.md): configure the canonical
  issuer explicitly, emit the contract's ISO-8601 UTC expiry string, and rotate the affected
  instance API key through the approved secret channel.
- See the [completion record](../../../../task/done/2026-11-30-license-token-compatibility.md).
