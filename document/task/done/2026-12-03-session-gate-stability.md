# Session gate stability — 2026-12-03 (corrective passes 2–3)

## Result

The first fix was deployed, but the user confirmed that the session-check screen and `/login?reason=session` still recurred. Pass 2 found that Better Auth already performs an initial `useSession()` fetch and refreshes on window focus, while the gate also issued a second initial fetch. The shell then replaced itself with a loading screen during each pending focus refresh, even when it had a known session.

Pass 2 removes that extra fetch. After the shell has seen an authenticated session, it remains mounted while a focus-triggered session check is pending. A confirmed unauthorized result still signs out. When there is no session on initial entry, the gate goes to `/login` without displaying the inaccurate “Your secure session ended” message. No role or permission grants were changed.

An explicit unauthenticated response (401) still signs the user out: notification streams stop, the session revoke is attempted, local tabs/preferences/account cache are cleared, and the app redirects to `/login?reason=session`.

No role or permission grants were changed.

## Verification

- Focused auth/shell/sign-out tests: 3 files, 15 tests passed.
- Full frontend suite: 185 files, 1,713 tests passed.
- Frontend typecheck and lint passed.
- `git diff --check` passed.
- Focused `sec-auditor` and `security-auditor` source reviews both returned clear on source diff SHA-256 `573ad4b440e40bce958222de53ed99a40b67509f5317d5782a3ad4fe750c9b66`.
- Production build passed with Next.js 16.4.6 after synchronizing the stale local `node_modules` to the committed lockfile, using a temporary build output directory because `frontend/.next` is root-owned. Generated `tsconfig` edits were restored. `pnpm install --frozen-lockfile` itself reported EACCES on the root-owned `packages/gms-storage/node_modules/.bin/tsc` path, but manifests and the lockfile remained unchanged.

## Validation gap

Pass 2 was pushed as commit `871c697f435fb04e791be44b5714bf9424194fe1` and deployed successfully by [UAT workflow run 47038045485](https://github.com/jeweal-pm/gms-system-monorepo/actions/runs/47038045485). All app images deployed; containers were healthy, Inventory reported no pending migrations, and public HTTPS ingress returned HTTP 200. Direct unauthenticated probes of `/` and `/api/auth/get-session` also returned HTTP 200.

The ticket remains **needs-validation** until an authenticated browser confirms first entry, Chrome-tab return, and explicit 401 behavior on `https://uat.gms-stone.com`. Public ingress checks do not validate the user's authenticated cookie/session. Any Network evidence should include request status only; do not share cookie values.

See [INV-20261203-001](../investigation/INV-20261203-001-domain-session-gate-focus-and-transient-error.md) for source evidence and the corrective ledger.

## Pass 3 — fresh-browser cache failure

After pass 2, the user reported that every browser/device needed Ctrl+F5 on the first visit after restarting the browser. Live UAT headers showed `/` was a static prerender cache hit with `s-maxage=31536000`, while `/login` used `private, no-cache, no-store`. Frontend source did not register a service worker.

The protected `(app)` route layout now opts into `force-dynamic`, with the existing `DomainSessionGate` and `AppShell` kept in a client wrapper. This prevents protected HTML/RSC route payloads from being prerendered independently of the live session. No auth, role, or permission behavior changed.

- Full frontend suite: 202 files, 1,844 tests passed; focused auth/cache suite: 3 files, 13 tests passed.
- Frontend typecheck and lint passed.
- Production build passed; Next classified `/` and all protected routes as dynamic. `/login` and `/license` remain outside the route group.
- Focused `sec-auditor` and `security-auditor` reviews both clear; source patch SHA-256 `becfcb4689ba27b9dea20f5086202a747c6b5905937c11cd313fc0c879e9bc56`.
- Merged latest `origin/dev` into `uat` at `52ab3b1`; fix commit `790bde4` was pushed.
- UAT deploy [47144356415](https://github.com/jeweal-pm/gms-system-monorepo/actions/runs/47144356415) completed successfully. After deployment, `/` and `/setup` returned HTTP 200 and `private, no-cache, no-store, max-age=0, must-revalidate`; Cloudflare reported `DYNAMIC`. The prior one-year `/` cache header is gone.

The route-cache fix is deployed, and public response headers confirm it is active. The user then reported fresh-start login still fails and clarified that the app appears briefly after submitting login, then signs out/redirects. This means pass 3 did **not** satisfy full login acceptance and points to a check after successful sign-in, though the exact cause remains unconfirmed. A no-cookie `GET /api/auth/get-session` returns 200/no-store; `POST /api/auth/refresh` with valid same-origin/CSRF headers and no cookie returns the expected 401/no-store. Neither probe exercises the user's browser session. The canonical ticket remains **needs-validation**; the user explicitly authorized one extension to four total corrective passes. Pass 4 is not allocated until first-load Network evidence supports a new diagnosis. Useful evidence is the status for `sign-in/username`, subsequent `get-session` and `refresh`, plus whether the URL becomes `/login?reason=session`; do not share Cookie or Set-Cookie values.

## Dev merge and UAT deployment — 2026-12-08

- Merged `origin/dev` at `8f34a25` into `uat` as `09bbb12815c8fa0b378ec3782ea5f62743052933`. Untracked workspace files were preserved.
- Login conflict resolution retained the current `dev` design, blank credential fields, and `Welcome back` heading while preserving `uat`'s fixed-message `/login?reason=session` and `/login?reason=license` handling plus the post-sign-in access refresh/license gate. No role or permission logic was changed.
- Added the missing tRPC context mock and a session-message render assertion to `frontend/test/auth/login-design.test.ts`. Focused auth/session tests passed: 4 files, 27 tests. `git diff --check` passed.
- `pnpm install --frozen-lockfile` confirmed the lockfile is current but local linking stopped with `EACCES` at a pre-existing root-owned `packages/gms-storage/node_modules/.bin/tsc`. GitHub runner installed the locked dependencies successfully.
- UAT workflow [48045695129](https://github.com/jeweal-pm/gms-system-monorepo/actions/runs/48045695129) passed lint, workspace build, typecheck, full Vitest, Compose validation, published all four images, deployed them, and passed public HTTPS ingress validation. After deploy, `/`, `/login`, and `/api/auth/get-session` each returned HTTP 200.
- Focused review fallback: named custom auditor types were unavailable, so the parent read and followed `.codex/skills/sec-auditor/SKILL.md` and `.codex/agents/security-auditor.toml` sequentially on source `09bbb12`. Both scoped checks were clear for the login/session merge paths (`frontend/src/app/login/page.tsx`, `frontend/src/features/auth/login-form.tsx`, and `frontend/test/auth/login-design.test.ts`); no actionable finding or investigation ticket. Scope was limited to the conflict-resolved login/session boundary and did not constitute a full audit or authenticated-browser test.
- The deploy verifies public availability only. Fresh normal/incognito authenticated login behavior still requires browser confirmation; the existing investigation status remains `needs-validation`.
