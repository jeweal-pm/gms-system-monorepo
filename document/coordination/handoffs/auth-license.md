# Handoff: Per-user license backend integration

- Feature ID / UI revision: `auth-license` / none (backend-only scope)
- SA revision / source UI revision: revision 2 / none
- From role/scope: SA, architecture and service contracts
- To role/scope / parent integration owner: Backend implementation complete; frontend may consume the approved contract when a frontend TODO is selected
- Exact TODO IDs and source documents: BE-LIC-001 through BE-LIC-011 in [central backend TODO](../../task/todo/auth-license.md); ADR-0013/0014; license specs 0005/0006
- Approval status, approved revision, and owner evidence: revision 2 approved on 2026-10-11 (`อนุมัติชุดนี้`); QL2 corrected to no transfer and immutable licensed email
- Required contract / diagrams / ADRs: [architecture](../../apps/backend/auth/license-integration/architecture.md), [API](../../apps/backend/auth/license-integration/api-contract.md), [sequence](../../apps/backend/auth/license-integration/sequence-diagram.md), [database](../../apps/backend/auth/license-integration/database-diagram.md), [authorization](../../apps/backend/auth/license-integration/authorization.md), [errors](../../apps/backend/auth/license-integration/error-handling.md), [dependencies](../../apps/backend/auth/license-integration/dependencies.md), [verification plan](../../apps/backend/auth/license-integration/testing.md), [license flow](../../diagram/license-flow.md), [ADR-0013](../../adr/0013-per-user-license-with-signed-token.md), [ADR-0014](../../adr/0014-mock-license-client.md), [upstream API spec](../../spec/0005-license-server-api.md), [license spec](../../spec/0006-license.md)
- Dependency ledger entries and installation status: approved exact direct dependency `jose@6.2.12` installed in `backend-api-auth`.
- Allowed code/document paths: After approval, `backend-api-auth/src/license/**`, approved changes to `backend-api-auth/prisma/**`, gateway license context/guards under `backend-api-gateway/src/trpc/**`; parent serializes Prisma, auth/gateway composition roots, manifests, lockfile and environment examples.
- Integration-owned changes: Prisma schema/migrations, composition roots, package manifests/lockfile and shared environment configuration require parent serialization.
- Infra service bundle/revision, ADR/config drift, network/egress and secret-adapter prerequisites (when containers change): No new service/container; auth needs outbound HTTPS in remote mode. Runtime secret/config contract must be approved; no infra bundle requested.
- DevOps pipeline/source revision, Dockerfile/workspace dependencies, build/runtime variables, image platform and release/check requirements (when delivery changes): No pipeline or Dockerfile change proposed. Backend must hand approved runtime variable/build requirements to devops if implementation changes them.
- Resource budget / capacity impact (4 GB RAM / 2 vCPU total): Reuses auth/gateway/PostgreSQL; no worker/container/pool added. Measure request latency and bounded refresh behavior before performance claims.
- Expected output and acceptance criteria: Implement only approved BE-LIC TODOs; verify auth and gateway contracts, migration, fail-closed token validation, bounded outage grace, and no license key/token leakage; report actual checks and unresolved items.
- Verification completed / not run: Auth and gateway lint, typecheck and build passed; Prisma schema validation, merged Compose config validation, and local mock-key configuration parsing passed. Unit/integration tests and runtime database/container checks were not run.
- Blocking item, if any: No design approval blocker remains. QL1/QL4 and trial duration remain external product decisions outside this customer-backend scope.
- Resume action and destination (backend -> frontend, etc.): Backend scope is complete. Frontend can select a central TODO for status/activation UX and use the verified API contract.
- Corrective work ID / root-cause ledger link (if applicable): none; forward feature implementation.
- Existing pass limit / allocated passes / active pass (inherit; never reset): Not applicable; no corrective cycle started.
- Changed evidence, contract, or prerequisite justifying this handoff: Owner corrected QL2: no license transfer; licensed account email is immutable, and another email requires a new account with a separately issued license. Removed proposed rebind API, saga, transfer table, and related infrastructure dependency. Previously stale ADR numbering and `core-api` references were aligned with current auth/gateway services and links.
- Concrete receiving-role output / next fact needed: Backend implementation of BE-LIC-001 through BE-LIC-011 is recorded in the central TODO. Frontend may create/select its own TODO for license status/activation UX and consume the API contract.
- Stop reason / terminal outcome / explicit extension evidence, if any: Approved backend scope complete; runtime and end-to-end checks remain unperformed.

## Follow-up from local integration check — 30 November 2026

This is a focused handoff to the License service team for the same `auth-license` boundary. No credential values or JWTs are included.

### Observed locally

- The GMS auth container reached the configured License API and `POST /v1/licenses/lookup` returned HTTP 200 with `state: active` for `superadmin@demo.com`.
- The returned token's signature verified with the configured public key. Its key ID, audience, instance ID, and subject matched GMS configuration and the signed claim.
- The emitted `iss` was `http://localhost:8050`, while GMS had expected `http://license-control-plane`. The parent aligned the ignored, local-only GMS `.env` issuer setting to the observed issuer for this local stack.
- The emitted `license_expires_at` JSON value is a Unix-seconds number. The GMS contract and current verifier require an ISO-8601 date-time string. Either mismatch makes the GMS verifier reject the token; lookup then surfaces as `UNVERIFIABLE` and no verified token is cached.

### Requested License service changes

A standalone, self-contained implementation brief for the License backend team is available
in [license-service-token-fix.md](license-service-token-fix.md). That file is intended to
be shared by itself and contains no links to other project documents.

1. Configure `LICENSE_TOKEN_ISSUER` explicitly for each environment. Do not derive the token issuer from `APP_URL`; share the exact canonical issuer with GMS. For the currently connected local stack the observed issuer is `http://localhost:8050`.
2. Emit `license_expires_at` as an ISO-8601 UTC string, for example `2026-12-30T22:15:00Z`, in lookup, refresh, and activation tokens. Keep JWT `exp` as the separate integer token-lifetime claim. Add a contract test that asserts the JSON type and UTC value.
3. Rotate the affected `LICENSE_INSTANCE_API_KEY`. Its value was inadvertently displayed in a local diagnostic output during investigation. Do not put the old or replacement credential in this handoff, Git, or chat; deliver the replacement through the approved secret channel so GMS can update its ignored local `.env`.

### GMS-side action

GMS now accepts both the agreed ISO-8601 string and the currently emitted integer Unix-seconds value during migration, while retaining signature, issuer, audience, instance, subject, status, and expiry validation. The string form remains the contract target. The ignored local GMS `.env` issuer was aligned to the issuer observed from this local CRM. Runtime status now resolves as `VALID`; details and verification are in the [completion record](../../task/done/2026-11-30-license-token-compatibility.md). No role or module permission behavior changed. Production configuration was not changed.
