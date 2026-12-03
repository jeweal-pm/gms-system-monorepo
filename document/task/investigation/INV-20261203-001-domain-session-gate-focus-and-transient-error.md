# INV-20261203-001 — Domain session gate signs out on check errors and remounts on focus

## Tracking

- Ticket revision: 2
- Status: needs-validation (pass 2 code and automated checks completed; UAT deployment/browser confirmation remains)
- Owner: frontend
- Priority: user-facing availability and session continuity
- Audit mode: targeted root-cause investigation; no full security audit requested
- Source revision at selection: `06f8dde` (`uat`); GitHub Actions deploy run `47024002809` succeeded for this revision, including public HTTPS ingress verification; user reports the symptom still reproduces on UAT
- Related records: [INV-20261102-001](INV-20261102-001-session-check-throttle-forces-login.md) fixed the original shared 429 bucket; this record captures the separate gate regression. [INV-20261111-001](INV-20261111-001-notification-stream-reconnect-renew-storm.md) covers cross-tab refresh-token rotation and is not being reopened without new evidence.
- Root-cause fingerprint: `domain-session-gate-misclassifies-transient-session-state-and-rechecks-entry-on-focus`
- Category: functional defect (availability/session continuity); no security exploit is asserted

## Evidence and impact

- Affected source: `frontend/src/features/auth/domain-session-gate.tsx`, `frontend/src/features/auth/license-session-state.ts`, and `frontend/src/features/home/app-shell.tsx`; Better Auth focus behavior was verified in the installed `frontend/src/lib/auth-client.ts` client setup and package implementation.
- Installed Better Auth 1.7.7 defaults `sessionOptions.refetchOnWindowFocus` to `true` and calls `fetchSession()` when the document becomes visible (`node_modules/.pnpm/better-auth@1.7.7*/node_modules/better-auth/dist/client/session-refresh.mjs`).
- In the deployed pass 1 source, Better Auth already fetched session on mount and refetched on focus, but `DomainSessionGate` added another initial `refetch()`. Separately, `AppShell.sessionView()` switched to its loading view whenever `isPending` was true, even when the shell retained a known session. This explains the visible checking flash on focus.
- In pass 1, an initially empty session was handled by the same `finishSession()` route used for session loss, producing `/login?reason=session` and a message that incorrectly implied an established session ended. Pass 2 now sends that initial no-session case to plain `/login`.
- Both the gate and shell can emit `/login?reason=session` for their respective auth-loss paths. A valid authenticated browser trace is unavailable here, so source evidence does not establish which HTTP status the user's UAT request received.
- No evidence indicates a UAT cookie-path or Nginx routing mismatch. The refresh cookie uses `/api/auth/refresh` in login and refresh handlers, matching the public route.

## Proposed work and acceptance

- Allowed paths: frontend auth session gate/client and shell session state plus targeted frontend auth tests, this record, and the linked completion report. No role/permission grant or schema changes.
- Fix: only run the domain-entry readiness gate until the first successful entry; keep the authenticated shell mounted for later focus/session updates. Treat a failed initial session check as retryable unless Better Auth explicitly reports unauthenticated; make Retry recheck Better Auth before domain readiness.
- Preserve Better Auth's cross-tab sign-out synchronization and existing focus-driven data freshness outside the entry gate.
- Acceptance: transient session check failures do not clear cookies or redirect; a confirmed absent/401 session still reaches login; after first successful entry, returning focus or receiving a new session object does not replace the shell with the checking screen; Retry can recover after a transient failure.
- Verification: focused auth state/gate tests, frontend typecheck and relevant test suite; inspect the final diff and focused security boundaries. A real UAT browser trace is not available from this workspace, so report that limitation separately.
- Pass 2 acceptance: do not make a second manual session request after Better Auth's initial `useSession` fetch; preserve the already-entered shell during focus-triggered pending checks; an initially absent session must route to plain `/login` without claiming an existing secure session ended; explicit unauthorized refresh/session outcomes still sign out and retain the session-ended reason.

## User selection and approval

- Selected revision: ticket revision 1, then corrective pass 2 selected by the user's report that the deployed fix still reproduces.
- User authorization: 2026-12-03, direct instruction “แก้ที”, followed by the report that the UAT symptom persists.
- Design/schema/API/dependency change: none.

## Corrective ledger

- Pass limit: 3 total (initial correction included).
- Passes allocated: 2.
- Active pass: none.
- User-authorized extension: none.

| Pass | Owner / revision | Hypothesis | Change | Verification / outcome | Next action |
|---|---|---|---|---|---|
| 1 | frontend / HEAD `9bf5edb` + final worktree diff `f9322db4d9c47252250d68d1b32ff7dc950ff716f705682699dc128a7fc84d6e` | The gate treated a transient session-check failure as signed-out and reran entry readiness on every Better Auth focus update. Focus review also required explicit 401 to clear the retained shell/session state. | Initial entry distinguishes confirmed unauthenticated from transient errors; transient failures show Retry, which refetches Better Auth. After ready, the gate does not remount on session refresh. AppShell signs out on explicit 401, stops streams, clears tabs/preferences/account cache, and redirects with `reason=session`. | `pnpm --filter frontend exec vitest run test/auth/license-session-state.test.ts test/home/session-guard.test.ts test/home/sign-out-flow.test.ts`: 3 files / 14 tests passed; `pnpm --filter frontend test`: 185 files / 1,712 tests passed; `pnpm --filter frontend typecheck`: passed; scoped ESLint: passed; `git diff --check`: passed. Two focused independent explorer fallbacks applied the `sec-auditor` and `security-auditor` review instructions; both clear on final diff. The named custom roles were unavailable. No UAT browser session/Network trace was available. | Code-level pass succeeded. Keep `needs-validation` until a signed-in UAT browser confirms direct entry, tab focus, and actual 401 sign-out behavior. No second correction pass is allocated without new failure evidence. |
| 2 | frontend / selected from `uat` HEAD `06f8dde`; source diff SHA-256 `573ad4b440e40bce958222de53ed99a40b67509f5317d5782a3ad4fe750c9b66`; commit `871c697f435fb04e791be44b5714bf9424194fe1` | New evidence: the user still sees repeated checking/redirect after the successful deploy of pass 1. Source inspection shows Better Auth `useSession()` already fetches on mount and refetches on window focus (`sessionOptions.refetchOnWindowFocus` defaults true), while the gate adds another initial `refetch()`. `AppShell.sessionView()` treats `isPending` as loading even when it has a retained authenticated session, so focus checks unmount the shell visually. The initial null-session branch also calls the same `finishSession()` used for a previously authenticated session and shows the misleading ended message. | Removed the duplicate initial session refetch; the gate relies on Better Auth's mount request and reruns after explicit retry. The shell stays mounted during pending focus checks when it has a previously seen session; explicit unauthorized still signs out. An initial no-session result routes to `/login` without the ended-session message. No role/permission changes. | Focused tests: 3 files / 15 tests passed. Full frontend suite: 185 files / 1,713 tests passed. Frontend typecheck and lint passed; `git diff --check` passed. Focused `sec-auditor` and `security-auditor` reviews both clear on this exact source hash; no findings. After aligning the stale local `node_modules` Next.js 16.4.1 to the lockfile's 16.4.6, production build passed in a temporary output directory; generated `tsconfig` changes were restored. A frozen install reported EACCES on the root-owned `packages/gms-storage/node_modules/.bin/tsc` path, but no manifest or lockfile changed. GitHub Actions deploy run [47038045485](https://github.com/jeweal-pm/gms-system-monorepo/actions/runs/47038045485) succeeded for commit `871c697`; all four app images were published and deployed, containers reported healthy, inventory migrations had no pending changes, and public HTTPS ingress returned HTTP 200. Direct unauthenticated probes of `/` and `/api/auth/get-session` also returned HTTP 200. | Code is deployed. Keep `needs-validation` until an authenticated UAT browser confirms first entry, tab focus, and explicit 401 sign-out; public ingress does not exercise the user's authenticated session. |

- Changed source paths: `frontend/src/features/auth/domain-session-gate.tsx`, `frontend/src/features/auth/license-session-state.ts`, `frontend/src/features/home/app-shell.tsx`; tests in `frontend/test/auth/license-session-state.test.ts` and `frontend/test/home/session-guard.test.ts`.
- Security reviews: separate focused `sec-auditor` and `security-auditor` explorer fallbacks reviewed the same source diff SHA-256 listed above; both were clear. The named custom role types were unavailable.
- Completion report: [2026-12-03 session gate stability](../done/2026-12-03-session-gate-stability.md).
- Final status / date: needs-validation / 2026-12-03. Remaining evidence: verify UAT in an authenticated browser; inspect status codes only and never share cookie values.
