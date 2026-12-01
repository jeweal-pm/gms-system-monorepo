# Frontend TODO: license session gate

- feature-id: `license-session-gate`
- revision: 1
- status: approved / in-progress (implementation complete; handoff verification incomplete)
- source: user report and screenshot/API response, 2026-11-30
- ui-spec: [ui-spec.md](../../apps/frontend/license-session-gate/ui-spec.md)
- dependencies: [dependencies.md](../../apps/frontend/license-session-gate/dependencies.md)
- backend-bundles: existing approved [auth license integration rev 2](../../apps/backend/auth/license-integration/api-contract.md); unchanged APIs only
- approved-revision: 1
- approved-by: Project owner
- approved-at: 2026-11-30T13:13:43+07:00
- approval-evidence: `แก้เลย`
- review-bundle: [UI spec](../../apps/frontend/license-session-gate/ui-spec.md), [data flow](../../apps/frontend/license-session-gate/data-fetching.md), [error handling](../../apps/frontend/license-session-gate/error-handling.md), [design system](../../apps/frontend/license-session-gate/design-system.md), [testing](../../apps/frontend/license-session-gate/testing.md), [sequence](../../diagram/license-session-gate-flow.md)

## Scope guard

Fix the false app-entry state when Better Auth has a session but the GMS domain access/refresh cookie is absent or unusable. Preserve the approved auth-license contract's restricted license status/activation path. Do not change role definitions, permission grants, permission matrix, module access decisions, `permission.mine`, backend permission middleware, or any user-permission UI.

No backend API, schema, package, container, or environment change is proposed. Use the existing auth refresh and `license.status`/`license.activate` operations.

## Implementation items

| Done | ID | Owner | Task / component | Allowed files | Depends on / requires-sa | Acceptance criteria | Verification |
|---|---|---|---|---|---|---|---|
| [x] | FE-LSG-001 | frontend | Verify refresh after login before routing to `/`; route status-specific outcomes, including `403 LICENSE_REQUIRED` | `frontend/src/features/auth/**` | Exact UI revision approval; existing auth license API rev 2 | No eligible app navigation unless refresh returns 204; REQUIRED remains eligible for activation | State and refresh classification tests pass; browser sign-in check pending |
| [x] | FE-LSG-002 | frontend | Gate app shell on session readiness; resolve runtime refresh refusal without retaining a false signed-in shell | `frontend/src/app/(app)/**`, `frontend/src/features/auth/**`, `frontend/src/lib/**` | FE-LSG-001; no permission behavior change | Hold protected content and streams while checking; invalid session or restricted license is handled; transient errors remain retryable | Full-suite auth tests pass; component/browser lifecycle check pending |
| [x] | FE-LSG-003 | frontend | Add standalone restricted license status/activation route | `frontend/src/app/**`, `frontend/src/features/auth/**` | Existing `authTrpc.license.status/activate`; exact UI revision approval | No app shell, menus, or streams; activation form only for REQUIRED; after activation app entry requires refresh 204 | Source implemented; component/browser activation check pending |
| [x] | FE-LSG-004 | frontend | Surface refresh refusal from domain fetch and notification renewal to the shared session gate | `frontend/src/lib/domain-trpc-fetch.ts`, `frontend/src/features/notifications/**` | FE-LSG-002; preserve transient retry behavior | Only rejected/explicit license-required refresh moves out of app; 503/network remains retryable; close streams before sign-out | Refresh classification and event tests pass; browser stream lifecycle check pending |

## Approval and revisions

Revision 1 approved by the owner's direct instruction `แก้เลย` on 2026-11-30. Implementation starts immediately against this exact scope.

## Handoffs, evidence, and completion

After approval, implement on the existing branch and preserve unrelated working-tree changes. Record automated/manual evidence in [testing.md](../../apps/frontend/license-session-gate/testing.md), run both focused security roles on the same final source revision, and write completion under `document/task/done/`. Update the task registry/latest pointer after selection; do not select this draft implicitly.

### Verification status (2026-11-30)

- Root cause addressed: Better Auth sign-in alone did not establish that GMS domain refresh credentials were usable. The app shell now waits for domain refresh; restricted license and invalid-session outcomes are separated. Explicit `403 LICENSE_REQUIRED` is routed to license access; other 403, 503, and network failures remain retryable.
- Automated: auth/session cases pass; lint, typecheck, and `git diff --check` pass. Full suite: 1495 passed, 2 unrelated existing memo-out-return fixture failures; details and source-review scope are in [testing.md](../../apps/frontend/license-session-gate/testing.md).
- Focused security: both project review definitions were applied sequentially by the primary agent because the custom reviewer roles are unavailable. Both scoped static reviews were clear; exact reviewed source bundle hash is recorded in testing.md. This is not a full security audit.
- Manual UI: not run because this execution environment has no browser/UI tool. See [customer report](../../testing/user-check/2026-11-30-license-session-gate.md). Keep this TODO in-progress until the browser journey is checked and unrelated suite failures are triaged.

## Corrective work

Root cause: the UI routes to the app on Better Auth sign-in success without confirming domain credentials. Remediation limit: 3 corrective passes total; allocated: 1; active: pass 1 (initial fix). User authorization: “งั้นแก้เลย แต่เรื่องของ role permission อย่าไปปรับของเขานะ” and approval of revision 1, 2026-11-30. Preserve this ledger across all implementation/review roles.

### Corrective pass 2 — session-gate and logout flicker (allocated 2026-11-30)

- Work ID / root-cause fingerprint: `license-session-gate` / repeated Better Auth session
  reads and notification stream teardown during post-login readiness checks.
- Selection: owner reported that login now succeeds but the UI flickers rapidly; this is a
  direct correction to the approved session-gate implementation. No permission behavior
  changes are allowed.
- New evidence: the latest captured Nginx burst was at 08:27 UTC and may predate this flicker
  report; correlation is not established. That burst contained 178 successful
  `GET /api/auth/get-session` responses (HTTP 200) and 162 master plus 161 inventory
  notification stream requests (mostly client-cancelled HTTP 499) within 14 seconds. The
  two observed `/api/auth/refresh` requests both returned 204. No equivalent requests were
  seen in the last two minutes of this investigation.
- Diagnosed implementation risk: both `DomainSessionGate` and `AppShell` independently run
  a fresh session `refetch()` at app entry. The gate's effect also depends on `isPending`
  while cancelling its in-flight completion, allowing another check when pending state
  changes before `sessionCheckDone` is set. This can cause duplicate startup checks or a
  loop when no session is cached. It does not by itself explain the earlier 14-second burst,
  so the root cause of the current visual flicker remains unconfirmed until it is correlated
  with a fresh browser repro. The code change makes the gate check one-shot and removes the
  redundant AppShell startup refetch while preserving its in-session retry and sign-out
  handling.
- Owner: frontend. Allowed paths: `frontend/src/features/auth/domain-session-gate.tsx`,
  `frontend/src/features/home/app-shell.tsx`, focused auth/session tests and their existing
  testing record. Preserve unrelated working-tree changes.
- Acceptance: no repeated initial session checks; a valid login reaches the shell without
  shell/gate loading oscillation; streams remain mounted after readiness; the normal
  signed-out and transient-error behavior remains intact; no role or permission changes.
- Verification plan: targeted session-gate tests, relevant frontend test suite, typecheck,
  scoped lint, `git diff --check`; inspect fresh local access-log counts after the source is
  active. Browser visual confirmation remains required if available.
- Pass limit remains three total. Passes allocated: 2 (initial implementation plus this
  corrective pass). Active: pass 2; verification incomplete pending resource-bounded
  typecheck and correlated browser/access-log confirmation. No fourth pass is authorized.
- Pass 2 evidence: focused auth/session tests 8 passed; scoped lint passed; full frontend
  suite 1,496 passed and 2 unrelated memo-out-return tests failed; frontend typecheck passed
  in a 2 GiB, 1 CPU one-shot container; `git diff --check` passed. Source and tests are
  recorded in the feature testing document. The visual flicker has not been re-observed
  after the change, and the earlier access-log burst is not correlated to the report.

- Owner follow-up: the user clarified that the rapid flicker occurs specifically after
  clicking **Sign out**. Source inspection confirmed overlapping transitions: Better Auth
  clears the session, causing the signed-out effect to `router.replace("/login")`, while
  the sign-out handler independently clears tab/sidebar/cache state, replaces the route,
  and calls `router.refresh()`. This made the earlier startup-only hypothesis incomplete.
- Pass 2 correction: added a single-flight sign-out guard, suppressed the automatic
  signed-out redirect while explicit logout is in progress, held a stable “Signing out…”
  state if the session clears before navigation, and made the explicit handler clear local
  state and navigate once after the revoke attempt. Removed the extra `router.refresh()`.
  If revocation fails due to network error, local state is still cleared and the user is
  returned to login. Role and permission behavior is untouched.
- Logout-focused tests cover redirect suppression, action ordering, and cleanup/navigation
  after revoke failure. This pass remains pending browser confirmation; no visual logout
  journey or correlated fresh access-log capture is available in this environment.
