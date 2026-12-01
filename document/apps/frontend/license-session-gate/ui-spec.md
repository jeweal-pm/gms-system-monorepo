# UI specification: license session gate

- Feature ID / revision: `license-session-gate` / 1
- Status: draft; owner review required before implementation
- Source: user report and browser screenshot at `localhost:8091` (2026-11-30); API responses for `/api/auth/refresh` and `/api/master/notifications/stream`
- Viewport / source dimensions: desktop screenshot; responsive behavior follows the current GMS app shell and login page
- Inspection evidence: source inspection of Better Auth login, app shell, auth tRPC license routes, domain refresh helper, and notification stream
- Requirements / main flow: [license session gate flow](../../../diagram/license-session-gate-flow.md)
- Review bundle: this file, [data flow](data-fetching.md), [error handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md); central TODO: [license-session-gate](../../../task/todo/license-session-gate.md)

## Problem and behavior

The current login form navigates to `/` after Better Auth reports success. The app shell then trusts the Better Auth session alone. Domain services separately require the short-lived `gms_access` cookie; `/api/auth/refresh` can return 401 when the refresh credential is absent or unusable. This leaves a signed-in-looking shell while domain requests and notification streams fail.

The accepted `auth-license` revision 2 contract keeps license status and activation available to an authenticated user in a restricted license state. Therefore, the app must distinguish a restricted license session from an eligible application session; it must not change license or GMS role-permission rules.

## Proposed user flow

1. After username/password sign-in, confirm domain session readiness through the existing same-origin refresh endpoint before navigating to the full app.
2. On refresh `204`, the refresh cookie was accepted and a new access cookie was issued; clear prior account cache and continue to `/`.
3. On refresh `401`, query the existing authenticated `license.status` operation. `REQUIRED` routes to a restricted license activation page; `EXPIRED` and `REVOKED` route to a restricted status view; `UNVERIFIABLE` shows a retryable service-status view. None renders the GMS app shell or notification streams.
4. If the license state is `VALID`, `EXPIRING`, or `GRACE` but refresh returns 401, treat this as an invalid domain session: clear the Better Auth session and account cache, stop notification streams, and return to `/login` with a plain sign-in-again message.
5. A refresh `503` or network failure shows a retryable session-check error; it must not report successful app entry or clear the session as if the credentials were invalid.
6. License activation remains available only for the contract-supported `REQUIRED` state. After successful activation, retry refresh; enter the app only after `204`. If activation succeeds but no refresh family exists, sign out and ask the user to sign in again so the normal login flow can issue domain cookies.
7. On app-shell mount/reload, perform the same readiness check before rendering protected pages or opening streams. After mount, a refresh `401` from a domain read or stream renewal triggers the same state resolution. Transient `5xx`/network errors do not sign the user out.

## Page structure and states

- Full application shell: existing layout, rendered only after readiness succeeds.
- Restricted license page: standalone page outside `(app)`; clear status heading, short explanation, activation form for `REQUIRED`, retry action for `UNVERIFIABLE`, and sign-out action. It has no sidebar, role-based menu, tabs, or notification bell.
- Session-check loading: compact full-page loading state; do not briefly render the protected shell while readiness is unknown.
- Session-invalid: return to the existing login screen with a non-sensitive explanation.
- Layout must fit narrow mobile widths with vertical scrolling and no horizontal overflow. Reuse existing GMS typography, semantic colors, buttons, and form conventions.

## Component inventory

| ID | Region / component | Existing implementation | Proposed state |
|---|---|---|---|
| FE-LSG-001 | Login readiness | `features/auth/login-form.tsx` | Loading, app-ready, license-restricted, invalid-session, temporary-check-error |
| FE-LSG-002 | App entry/session gate | `(app)/layout.tsx`, `features/home/app-shell.tsx` | Hold children/streams until readiness resolves; recover expired refresh state |
| FE-LSG-003 | Restricted license page | New route and component | Required/expired/revoked/unverifiable; activation only for `REQUIRED` |
| FE-LSG-004 | Refresh unauthorized signal | `lib/domain-trpc-fetch.ts`, notification stream adapter | Distinguish refresh 401 from transient failure and notify the shell |

No role or permission view is changed. `permission.mine`, grant queries, permission matrices, and menu filtering remain as implemented.

## Interaction and data

Use existing same-origin `POST /api/auth/refresh`, `authTrpc.license.status`, and `authTrpc.license.activate`. Do not add an API, dependency, database field, or license-server request from the browser. Full operations and states are specified in [data-fetching](data-fetching.md) and [error handling](error-handling.md).

## Dependencies and traceability

Reuse Better Auth, TanStack Query/tRPC, React, and the existing coordinated refresh helper. No package proposal. See [dependencies](dependencies.md) and TODO IDs FE-LSG-001…004.
