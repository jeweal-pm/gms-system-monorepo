# Session gate stability — 2026-12-03 (corrective pass 2)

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

Pass 2 has not been deployed or exercised in an authenticated UAT browser. The ticket remains **needs-validation** until the corrected image is deployed and direct login, Chrome-tab return, and explicit 401 behavior are checked on `https://uat.gms-stone.com`. Any Network evidence should include request status only; do not share cookie values.

See [INV-20261203-001](../investigation/INV-20261203-001-domain-session-gate-focus-and-transient-error.md) for source evidence and the corrective ledger.
