# INV-20261203-001 — Domain session gate signs out on check errors and remounts on focus

## Tracking

- Ticket revision: 1
- Status: needs-validation (implementation and automated checks pass; UAT browser verification is unavailable)
- Owner: frontend
- Priority: user-facing availability and session continuity
- Audit mode: targeted root-cause investigation; no full security audit requested
- Source revision: `9bf5edb` (`uat`); working tree has unrelated untracked perf-test/workspace files
- Related records: [INV-20261102-001](INV-20261102-001-session-check-throttle-forces-login.md) fixed the original shared 429 bucket; this record captures the separate gate regression. [INV-20261111-001](INV-20261111-001-notification-stream-reconnect-renew-storm.md) covers cross-tab refresh-token rotation and is not being reopened without new evidence.
- Root-cause fingerprint: `domain-session-gate-misclassifies-transient-session-state-and-rechecks-entry-on-focus`
- Category: functional defect (availability/session continuity); no security exploit is asserted

## Evidence and impact

- Affected source: `frontend/src/features/auth/domain-session-gate.tsx` and `frontend/src/lib/auth-client.ts`.
- Installed Better Auth 1.7.7 defaults `sessionOptions.refetchOnWindowFocus` to `true` and calls `fetchSession()` when the document becomes visible (`node_modules/.pnpm/better-auth@1.7.7*/node_modules/better-auth/dist/client/session-refresh.mjs`).
- `DomainSessionGate` currently reacts to every `session` object change by returning to `checking` and rerunning domain-token readiness. This removes the app shell while users return to the Chrome tab, appearing as a page refresh.
- On initial load, the gate ignores the Better Auth `error`. When `session` is empty after a network/429/5xx check failure, it calls `finishSession()` and redirects to `/login?reason=session`. `AppShell` already preserves the last known session for failed checks, but it is mounted behind this gate.
- The exact `/login?reason=session` path is emitted only by `DomainSessionGate.finishSession()`. A valid authenticated browser trace is unavailable here, so this evidence identifies the faulty decision path; it does not prove which HTTP status the user's UAT request received.
- No evidence indicates a UAT cookie-path or Nginx routing mismatch. The refresh cookie uses `/api/auth/refresh` in login and refresh handlers, matching the public route.

## Proposed work and acceptance

- Allowed paths: frontend auth session gate/client and targeted frontend auth tests, plus this record. No role/permission grant or schema changes.
- Fix: only run the domain-entry readiness gate until the first successful entry; keep the authenticated shell mounted for later focus/session updates. Treat a failed initial session check as retryable unless Better Auth explicitly reports unauthenticated; make Retry recheck Better Auth before domain readiness.
- Preserve Better Auth's cross-tab sign-out synchronization and existing focus-driven data freshness outside the entry gate.
- Acceptance: transient session check failures do not clear cookies or redirect; a confirmed absent/401 session still reaches login; after first successful entry, returning focus or receiving a new session object does not replace the shell with the checking screen; Retry can recover after a transient failure.
- Verification: focused auth state/gate tests, frontend typecheck and relevant test suite; inspect the final diff and focused security boundaries. A real UAT browser trace is not available from this workspace, so report that limitation separately.

## User selection and approval

- Selected revision: this record revision 1, created under the user's direct instruction to fix the reported behavior.
- User authorization: 2026-12-03, “แก้ที”.
- Design/schema/API/dependency change: none.

## Corrective ledger

- Pass limit: 3 total (initial correction included).
- Passes allocated: 1.
- Active pass: none.
- User-authorized extension: none.

| Pass | Owner / revision | Hypothesis | Change | Verification / outcome | Next action |
|---|---|---|---|---|---|
| 1 | frontend / HEAD `9bf5edb` + final worktree diff `f9322db4d9c47252250d68d1b32ff7dc950ff716f705682699dc128a7fc84d6e` | The gate treated a transient session-check failure as signed-out and reran entry readiness on every Better Auth focus update. Focus review also required explicit 401 to clear the retained shell/session state. | Initial entry distinguishes confirmed unauthenticated from transient errors; transient failures show Retry, which refetches Better Auth. After ready, the gate does not remount on session refresh. AppShell signs out on explicit 401, stops streams, clears tabs/preferences/account cache, and redirects with `reason=session`. | `pnpm --filter frontend exec vitest run test/auth/license-session-state.test.ts test/home/session-guard.test.ts test/home/sign-out-flow.test.ts`: 3 files / 14 tests passed; `pnpm --filter frontend test`: 185 files / 1,712 tests passed; `pnpm --filter frontend typecheck`: passed; scoped ESLint: passed; `git diff --check`: passed. Two focused independent explorer fallbacks applied the `sec-auditor` and `security-auditor` review instructions; both clear on final diff. The named custom roles were unavailable. No UAT browser session/Network trace was available. | Code-level pass succeeded. Keep `needs-validation` until a signed-in UAT browser confirms direct entry, tab focus, and actual 401 sign-out behavior. No second correction pass is allocated without new failure evidence. |

- Changed source paths: `frontend/src/features/auth/domain-session-gate.tsx`, `frontend/src/features/auth/license-session-state.ts`, `frontend/src/features/home/app-shell.tsx`; tests in `frontend/test/auth/license-session-state.test.ts` and `frontend/test/home/session-guard.test.ts`.
- Security review limitation: `.codex/agents/sec-auditor.toml` and `.codex/agents/security-auditor.toml` roles could not be launched in this environment; both focused reviews were performed by separate `explorer` agents using those role instructions, on the same final diff.
- Completion report: [2026-12-03 session gate stability](../done/2026-12-03-session-gate-stability.md).
- Final status / date: needs-validation / 2026-12-03. Remaining evidence: verify on UAT in an authenticated browser; inspect status codes only and never share cookie values.
