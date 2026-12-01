# Frontend error handling: license session gate

- UI revision: 1 (draft)
- API/domain error mapping: [approved auth license API](../../backend/auth/license-integration/api-contract.md)

| Condition | User feedback | Recovery | TODO |
|---|---|---|---|
| Refresh returns 204 | No error; continue to GMS | None | FE-LSG-001/002 |
| Refresh 401 and license state REQUIRED | “A license is required to continue.” | Enter activation key; activate; retry refresh | FE-LSG-003 |
| Refresh 401 and license is EXPIRED or REVOKED | Explain that this account cannot enter GMS with its current license | Sign out or contact administrator; no activation form unless the existing API reports REQUIRED | FE-LSG-003 |
| Refresh 401 and license is UNVERIFIABLE | “We couldn’t verify the license right now.” | Retry status check or sign out | FE-LSG-003 |
| Refresh 401 but license reports VALID, EXPIRING, or GRACE | “Your secure session could not be restored. Sign in again.” | Stop notification streams, sign out, clear account cache, go to login | FE-LSG-001/002/004 |
| Refresh 503 or network failure | “We couldn’t check your session. Try again.” | Retry; do not render app or falsely sign out | FE-LSG-001/002 |
| Activation validation/upstream error | Inline sanitized message; preserve entered key for retry where safe | Correct input, wait per `retry-after`, retry later, or sign out | FE-LSG-003 |
| Activation succeeds but refresh returns 401 | “License is active. Please sign in to start GMS.” | Clear session/cache and return to login; the next sign-in creates the domain refresh family | FE-LSG-003 |
| Runtime domain refresh 401 | Resolve license state; restricted view if license is not eligible, otherwise end stale app session | Stop streams before redirect; preserve no protected query data after sign-out | FE-LSG-002/004 |
| Runtime refresh 5xx/network | Keep session state and stop reconnect storm; show retryable status | Retry according to existing bounded backoff | FE-LSG-004 |

Do not display response stacks, license tokens, cookies, raw upstream bodies, or whether a refresh credential was missing versus invalid. Do not turn permission-denied or empty-permission outcomes into sign-out; role permission behavior is unchanged.
