# Session gate stability — 2026-12-03

## Result

Fixed the frontend session gate so a temporary session-check failure no longer logs the user out. After successful app entry, a Better Auth session refresh when returning to a Chrome tab no longer replaces the app shell with the session-check screen. Normal query refetching on tab focus remains enabled so visible data can update.

An explicit unauthenticated response (401) still signs the user out: notification streams stop, the session revoke is attempted, local tabs/preferences/account cache are cleared, and the app redirects to `/login?reason=session`.

No role or permission grants were changed.

## Verification

- Focused auth/shell/sign-out tests: 3 files, 14 tests passed.
- Full frontend suite: 185 files, 1,712 tests passed.
- Frontend typecheck and scoped ESLint passed.
- `git diff --check` passed.
- Two independent focused source reviews using the project `sec-auditor` and `security-auditor` instructions returned clear. The configured custom roles were unavailable; both reviews used separate explorer fallbacks on the same source diff.

## Validation gap

The fix has not been exercised in an authenticated UAT browser, so the ticket remains **needs-validation** until direct login, Chrome-tab return, and explicit 401 behavior are checked on `https://uat.gms-stone.com`. Any Network evidence should include request status only; do not share cookie values.

See [INV-20261203-001](../investigation/INV-20261203-001-domain-session-gate-focus-and-transient-error.md) for source evidence and the corrective ledger.
