# UAT API 503 — service-token format mismatch

- Status: resolved
- Owner: devops / integration
- Category: integration-blocker
- Date: 2026-12-02
- Source: uat / f16d981; remote diagnostics read only
- Selection: user requested investigation of APIs returning 503 at uat.gms-stone.com/approve/quotation.

## Evidence

All containers are running; Master and Inventory health checks pass. Both services
can fetch Auth /api/auth/jwks and /health/ready with HTTP 200.
Inventory logs report AUTH_UNAVAILABLE / 503 on approval API requests.

Mounted MASTER_AUTH_SERVICE_TOKEN_FILE and INVENTORY_AUTH_SERVICE_TOKEN_FILE values
are 64 characters. Both clients require canonical base64url encoding of exactly
32 bytes (43 characters without padding) and return UNAVAILABLE before issuing
the license-current request when parsing fails. Auth's private endpoint enforces
the same contract. No token values were printed or recorded.

All four mounted service tokens are 64 characters and fail the canonical 32-byte
base64url check. The two Auth caller tokens above are confirmed incompatible with
their exact parsers. Requirements for other callers must be preserved individually.

The workflow preflight currently accepts URL-safe strings of length >=32, which
allows these invalid Auth caller credentials through validation. Earlier setup
guidance did not distinguish hex from base64url for these service-token secrets.

## Proposed correction

Generate independent 32-byte base64url tokens for the four named service-token
secrets, update GitHub Secrets, and deploy the corresponding files to all paired
consumers together. Do not alter user module permissions or License verifier.
Tighten preflight to validate the canonical format rather than only minimum length,
and correct the deployment guide accordingly.

Verify token parsing without exposing values, then verify internal Auth decisions
with a valid current user/session and authenticated approval API reads. Container
health alone is not evidence these protected API paths work.

No source correction, secret rotation, or deployment was performed in this
investigation. Corrective passes allocated: 0. Live authenticated API verification
remains pending; keep this investigation unresolved until it passes.

## Resolution and shared ledger

User updated the two Auth caller secrets and asked to retry. Deploy attempt using
new files passed, but authenticated reads still failed: host files were 43 characters
while all three consumers retained old 64-character bind-mounted files. Recreating
Auth, Master and Inventory refreshed those mounts; Nginx was recreated to refresh
upstream resolution. No app role/permission logic changed.

| Pass | Evidence / correction | Verification |
|---|---|---|
| 1 | User corrected secrets; deployment rerun | Host files valid but old mounted files remained; authenticated APIs 503 |
| 2 | Recreate affected consumers and Nginx; prepare durable workflow recreation and strict Auth token preflight | Authenticated Master currency.options/approval.summary and Inventory approval-settings returned 200; Inventory summary first returned transient 503, one repeat after readiness returned 200 in 692 ms |

A new normal login was used for read-only HTTP verification; test sessions in final
checks were signed out with the required CSRF header. No JWT/password/secret value
was printed. Deployment run 46709757142 passed. The runtime mount repair was applied
over SSH after that run; the user subsequently requested a new deployment including the workflow correction.

Remaining limitation: one initial post-recreation Inventory AUTH_UNAVAILABLE was
observed; no persistent failure remained on the targeted repeat. This work does not
prove the complete absence of transient dependency timeouts.
