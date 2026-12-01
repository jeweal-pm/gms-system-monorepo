# License session gate flow (draft revision 1)

```mermaid
sequenceDiagram
    actor U as User
    participant FE as Frontend login / session gate
    participant AUTH as Auth service
    participant LIC as Existing license status operation
    participant DOM as Domain APIs / notification streams

    U->>FE: Submit username and password
    FE->>AUTH: Better Auth sign-in
    AUTH-->>FE: Better Auth session cookie + sign-in result
    FE->>AUTH: POST /api/auth/refresh
    alt Refresh returns 204
        AUTH-->>FE: Rotated refresh cookie + access cookie
        FE->>DOM: Enter app and open protected reads/streams
    else Refresh returns 401
        AUTH-->>FE: Clear domain token cookies
        FE->>LIC: Query authenticated license.status
        alt REQUIRED
            LIC-->>FE: REQUIRED
            FE-->>U: Show restricted activation page; no app shell or streams
            U->>FE: Submit issued license key
            FE->>LIC: license.activate
            LIC-->>FE: Sanitized activation result
            FE->>AUTH: Retry POST /api/auth/refresh
            alt Refresh 204
                AUTH-->>FE: Domain cookies
                FE->>DOM: Enter app
            else Refresh 401 (no family was created before activation)
                AUTH-->>FE: Refused
                FE->>AUTH: Sign out, then user signs in again
            else Temporary failure
                AUTH-->>FE: Retryable error
            end
        else EXPIRED / REVOKED / UNVERIFIABLE
            LIC-->>FE: Restricted status
            FE-->>U: Show restricted status/retry/sign-out screen
        else VALID / EXPIRING / GRACE
            LIC-->>FE: Eligible license but unusable refresh credential
            FE->>AUTH: Sign out and clear cached account data
            FE-->>U: Return to login; do not render app shell
        end
    else Refresh returns 503 or network failure
        AUTH-->>FE: Temporary failure
        FE-->>U: Show retry state; keep session for recovery, block app entry
    end

    DOM-->>FE: Later refresh returns 401 during a domain read/stream renewal
    FE->>LIC: Resolve current license state
    Note over FE,DOM: Route to restricted state or login; transient 5xx/network does not sign out
```

Role/permission checks and grant data are not changed by this flow.
