# Local GMS license-token compatibility correction

- Date: 2026-11-30 (Asia/Bangkok)
- Scope: Local GMS auth license-token verification and License service team handoff.
- Authorization: User directly instructed GMS-side correction and requested the License team changes.
- Root cause: The active local License lookup returned HTTP 200, but the JWT issuer differed from GMS's configured issuer. The signed `license_expires_at` value was a Unix-seconds number, while the accepted API contract requires an ISO-8601 date-time string. Either mismatch caused the signed token to be rejected and surfaced as `UNVERIFIABLE`.
- GMS change: Accept either the contract ISO string or a safe integer Unix-seconds expiry after verifying the signed JWT. Keep EdDSA/key ID, issuer, audience, instance, subject, status, `iat`, and JWT `exp` validation. The ISO string remains the required License API output format.
- Local runtime: Updated only ignored local `.env` issuer configuration and recreated only `backend-api-auth`. Container startup reported no pending migrations. Runtime license status resolved to `VALID`, type `trial`, 31 days remaining. Production environment was not changed.
- Data/authorization: No role or module permission code/data changed. No database schema or migration changes.
- Corrective ledger: Root cause = signed License token interoperability; initial pass 1 of 3; direct user authorization; resolved on first pass.
- Changed source scoped `git diff` SHA-256: `cde54dd6de7b53b43316a454821222e9d93b5ccc3d4ba60606ab32475793dbbe`.
- Verification: Auth Vitest suite: 112 passed, 22 database-dependent skipped; `pnpm exec tsc --noEmit` passed; scoped ESLint passed; `git diff --check` passed. Runtime `resolveStatus` passed. Browser sign-in journey was not checked.
- Focused security review: Both required outcomes were clear on the same source bundle. Custom review agents were unavailable; primary applied the role definitions sequentially per the AGENTS.md fallback. No full security audit was run.
- License team handoff: [auth-license handoff](../../coordination/handoffs/auth-license.md) asks the team to (1) set `LICENSE_TOKEN_ISSUER` explicitly to the agreed canonical issuer, (2) emit `license_expires_at` as ISO-8601 UTC in lookup/refresh/activation tokens, and (3) rotate the affected instance API key via the approved secret channel. This document contains no credential value. The handoff is prepared in the repository; it was not sent through an external channel.
- Related records: [auth-license TODO](../todo/auth-license.md), [backend verification](../../apps/backend/auth/license-integration/testing.md), [License API contract](../../spec/0005-license-server-api.md).
