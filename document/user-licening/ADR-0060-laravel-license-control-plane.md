# ADR-0060: Laravel License Control Plane and Admin Portal

- Status: **Proposed — owner approval pending**
- Date: 2026-11-28 (Asia/Bangkok)
- Feature / source UI revision: `user-licening` / none (standalone licensing and tenant-admin portal)
- SA revision: 7
- Deciders: Project owner and receiving development team
- Approval evidence: none; this ADR is complete as a standalone decision brief and awaits owner approval.

## Context

GMS requires one license per user on each centrally managed GMS instance. A license is bound
to the user's canonical GMS login email and an instance ID. A company shares its seat pool
across its registered centrally managed instances. Customer downstream installations that
do not connect to this service are outside the licensing connection and use a separate
deployment profile. An activation key is used once; after
activation, a central licensing authority issues signed Ed25519 JWTs that customer auth
services can verify. The GMS customer database stores the signed token and never stores the
raw activation key. CRM requests user creation through GMS auth; GMS auth checks with the
central license authority before creating the local user. A pending issued license permits
account creation, but the user must activate before using protected features. Missing,
revoked, suspended, expired, malformed, or explicitly denied licenses must not be treated as
eligible. This rule applies to every GMS account, including the customer's `Super Admin` /
superuser; that account receives no license bypass. The staff account that administers the
Laravel license portal is a separate identity and role, not a customer GMS Super Admin.

Each customer company purchases or receives a finite quantity of user licenses, shared across
its centrally managed registered instances. Company Super Admins must be able to add licensed
users and issue and email one-time activation keys within the available quantity. Downstream
installations managed by a customer for its own customers do not connect to this license
service. The platform's licensing staff can create an initial license
or grant/revoke a customer's license quantity. Purchase requests may arrive as bank transfer
with uploaded proof, B2B order/invoice, or payment-gateway checkout. A submitted slip, order,
or unsigned/replayed gateway callback is not evidence of settled payment and must not increase
the available license quantity.

The customer-side integration currently uses a mock client in local development unless remote
mode is explicitly configured. A successful database login or mock-mode login is not proof
that central key issue, CRM preflight, remote activation, refresh, or signature verification
works end to end. The central license server does not currently exist as an application in
the GMS codebase. The receiving team needs a complete admin product, durable audit trail,
key-at-rest protection, instance and license lifecycle, and compatible authenticated API.

The license subject is the user's GMS login email. GMS auth currently stores that login
identifier in its `User.username` field; the internal Better Auth `User.email` value is not
the license identity. The customer license API and signed token use the canonical email as the
subject. Existing license client builds and the proposed v2 contract must be reconciled before
remote integration is enabled.

## Decision

1. Build the license control plane as a **separate multi-tenant Laravel application** owned
   and operated by the licensing team. It is the source of truth for customer companies,
   license entitlements/seat quantities, user licenses, activation keys, purchase/payment
   verification, signing-key metadata, and the audit history. It is not a module inside the
   GMS NestJS/Hono services and it does not connect directly to customer GMS databases.
2. Use **Laravel 13.x**, as confirmed by the owner on 2026-11-28, pinned to the newest patched 13.x release available when the team
   creates the project, with PHP **8.3 or later** satisfying Laravel's documented runtime
   constraints. Laravel no longer has a separate LTS release track: all framework releases
   receive 18 months of bug fixes and 2 years of security fixes. Recheck the official support
   table before deployment and schedule upgrades within that window.
3. Use the owner-verified **Hostinger MariaDB 11.8.9** (`11.8.9-MariaDB-log`) database.
   The supplied phpMyAdmin output shows InnoDB as the default engine with transactions,
   row-level locking, foreign keys, and savepoints. Laravel 13 documents MariaDB 10.3+ support,
   so this version meets its documented minimum. Use InnoDB for all transactional tables and
   re-check the actual production database before migrations; Hostinger VPS may differ. Implement
   generated-column uniqueness and UTC `DATETIME(6)` semantics rather than PostgreSQL partial
   indexes or timezone-aware timestamp assumptions.
4. Provide separate least-privilege platform-staff and customer-tenant admin areas. Platform
   staff can register customer companies/instances, directly issue a user license when
   needed, grant or adjust license quantity with an audited reason, and approve/reject
   payment evidence. A company Super Admin can add licensed users and issue/email a unique
   one-time key from the Laravel tenant area only when the tenant has an available seat.
   Creating the pending license and reserving its seat/key occur in one transaction;
   activation changes the seat to assigned, while an expired/revoked unactivated key releases
   it according to the approved lifecycle policy. All keys are generated by the service,
   emailed to the licensed login email, stored only as a keyed hash, and never recoverable by
   staff after issuance. Root sees delivery and activation history with masked key ID. A GMS Super Admin is
   also an ordinary licensed user and consumes one seat.
5. Expose customer license operations as authenticated, versioned API endpoints:
   lookup/preflight for CRM user provisioning, activate once, and refresh a signed license
   token. Use Ed25519 JWT (`EdDSA`) with `iss`, `aud`, `sub` containing canonical GMS login email,
   `instance`, `contract_version: 2`, `type`, `status`, `license_expires_at`, `iat`, `exp`,
   and `kid`. The v2 token expires three days after issue. Customer auth checks the service
   online on each protected request while reachable; only transient timeout/5xx may use a
   fixed grace of 0–2 days (default 2), bounded by token expiry and license expiry. No grace
   applies to 4xx denial, revoked/suspended status, invalid signature, identity mismatch,
   unknown key ID, or HTTP 429. A GMS auth request should make one attempt with a 1,500 ms
   overall timeout and no automatic retry. Use `X-License-Contract-Version: 2` and
   `email` in v2 request fields. Trim and lowercase email consistently; GMS auth maps its
   login `User.username` value to that canonical email, not the internal Better Auth email.
   The customer Super Admin identity must be
   authenticated by a trusted GMS-issued SSO/assertion or equivalent reviewed federation;
   never trust a caller-supplied tenant ID or role. Local GMS account/session creation stays
   in GMS auth; this service reserves and issues the corresponding license key.
6. Support three purchase/entitlement entry paths: (a) bank-transfer order with private slip
   upload and staff verification, (b) B2B order/invoice with settlement approval, and
   (c) payment-gateway checkout with verified, idempotent server-to-server settlement
   callbacks. Create available seat quantity only after an authorized manual approval or
   verified settled gateway payment. Duplicate slips, orders, provider payments, webhook
   events, and retries must not create duplicate entitlements.
7. Keep payment card data and CRM database writes outside this service. The Laravel portal
   creates the central licensed-user entry and reserves its seat before CRM/GMS auth creates
   a local GMS account. Customer GMS auth remains the authority for local account/session
   creation and must check the central license state. Seat allocation and key creation happen
   atomically within the licensing database; no distributed transaction with a customer GMS
   database is required.
8. **Company administrator cardinality:** each company starts with one designated primary
   Super Admin, while the membership model supports multiple active Super Admins for the
   same company without a schema redesign. The primary designation is separate from the
   Super Admin role: only one active membership may be primary, while multiple memberships
   may hold the Super Admin role. Platform staff bootstraps the first verified membership;
   an authorized active Super Admin may invite or promote another verified identity. Do not
   allow removing, revoking, or demoting the final active Super Admin. Changes are tenant-
   scoped, audited, and require recent MFA. These Laravel portal permissions govern license
   administration only; GMS module permissions remain owned and enforced by GMS auth and
   the domain APIs.
9. Require explicit platform and tenant roles, MFA, tenant isolation, least-privilege API
   credentials per GMS instance,
   append-only security audit events, key rotation procedures, and operational backup and
   recovery before production rollout. Tenant self-service key issuance is allowed only
   within the verified tenant's available seat quantity. No default admin credentials.
10. **Email delivery and key visibility:** send each activation key to the licensed user's
   login email. Store the key verifier and a masked identifier; keep delivery recipient,
   outcome, timestamps, and audit history. Company admins and root can see the user, masked key
   ID, delivery and activation status, but never retrieve a previously issued full key. If
   delivery fails, revoke the unactivated key and issue a replacement; do not extend the term.
11. **Optional license reassignment:** a root-controlled global setting, default off, enables
    a company Super Admin to release an active user's email binding and transfer that seat's
    exact remaining license term to a replacement email. Preserve the original expiry; revoke
    the source license/key; create a new target binding and a new one-time activation key; send
    it to the replacement email; audit the source, target, actor and reason. Never reuse the
    old activation-key string or grant a second seat. When disabled, active licenses cannot be
    transferred.
12. Support both license-first provisioning (pending license before CRM creates the GMS user)
    and account-first licensing (an existing GMS account can receive a license later). An
    account without an active license may have only the restricted license-status/activation
    session flow and cannot call protected GMS APIs.

## Alternatives

| Option | Reason |
|---|---|
| Add license administration to GMS NestJS | Couples a central company-wide licensing authority to customer GMS deployment services and gives the customer app an unnecessary path to central signing keys. |
| Put license management in Hono inventory service | Wrong domain and deployment boundary; inventory must not own auth/licensing data. |
| Extend CRM directly to create keys | CRM is an integration caller, not the signed-token authority; it should consume a controlled API and should not hold the signing private key. |
| Let a company Super Admin issue unlimited keys | Allows accidental or fraudulent over-allocation; every issuance must reserve against an auditable purchased/granted seat balance. |
| Add seats when a slip is uploaded or a checkout page is returned | Uploads and browser redirects are untrusted evidence; settlement must be manually verified or confirmed by an authenticated provider event. |
| Use an existing hosted license vendor | No vendor, data residency, pricing, or availability decision has been approved; keep it as a future alternative. |

## Consequences and capacity

- The central control plane, database, signing-key custody, admin identity provider, backups,
  monitoring, and operational ownership must be established by the receiving team.
- Multi-tenancy adds tenant identity, seat accounting, purchase/payment evidence, and fraud
  controls. A platform staff grant is an auditable entitlement ledger entry; customer admins
  cannot edit their quota or promote their own payment to verified.
- Bank-transfer proof files must be private, malware/type/size checked, content-hashed for
  duplicate detection, access-audited, and retained/deleted under an owner-approved privacy
  schedule. B2B and gateway settlement records must be idempotent and independently
  reconciled. Refund/chargeback policy must prevent new issuance and require an explicit
  audited decision for already assigned licenses; it must not silently revoke users.
- Customer Super Admin authorization across GMS and the Laravel portal requires a trusted
  identity federation. Its issuer, audience, subject mapping, tenant mapping, role claim,
  expiry, and revocation behavior must be agreed before production. A naked instance API
  credential identifies the instance but does not prove an end-user is its Super Admin.
- The signing private key must be held outside the application database and source control,
  preferably in a managed secret/KMS facility; the key ID (`kid`) and public verification
  keys are published/rotated with an overlap period. The receiving team must select the
  concrete secret manager and document recovery access before production.
- This is a separate product and deployment from the 4 GB RAM / 2 vCPU GMS customer host;
  do not budget it as an additional container on that constrained host. The central service
  owner must provide its own measured capacity, database pool, request-rate limits, backup,
  and availability plan before sizing production.
- No new PHP package beyond Laravel is approved by this ADR. Select and record exact
  authentication, admin UI, JWT, and secret-management dependencies in the receiving
  project's own dependency review before implementation.
- The GMS client contract must be checked against the exact deployed auth build before
  enabling remote mode. Local DB login or `LICENSE_MODE=mock` does not prove that central
  key issuance, CRM preflight, or remote activation works.

## Acceptance and approval

Owner approval is still required for the complete architecture and implementation contract, including tenant/seat accounting, identity federation, payment verification, key-delivery operations, fraud controls, API compatibility, admin security, database ownership and production deployment on the verified Hostinger MariaDB/InnoDB target. Product rules recorded in this revision were confirmed by the owner on 2026-11-28; those confirmations do not constitute approval of the full ADR or authorize implementation. Keep this ADR Proposed until that evidence is
recorded.

The receiving team may use this ADR for estimation and clarification while Proposed.
Implementation, production signing-key creation, deployment, and changing the GMS client
contract require approval of this exact revision and a detailed implementation plan.

## Sources checked on 2026-11-28

- [Laravel 13 release notes and support policy](https://laravel.com/docs/13.x/releases)
- [Laravel 13 installation requirements](https://laravel.com/docs/13.x)
- [Laravel 13 supported database versions](https://laravel.com/docs/13.x/database)
- [Hostinger database engine support](https://www.hostinger.com/support/which-databases-and-data-tools-are-supported-at-hostinger/)

These official web links substantiate framework version and support facts. All product
context, decisions, requirements, and approval conditions needed to understand this ADR are
included in this file.
