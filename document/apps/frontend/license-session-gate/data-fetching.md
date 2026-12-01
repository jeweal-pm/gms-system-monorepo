# Frontend data flow: license session gate

- UI revision: 1 (draft)
- Related approved API contract: [auth license integration, revision 2](../../backend/auth/license-integration/api-contract.md)
- Backend requirement: unchanged-approved; no backend code or API/schema change proposed

| UI action / TODO ID | Existing operation | Input / output | Cache / coordination | Loading and failure behavior | Owner |
|---|---|---|---|---|---|
| Complete login / FE-LSG-001 | `POST /api/auth/refresh` | No body; `204` means rotated credentials issued; `401` means no usable refresh credential; `503` means unavailable | Reuse `renewAccess` and cross-tab refresh coordination | Do not navigate to app before outcome is handled | Auth service; existing route |
| Resolve restricted state / FE-LSG-001,003 | `authTrpc.license.status` | Existing sanitized `LicensePublicStatus` | TanStack Query; `retry: false` for a single decision, explicit user retry for unavailable | `REQUIRED`, `EXPIRED`, `REVOKED`, `UNVERIFIABLE` map to restricted UI; errors remain retryable | Auth service; approved revision 2 |
| Activate / FE-LSG-003 | `authTrpc.license.activate` | Existing `{licenseKey}` mutation and sanitized status | Invalidate `license.status` after success | Keep entered key on retryable errors; do not display raw upstream errors | Auth service; approved revision 2 |
| Recheck after activation / FE-LSG-003 | `POST /api/auth/refresh` | Same as login readiness | Coordinated refresh; success sets access cookie | Enter app only on `204`; if 401 after activation, sign out and request a fresh sign-in; 503/network remains retryable | Auth service; existing route |
| Restore app shell / FE-LSG-002 | `POST /api/auth/refresh`; then `license.status` only after 401 | Existing operations | One readiness check per shell mount; existing cross-tab lock | Block shell/notifications while unresolved; `401` resolves license state; `5xx`/network is retryable | Frontend |
| Recover from runtime auth failure / FE-LSG-002,004 | Existing refresh invoked by domain tRPC/notification stream | Distinguish `401` from `503`/network failure | Existing shared refresh promise and Web Lock/localStorage lease | 401 emits an auth-state event; transient failure does not sign out | Frontend |

Never query or mutate role grants to determine license/session readiness. Readiness does not change authorization; existing backend permissions remain authoritative.
