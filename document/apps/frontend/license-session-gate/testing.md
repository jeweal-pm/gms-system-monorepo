# Frontend acceptance and verification: license session gate

- UI revision: 1 (approved)
- Relevant TODO/API revisions: [central TODO](../../../task/todo/license-session-gate.md), [auth license API rev 2](../../backend/auth/license-integration/api-contract.md)

## Implementation and verification status

Implementation is present. Handoff remains verification-incomplete because the full frontend suite has two unrelated failures and manual browser checks were unavailable. The scoped auth tests, lint, and typecheck pass.

## Automated coverage

| Target / behavior | Unit case | Integration case | Boundary / fixture | Result |
|---|---|---|---|---|
| Refresh classification / FE-LSG-001, FE-LSG-004 | Ready, unauthorized, explicit `LICENSE_REQUIRED`, unrelated 403, 503, network failure | Protected safe read retries only after successful refresh; refresh refusal is surfaced | Controlled same-origin fetch | Passed; included in full suite |
| License/app-entry decisions / FE-LSG-001, FE-LSG-003 | Eligible, REQUIRED, EXPIRED, REVOKED, UNVERIFIABLE, retry and activation eligibility | Login decision uses existing license status after refresh 401 | State helper and existing auth tRPC | Passed; included in full suite |
| Notification refresh signal / FE-LSG-004 | Refresh 401 emits one app-gate event; explicit `LICENSE_REQUIRED` remains distinguishable | Existing notification renew callback calls the shared refresh helper | EventTarget and controlled fetch | Passed; included in full suite |
| Login, app shell gate, and license page components | Not directly rendered in an automated component test | Browser journey not exercised | Browser/UI tool unavailable in this run | Not run; see [manual user check](../../../testing/user-check/2026-11-30-license-session-gate.md) |

Commands and results:

- `pnpm test`: **1495 passed, 2 failed** across 163 files. Both failures are existing `memo-out-return` fixture assertions at `frontend/test/memo-out-return/memo-out-return.test.ts:101` and `:108`, which receive `dueDate` where the fixture expects no validation paths. The auth/session tests passed in this run.
- `pnpm run lint`: passed.
- `pnpm run typecheck` in the existing frontend container's shared workspace: passed.
- `git diff --check`: passed.

## Security review before handoff

| Reviewer | Source revision / scope | Status | Evidence / ticket IDs |
|---|---|---|---|
| `sec-auditor` | Focused static review of login, refresh classification, app-session gate, license page, and existing authenticated license status/activation contract. `HEAD 4abf342` plus dirty changes; source bundle SHA-256 `d969b066d710ce6cc1d7346f2121c98cb032dfe8e149db458bafeb771750943a` | Clear; no actionable finding | Static trace confirmed the app shell renders only after domain refresh 204; `license.status`/`activate` remain authenticated; license eligibility and permissions remain server-enforced. No security ticket. Custom role unavailable; primary applied the role definition sequentially per AGENTS fallback. No browser/security sandbox validation. |
| `security-auditor` | Same exact source bundle and scoped paths, separately checked against its read-only review definition | Clear; no actionable finding | Client routing only controls presentation; it does not grant domain authorization. `LICENSE_REQUIRED` response parsing changes route selection only; unrelated 403 remains unavailable. Cache is cleared immediately after successful sign-in, before restricted routes. No role/permission source changed. No security ticket. Custom role unavailable; primary applied the role definition sequentially per AGENTS fallback. |

## UI acceptance

| Case ID | Starting state | User actions | Expected result | Viewport / keyboard | Evidence |
|---|---|---|---|---|---|
| LSG-UI-01 | License valid, refresh works | Sign in | App opens after readiness; existing role-derived menus are unchanged | Desktop/mobile | Not run — no browser/UI tool available |
| LSG-UI-02 | License REQUIRED, refresh 401 or `403 LICENSE_REQUIRED` | Sign in | No GMS shell or streams; activation-only restricted page appears | Desktop/mobile | Not run — no browser/UI tool available |
| LSG-UI-03 | License EXPIRED/REVOKED | Sign in | Restricted status page, no activation field unless status is REQUIRED | Desktop/mobile | Not run — no browser/UI tool available |
| LSG-UI-04 | License UNVERIFIABLE / upstream unavailable | Sign in, retry | Retry feedback; no false sign-out on transient failure | Desktop/mobile/keyboard | Not run — no browser/UI tool available |
| LSG-UI-05 | License eligible but refresh 401 | Sign in or app refresh | Session/cache cleared, stream stopped, return to login | Desktop/mobile | Not run — no browser/UI tool available |
| LSG-UI-06 | License activation succeeds | Enter valid issued key | Refresh returns 204, then app opens without permission changes | Desktop/mobile/keyboard | Not run — no browser/UI tool available |

Manual browser verification is still required before marking the TODO done. Do not interpret test or static-review results as a browser pass.

## Corrective pass 2 — rapid post-login flicker — 2026-11-30

The gate now owns the single fresh Better Auth check before mounting `AppShell`. The shell no
longer starts a second entry check; its existing transient-error retry, last-known-session
handling, and signed-out redirect remain. The gate also latches its initial refetch so a
pending-state transition cannot cancel completion and start another check.

### Verification

- Focused tests: `test/auth/license-session-state.test.ts` and
  `test/home/session-guard.test.ts` — 8 passed.
- Full frontend suite: 163 files, 1,496 passed, 2 failed. Both failures remain in
  `test/memo-out-return/memo-out-return.test.ts` (lines 101 and 108), where the existing
  fixture receives an unexpected `dueDate` validation path; unrelated to session gating.
- TypeScript: `pnpm --filter frontend typecheck` passed in a one-shot container limited to
  2 GiB and 1 CPU.
- Scoped ESLint for the changed frontend files passed; `git diff --check` passed.
- Runtime/browser confirmation is incomplete. The captured Nginx burst from 08:27 UTC
  (178 session reads and repeated stream cancellations) was not time-correlated to this
  flicker report; no equivalent traffic appeared in the last two minutes during follow-up.
  Therefore the change reduces duplicated startup checks but is not yet confirmed to stop
  the reported rapid visual flicker.

### Focused security review

Reviewed files: `domain-session-gate.tsx`, `license-session-state.ts`, `app-shell.tsx`, and
`license-session-state.test.ts`. Scope fingerprint (ordered file SHA-256 list):
`78d64e24344f37562c1cb10497567d33afe31a61b9ceb119af13f10823c81ee0`.

| Reviewer | Result | Evidence / limits |
|---|---|---|
| `sec-auditor` | Clear | The shell is rendered only after the gate has a Better Auth session and domain refresh returns 204. The one-shot latch changes request coordination only. License restriction handling, backend authorization and permission grants are untouched. No actionable finding. |
| `security-auditor` | Clear | Removed only the duplicate shell mount check; the parent gate remains the entry boundary. Transient session errors still retry, and a missing session remains signed out. No role/permission or API authorization path changed. No actionable finding. |

Custom reviewer agents were unavailable; the primary agent applied each role's read-only
definition sequentially. Both reviews used the same changed-source fingerprint. No full
security audit or browser security check was performed.

## Logout flicker follow-up — corrective pass 2

The owner clarified that the rapid flicker occurs after clicking **Sign out**. Inspection
found two overlapping navigation paths: the session hook's `signed-out` effect redirected
while the explicit handler was still clearing local state; the handler then issued another
replace and a router refresh. The shell now suppresses the automatic redirect during an
explicit sign-out, ignores duplicate sign-out calls, holds a stable status if the session
clears early, clears local state even if server revocation fails, and navigates once. The
extra `router.refresh()` was removed. No role/permission code or policy changed.

- `pnpm exec vitest run test/home/sign-out-flow.test.ts test/home/sign-out-reset.test.ts test/auth/license-session-state.test.ts test/home/session-guard.test.ts`: **4 files, 14 tests passed**.
- Scoped ESLint for `app-shell.tsx`, `sign-out-flow.ts`, and the two sign-out tests: passed.
- `pnpm run typecheck`: failed in unrelated auth backend generated-code/dependency types
  (`backend-api-auth/src/database/prisma-client.ts` cannot resolve
  `../generated/prisma/client`, with cascading implicit-`any` errors in backend auth and
  `frontend/src/features/user-permission/api.ts`). No type errors were reported in the
  changed logout files. A prior typecheck of the existing session-gate change passed in a
  resource-bounded container; this run is recorded as blocked by the current workspace's
  generated Prisma client state.
- `git diff --check`: passed.
- Browser logout journey and post-change access-log correlation: not available; visual fix is not claimed as confirmed.

### Focused security review of logout flow

Reviewed the exact logout source revision and boundary: authenticated user action → Better
Auth session revocation attempt → local tab/sidebar/query-cache cleanup → `/login` route.
Authorization continues to be enforced by the existing session and backend permission
checks; route handling does not grant access. Local cleanup and navigation still run if the
revocation request fails, and the change does not reveal credentials or alter role data.
No actionable security finding was identified. Review limitations: static source review
only; no browser, live service, or security sandbox validation.

| Reviewer | Result | Evidence / limits |
|---|---|---|
| `sec-auditor` | Clear | Focused static review of the logout transition, cleanup, and route guard; no permission/API authorization changes. |
| `security-auditor` | Clear | Separately applied its read-only review definition to the same source fingerprint; no actionable trust-boundary issue. |

Exact reviewed source fingerprint (ordered SHA-256 entries for `app-shell.tsx`,
`sign-out-flow.ts`, `sign-out-flow.test.ts`, `sign-out-reset.test.ts`):
`2b7deaf0e82597067897d8acae97b55c1953123a7b8b54ea7fa98010713c781a`,
`3b11d338cb68a936d2a36f0a53d27567adeb442c9c81cf678df735e38b5fcc04`,
`e0fb9fea93fbe9da7edf88f006ccf77e8be4cba4f52845e21994582c04ddec97`,
`966bd71cdb4764bba52826793ce16861cee6e9781929265db285908b6be90cc0`.

Custom reviewer agents were unavailable; the primary agent applied both role definitions
sequentially as required by the project fallback. This was not a full security audit.
