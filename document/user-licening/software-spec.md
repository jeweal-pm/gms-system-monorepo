# User License Key Service — Software Specification

- Status: **Draft for owner and receiving-team review**
- Revision: 7
- Date: 2026-11-28 (Asia/Bangkok)
- Document type: standalone product and technical specification; all GMS integration rules needed by the receiving team are restated in this file.
- Intended audience: a separate development team implementing the central license-control application

## 1. Purpose

Provide a multi-tenant licensing application where platform staff can grant/manage customer
license quantities and directly issue user licenses, and each company's authenticated GMS
Super Admin can add licensed users and issue one-time keys within the company's available
license quantity. The license subject is the user's GMS login email. Each company starts with
one designated primary Super Admin, while its membership model supports adding more Super
Admins later. Customer GMS services check eligibility, activate keys once, and obtain
signed license tokens. The license service owns company entitlements, orders/payment
verification, license records, and signing; CRM owns CRM records; each customer GMS instance
owns its local user accounts and sessions.

## 2. Scope

### In scope

- Admin sign-in, MFA, role-based authorization, user and instance management.
- Platform staff workflow to create customer companies/instances, grant/adjust license
  quantities, and directly issue a user license and one unique activation key.
- Company-wide shared seat pool across centrally managed GMS instances, plus an explicit
  exclusion for downstream customer installations that do not connect to the license service.
- Tenant-scoped company Super Admin access to view purchased/granted quantity and usage, add
  licensed users, issue keys only while seats are available, and manage additional license
  administrators.
- Email delivery of activation keys and an owner-controlled license reassignment setting that
  can carry the remaining term to a replacement user's email.
- Purchase requests and settlement handling for bank transfer with proof upload, B2B
  purchase orders/invoices, and payment-gateway checkout.
- Entitlement ledger that records every seat grant, reservation, consumption, release,
  adjustment, refund, chargeback, or reversal with an auditable source.
- Trial/paid license metadata, dates, pending/active/suspended/revoked lifecycle.
- One-time key activation and signed Ed25519 JWT issuance/refresh.
- CRM/customer-auth preflight that confirms whether a canonical login email on an instance has an issued,
  eligible license before local GMS user creation.
- Searchable, paginated admin license list and audit history.
- Private proof-of-payment upload, duplicate evidence detection, payment review, and
  idempotent payment-gateway webhook processing.
- Security, operations, backup, recovery, observability and acceptance requirements.

### Out of scope

- Automated subscription billing, full accounting/tax processing, and storage of raw card data.
- Storage of card PAN/CVV or other raw payment credentials.
- Creating, changing, or deleting users in customer GMS databases.
- Customer GMS login/session/password management.
- Customer-side license activation UI and customer-side authentication implementation. This service supplies the API that those components consume.
- Customer GMS identity/password management and account deletion; GMS auth remains the owner.
- A second license-control service inside NestJS or Hono.

## 3. Product and identity rules

1. The license subject is the user's **GMS login email**, paired with one centrally managed
   `instance_id`. A license cannot be used by another email or instance. In the current GMS
   auth schema, the login email is carried in `User.username`; the internal Better Auth
   `User.email` value is not the license subject. Normalize the login email by trimming and
   lowercasing; validate it as an email. The signed token `sub` and v2 API field are this
   canonical login email.
2. A license binding is immutable during normal use. If the owner-enabled reassignment mode
   is used, revoke the old binding and create a new license for the replacement email while
   carrying forward the exact remaining term. Never transfer the old activation-key string;
   issue a new one-time key and preserve the source/target history.
3. A company-wide seat pool is shared across all its registered, centrally managed GMS
   instances. A downstream installation that a customer deploys for its own customers is
   outside this licensing connection: it is not registered with this central service and
   does not make license lookup/activation calls. It must use a separately approved
   deployment profile; no caller-supplied flag may bypass licensing on a managed instance.
4. A seat is counted as available, reserved, or assigned. Issuing a pending license reserves
   one seat; activation assigns it. Expiration/revocation follows the release/transfer rules
   below. No issuance or transfer may make reserved + assigned seats exceed granted seats.
5. The platform owner/admin can grant or adjust a company's seat quantity only through an
   audited entitlement ledger action with a reason. Customer admins cannot change the total
   quantity, mark an order paid, or verify their own proof of payment.
   A platform staff member issuing directly to a named user must either consume an available
   paid/granted seat or explicitly add a one-seat audited owner grant in the same transaction.
6. A company Super Admin can add a licensed-user record and issue a one-time activation key
   from the tenant area only after an atomic seat allocation succeeds. If no seat is available,
   return `LICENSE_CAPACITY_EXCEEDED` and do not create a license/key. The license service
   does not create the local GMS authentication account. Support both license-first creation
   and licensing an already-created GMS account. In either order, the account cannot use
   protected features until its license is valid and activated.
7. Payment submission alone never creates seats. Bank-transfer slips remain pending until
   authorized staff independently confirm receipt and amount. A B2B order/invoice grants
   seats only after authorized settlement is recorded. Payment-gateway seats are granted only
   after verifying a signed provider webhook and, where supported, confirming settlement
   against the provider API. Replayed callbacks, duplicate provider payment IDs, duplicate
   order IDs, and duplicate slips must not grant seats twice.
8. Refunds/chargebacks reverse or freeze the corresponding unassigned entitlement balance.
   If assigned licenses exceed the adjusted paid quantity, prevent new reservations and
   surface an account review state; do not silently revoke active users. An authorized staff
   member must make and audit any decision that affects existing users.
9. One canonical login email on one instance can have at most one eligible license. An
   unactivated replacement key revokes the old key transactionally. An activated license
   may be reassigned to another email only when the root-controlled setting is enabled.
10. License types: `trial`, `paid`. Server-side lifecycle states: `pending`, `active`,
   `suspended`, `revoked`, `expired` (expired may be computed from dates). An issued but not
   activated key is `pending`; activation changes it to `active` atomically.
11. Trial eligibility is one trial per `(instance_id, canonical_login_email)`, including after expiration
   or revocation. Paid-license creation follows the same one-user binding rule.
12. The root user can enable or disable the license reassignment feature. Proposed safe
   default is disabled. When enabled, deleting/releasing an email may atomically revoke its
   binding and allocate the same remaining seat term to a replacement email; the replacement
   inherits the original exact expiry timestamp. The old license/key remain in history,
   the old key is invalidated, and a fresh key is issued. The setting change and each transfer
   require a reason and append-only audit event. A transfer cannot extend the term or grant
   extra seats.
13. The system emails each newly issued activation key to the exact licensed login email.
   Delivery status, recipient, timestamps, masked key identifier and failures are auditable.
   If delivery fails after commit, revoke the unactivated key and issue a fresh key for the
   same license/seat; never log or place key material in queue payloads without encryption.
   Root and tenant admins can see user, status, delivery history, and masked key ID only; full issued keys are never viewable.
14. `expires_at` is the commercial license boundary. Signed token expiry is separate:
   `exp = iat + 3 days`. The customer GMS auth service checks the license service on every
   protected request while the license service is reachable. It may use a previously verified
   token only for transient timeout/5xx, for a configured fixed grace of 0–2 days (default 2),
   and never beyond signed token expiry or license expiry. A failed request does not extend
   the grace deadline. HTTP 4xx denial, HTTP 429, suspended/revoked status, invalid signature,
   subject/instance mismatch, unknown key ID, or clock/signing error is not an outage and
   receives no positive fallback.
15. Lookup outcomes: `none`, `pending`, or a cryptographically signed token for a found license.
   A missing record is an explicit denial, never a transport outage. Suspension/revocation
   must be signed as explicit denial status and returned without stale-positive fallback.

## 4. Actors and permissions

| Actor | Capabilities |
|---|---|
| Platform license owner/admin (root) | Register companies/managed instances; grant and adjust seat quantities; directly issue, renew, suspend, revoke, or reassign licenses; configure the global reassignment switch; review payment evidence; inspect audit events and key-delivery history. Root sees only a masked key identifier, never a previously issued full activation key. |
| Platform finance reviewer | Review bank-transfer proof and B2B settlement, reconcile gateway settlements/refunds, and approve/reject payment status; cannot edit GMS user identity or signing secrets. |
| Tenant company Super Admin | One primary Super Admin is established at onboarding; additional license-portal Super Admins may be added later. They view their company's seat balance/orders; request more seats; add licensed users and issue keys within available seats; see only that company's managed instances/licenses and payment status; and manage license-portal admins. They cannot increase quota or self-approve payment. |
| Read-only auditor | View authorized records and audit trails; cannot reveal keys or mutate licensing state. |
| GMS instance client | Lookup/preflight, activate and refresh only within its own registered `instance_id`. |
| CRM integration | Calls the GMS auth user-provisioning endpoint. It cannot access or create/reveal central license keys. |
| Customer GMS Super Admin | The company's trusted identity within its GMS instance; it must have its own license, and its authenticated identity authorizes tenant actions only for its mapped company. |
| Unauthenticated visitor | No admin or license information. |

Permission checks are server-side on every read and mutation. Suggested abilities include
platform permissions `tenant.manage`, `entitlement.grant`, `entitlement.adjust`,
`license.issue.direct`, `payment.review`, `payment.refund.record`, `instance.manage`,
`license.suspend`, `license.revoke`, `audit.view`, `admin.manage`; tenant permissions
`tenant.license.view`, `tenant.user.create`, `tenant.license.issue`, `tenant.order.create`,
`tenant.payment.submit`; and auditor permission `audit.view`. Derive tenant ID and role from
a verified SSO/session assertion; never accept a caller-supplied tenant ID as authorization.

### 4.1 Company-admin cardinality and permission boundary

- A company starts with one active primary Super Admin. The model supports multiple active
  Super Admin memberships for the same company; adding another administrator requires no
  schema redesign. The primary designation is separate from the Super Admin role: only one
  active membership may be primary, while multiple memberships may hold the role.
- Platform staff bootstraps the first verified membership. An active Super Admin may add
  another verified identity and grant Super Admin status, subject to recent MFA and an audit
  event. Admin membership is for license administration only; it does not change GMS roles.
- Do not allow the last active Super Admin to be revoked, deactivated, demoted, or removed.
  To replace the primary, promote another active Super Admin and switch the primary marker
  atomically before demoting or revoking the old primary. Enforce one active primary per
  company in the database and at least one active Super Admin in the transactional operation.
- `tenant.*` permissions here control the Laravel license portal only. GMS module permissions
  remain per-user grants managed by GMS auth and enforced by the owning NestJS/Hono APIs. A
  GMS Super Admin still requires a normal user license.

## 5. Admin workflow

### 5.1 Platform staff workflow

1. Staff with `tenant.manage` registers a company and its centrally managed GMS instance(s), then maps the
   first verified company Super Admin identity to that tenant as its primary membership.
2. Staff grants an initial seat quantity or directly issues a specific user's license. Every
   quantity grant/change has an actor, reason, source, timestamp, and audit event.
3. Staff can review license status, payment requests, and the append-only audit history.
   Payment approval is limited to authorized finance/reviewer roles and cannot be self-
   approved by the submitting tenant administrator.
4. An active company Super Admin may add another verified company identity and grant
   license-portal Super Admin access. The system verifies the identity/tenant association, applies MFA,
   writes an audit event, and prevents removal of the last active Super Admin. The company
   retains one active primary designation; changing it is atomic and audited.

### 5.2 Company Super Admin: add a user and issue a key

1. The company's Super Admin signs in through the approved trusted identity federation from
   its GMS account. The licensing service verifies issuer, audience, signature, subject,
   tenant mapping, role, expiry, and revocation. The browser cannot choose its authorized
   tenant by submitting a tenant ID.
2. The portal shows the company-wide granted quantity, reserved seats, assigned seats, and
   available seats. It shows only users/licenses belonging to the verified tenant.
3. To add a user, the Super Admin selects one of its company's registered, centrally managed
   GMS instances and enters the user's canonical GMS login email, license type, start date,
   expiry, and a note. The server verifies the instance belongs to the authenticated company.
   GMS Super Admin itself can be a licensed subject but does not get a bypass.
4. The backend locks the tenant's entitlement balance and atomically checks available seats.
   If none remain, reject with `LICENSE_CAPACITY_EXCEEDED` without creating a license or key.
5. If a seat is available, one transaction creates the license recipient record, one-time
   activation key hash, seat allocation/reservation, idempotency outcome, and audit event.
   A pending/unactivated license counts as reserved; activation changes it to assigned.
6. Email the generated one-time activation key to that login email. Store only the keyed hash
   and a masked identifier; root and company admins can see recipient, status, delivery
   history, and masked key only. If delivery fails, revoke the unactivated key and send a new
   key through the same seat. Never retrieve the old plaintext key.
7. Support both provisioning orders:
   - **License first:** issue the pending license/key, then CRM calls GMS Auth. GMS Auth's
     preflight finds the pending license and permits local account creation. The account
     remains blocked from protected features until activation succeeds.
   - **GMS account first:** an existing local account can be licensed by its exact login
     email. Before a license is issued/activated, credential login may establish only the
     restricted auth session needed for license status/activation; protected GMS APIs return
     a license-required/expired denial. After key activation the regular flow continues.
   Lookup itself never creates or reserves a seat. Activation assigns the reserved seat.
8. If root has enabled reassignment, an authorized company Super Admin may release a user's
   active license and select a replacement login email. In one transaction, revoke the old
   binding/key, preserve its exact remaining expiry, bind a new license to the replacement
   email, allocate the same seat, and audit both identities. The new email receives a newly
   generated key. If the global setting is disabled, an active license cannot be reassigned.

### 5.3 Company purchase workflows

**Bank transfer with proof**

1. Tenant admin creates a purchase order for a quantity/plan and receives a unique order
   reference and payment instructions.
2. The tenant uploads a proof image/document through a private upload endpoint. Validate
   size, MIME by content, extension, malware policy, and access rights; compute SHA-256 for
   duplicate-evidence detection. Store outside the public web root and do not allow direct
   public URLs. Never treat the upload itself as payment confirmation.
3. Order state becomes `submitted_for_review`; no seats are granted yet. A finance reviewer
   checks the bank statement/settlement independently, amount, currency, payee, reference,
   and proof. On approval, one transaction marks the order settled, records a settlement,
   posts exactly one entitlement grant, and appends audit events. Rejection records a reason
   and grants nothing.

**B2B order/invoice**

1. Tenant requests a quote/order with quantity and customer billing details. Platform sales
   staff records an approved B2B order/invoice reference and due date.
2. Creating an order or invoice grants no seats. Finance records verified settlement against
   that order; only then does the transaction mark it settled and post the entitled quantity.
   Credit terms, partial payment, tax treatment, and split deliveries require owner-approved
   business rules before implementation.

**Payment gateway**

1. Tenant creates an order and is sent to the payment provider with a unique merchant order
   ID. The browser return/redirect is informational only and cannot grant seats.
2. The server verifies provider webhook signature, timestamp/replay window, merchant account,
   provider payment ID, order ID, amount, currency, and final settlement status. Where the
   provider offers a server-to-server payment lookup, cross-check it before approval.
3. Persist webhook event IDs and provider payment IDs under unique constraints. A duplicate
   event is acknowledged idempotently and cannot post a second seat grant. Refund and
   chargeback events post compensating ledger entries and trigger account review.

### 5.4 License administration actions

Platform staff or tenant admins can view/search/filter licenses permitted by their role.
Renew, suspend, revoke, direct issue, quota adjustment, payment approval/rejection, refund,
and chargeback actions require a reason and confirmation, enforce tenant scope, and write
an audit event. Tenant admins cannot grant seats or approve their own payment submission.
Root may toggle `allow_license_reassignment` globally. It defaults to disabled; updates require
step-up MFA, a reason, and an audit event. Root can inspect key recipient, masked key ID,
delivery outcome, activation status and audit trail, but cannot reveal a prior full key.

### Admin validation and errors

- Duplicate eligible license: reject with a conflict; do not silently overwrite.
- Invalid instance/login email, date ordering, or trial reuse: show field-level validation.
- Concurrent create attempts: database uniqueness constraint decides one winner; loser gets
  a conflict response.
- If email delivery fails after commit, do not retrieve the old key from storage. Revoke the
  unactivated key and issue a replacement for the same license/seat, preserving both audit events.
- Concurrent seat reservations serialize against the tenant entitlement balance; the final
  database transaction enforces the cap even when multiple Super Admin requests race.
- Duplicate proof hash, bank reference, B2B settlement reference, provider payment ID, or
  gateway event ID is rejected or treated as an idempotent replay; it never grants seats twice.

## 6. API contract

All APIs use HTTPS, JSON, request IDs, bounded body sizes and explicit versioning. Exact
OpenAPI is a receiving-team deliverable before implementation. API errors use a stable shape:

```json
{"error":{"code":"LICENSE_REQUIRED","message":"A license is required."},"requestId":"..."}
```

Messages are safe for clients; no stack traces or internal database details. Never return a
stored key, hash, signing secret, or another instance's data.

### 6.1 Instance authentication

Every customer-instance request supplies a registered `X-Instance-Id`,
`X-License-Contract-Version: 2`, and an instance credential using
`Authorization: Bearer <instance API key>`. Store only a strong hash of the credential.
Compare secrets in constant time. Support credential rotation with a short overlap window;
audit issue, rotation, and revocation. Credentials are scoped to one instance and must not
grant admin portal access.

For the current GMS flow, CRM calls the GMS auth user-provisioning endpoint; `backend-api-auth`
then calls this license service using that GMS instance's credential. CRM does not call the
central license service directly in v1. Do not reuse a browser admin session as an API
credential. If a future CRM-to-license direct integration is required, define a separate
scoped principal and approve that contract before implementation.

### 6.2 Customer license operations

The existing customer integration uses `/v1/licenses/*` paths and sends an `email` field.
For v2, retain those paths and require `X-License-Contract-Version: 2`. The canonical license
subject is the normalized GMS login email (trimmed, lowercased and validated); GMS Auth maps
its login `User.username` to this email. Do not use the separate internal Better Auth
`User.email` column as the subject. The v2 JWT `sub` is this canonical email. Calls without
the v2 header must follow an explicitly supported legacy contract and must not return a token
falsely labelled as v2.

| Operation | Request | Success | Important behavior |
|---|---|---|---|
| License lookup (called by GMS auth for eligibility and account checks) | `POST /v1/licenses/lookup` `{ "email": "user@example.com" }` | `200 {"state":"none"}`; `200 {"state":"pending"}`; or `200 {"state":"active","token":"<JWT>"}` | Requires contract-version header 2 and matching instance + canonical email. `pending` means a license/key already exists and its seat is reserved; GMS auth may create/complete that local account but must not allow protected use before activation. `none` does not authorize provisioning. Lookup itself never reserves a seat. |
| Activate | `POST /v1/licenses/activate` `{ "email":"user@example.com", "key":"XXXX-..." }` | `200 {"token":"<JWT>"}` | Requires contract-version header 2. One-time and atomic; repeat for the same already-activated pair may return its current token; wrong key/binding is generic `400 INVALID_KEY`; throttle repeated failures. |
| Refresh | `POST /v1/licenses/refresh` `{ "email":"user@example.com" }` | `200 {"token":"<JWT>"}` | Requires contract-version header 2. Return a fresh v2 token reflecting current status; explicit missing license is `404 LICENSE_NOT_FOUND`; no retries that convert denial to success. |

### 6.3 Tenant user and seat-management API

These operations are performed by the Laravel tenant area after it authenticates the company
Super Admin through the approved identity federation. It verifies issuer, audience,
signature, subject (canonical GMS login email), mapped tenant, Super Admin role, expiry,
revocation and replay state. For any server-to-server request from GMS auth, authenticate
the registered instance credential **and** verify a short-lived signed actor assertion issued
by GMS auth. The assertion includes `iss`, `aud`, `sub`, `instance`, mapped `tenant_id`,
allowed role/scope, `iat`, `exp`, and unique `jti`. Never trust caller-supplied `tenant_id`,
`role`, or identity fields without comparing them to verified identity/session claims. An instance
credential alone proves only which installation is calling; it does not prove the human
actor is a Super Admin.

| Operation | Suggested request | Result and constraints |
|---|---|---|
| Read own seat balance | `GET /v1/tenant/entitlements` | Return `granted`, `reserved`, `assigned`, `available`, and pending orders for the tenant derived from the assertion. Only registered managed instances count. Never accept a tenant selector from the browser. |
| Create license and email key | `POST /v1/tenant/licenses` with `instance_id`, `email`, type, start/expiry, `Idempotency-Key` | Verify instance is centrally managed and owned by the authenticated tenant; atomically allocate one seat, create a pending license/key hash, and append audit. Email the key. Otherwise return `409 LICENSE_CAPACITY_EXCEEDED` without a license/key. |
| Reissue pending key | `POST /v1/tenant/licenses/{id}/replace-key` | Revoke the old unactivated key, create and email a fresh key, preserve the same email binding and seat, and audit the reason. Never reveal the prior key. |
| Release unused pending license | `POST /v1/tenant/licenses/{id}/revoke` | Tenant admin may cancel an unactivated license with reason; atomically revoke key and release the seat. Activated-license reassignment follows the root setting below. |
| Reassign active license | `POST /v1/tenant/licenses/{id}/reassign` with replacement `email` and reason | Require global root setting enabled. Atomically revoke old license/key, preserve exact remaining expiry, move the same seat to a new email binding, create and email a fresh key, and write source/target audit history. |
| Add another license Super Admin | `POST /v1/tenant/admin-memberships` with verified identity | Require current Super Admin, recent MFA, verified identity and tenant scope; preserve at least one active Super Admin and exactly one primary. |
| Read delivery status | `GET /v1/tenant/licenses/{id}/key-delivery` | Return recipient, masked key ID, delivery status/timestamps and failure reason. Never return full key material. |

The local GMS account remains owned by GMS auth. In license-first flow, a pending central
license is the precondition for CRM/GMS auth provisioning. In account-first flow, an existing
GMS account can receive a license afterward; until then, its session is limited to license
status/activation operations and protected APIs deny access. Lookup does not mutate seat state.
Portal issuance and local account creation are separate actions; no cross-database transaction
is needed.

### 6.3.1 Root-controlled reassignment setting

- `GET /admin/settings/license-reassignment` returns the global enabled flag and update
  metadata. `PUT /admin/settings/license-reassignment` changes it and requires root role,
  recent MFA, a reason, and an audit event. Initial value is `false`.
- Turning it off prevents new transfers but does not undo completed transfers. A transfer
  already in progress must re-check the setting under the transaction lock before commit.
- The company Super Admin cannot change the global setting; only the platform root can.

### 6.4 Purchase and payment APIs

The customer portal uses a verified tenant session for these operations. Platform staff-only
actions require MFA and the relevant finance/entitlement permission.

| Operation | Suggested route | Security/business rule |
|---|---|---|
| Create purchase request | `POST /v1/tenant/orders` | Contains tenant-derived identity, plan/quantity, currency, channel (`bank_transfer`, `b2b`, `gateway`), idempotency key. Client cannot set `paid` or `settled`. |
| Upload bank proof | `POST /v1/tenant/orders/{id}/payment-proofs` | Private file upload, size/content validation, hash/deduplicate, malware scan or quarantine, audit access. State remains review-pending; no seat grant. |
| Submit B2B reference | `POST /v1/tenant/orders/{id}/b2b-details` | Stores PO/customer references and billing details; invoice/order issuance requires authorized staff; no seats until settlement is verified. |
| Start gateway checkout | `POST /v1/tenant/orders/{id}/checkout` | Server creates provider session with amount/currency/order ID; browser redirect cannot set order paid. |
| Gateway webhook | `POST /v1/payments/{provider}/webhook` | Verify provider signature/timestamp and merchant/amount/currency/order/payment status; unique event/payment IDs; idempotent acknowledgement; post one grant only after verified settlement. |
| Review transfer/B2B settlement | staff-only action | Separate reviewer records bank/provider evidence, amount/currency/reference and decision reason; double-entry or two-person review policy is an owner decision. A proof upload alone never qualifies. |
| Refund/chargeback | provider webhook or staff-only action | Post compensating entitlement entry once; freeze new reservations if balance is insufficient; do not silently revoke existing users. |

All payment state transitions and entitlement postings are idempotent and auditable. Gateway
webhooks are verified against provider-specific signature documentation and replay windows;
the exact provider integration remains an implementation-time vendor decision.

Token claims are: `iss`, `aud`, `sub` (canonical GMS login email),
`instance`, `contract_version: 2`, `type`, `status`, `license_expires_at`, `iat`, `exp`, and
`kid`. Use Ed25519 / JWT `EdDSA`; the public-key verifier and issuer must agree on exact
issuer/audience strings and email subject semantics before integration. Signing is performed
only by the central service. License token expiry is three days after issuance. The customer
auth service attempts one online check per protected request with an overall timeout of
1,500 ms and no automatic retry. Only transient timeout/5xx may use a previously verified
token during the fixed, configured 0–2 day grace (default 2), ending at the earliest of the
grace deadline, token `exp`, and `license_expires_at`. The grace deadline is based on the last
successful check and does not move after a failed check. A 4xx response, HTTP 429, explicit
revocation/suspension, invalid signature, wrong subject/instance, unknown `kid`, or clock
failure is an explicit denial or verification failure, never an outage fallback. The service
must return a signed current status for known suspended/revoked/expired licenses, so customer
auth can deny them immediately.

Suggested stable status/error mapping. The `422 LICENSE_REQUIRED` response is returned by
GMS auth to CRM, not by the central license lookup API:

| HTTP | Code | Meaning |
|---|---|---|
| 400 | `INVALID_KEY` | Key invalid or bound to another instance/email; response must not reveal which part differed. |
| 401 | `INVALID_INSTANCE_CREDENTIAL` | Missing/invalid/rotated instance credential. |
| 403 | `INSTANCE_DISABLED` | Registered instance disabled. |
| 404 | `LICENSE_NOT_FOUND` | No license on refresh; explicit denial. |
| 409 | `ALREADY_ACTIVATED` / `LICENSE_EXISTS` / `LICENSE_CAPACITY_EXCEEDED` / `REASSIGNMENT_DISABLED` / `IDEMPOTENCY_KEY_REUSED` | Conflict; never create a license/key when seat capacity is exhausted or reassignment is disabled. Same-pair activation may return current token as described above. |
| 422 | `LICENSE_REQUIRED` | GMS auth returns this to CRM when the license lookup reports no eligible issued license. |
| 429 | `RATE_LIMITED` | Bounded throttling; provide safe `Retry-After`. |
| 5xx | `SERVICE_UNAVAILABLE` | Temporary service failure; clients apply only their approved bounded outage policy. |

### 6.5 Platform administration operations (proposed)

Admin web portal is the initial interface. If a private admin API is exposed, require admin
session + MFA + CSRF protection and per-action permission checks. Suggested REST routes:

- `POST /admin/instances` — register instance and show its API credential once.
- `POST /admin/tenants` — register company/tenant and map its verified GMS instance(s).
- `POST /admin/tenants/{id}/entitlements` — grant or adjust seat quantity with reason/source.
- `GET /admin/tenants/{id}/entitlements` — inspect granted/reserved/assigned/available seats.
- `GET /admin/instances` / `GET /admin/instances/{id}` — paginated instance list/detail.
- `POST /admin/instances/{id}/licenses` — create license and queue email delivery of key; display masked key ID only.
- `GET /admin/orders` / `GET /admin/orders/{id}` — inspect purchase and payment-review state.
- `POST /admin/orders/{id}/approve-settlement` / `reject-settlement` — finance permission,
  reason and supporting reconciliation reference required.
- `GET /admin/licenses` / `GET /admin/licenses/{id}` — filtered list/detail, key always
  redacted.
- `POST /admin/licenses/{id}/renew`, `/suspend`, `/revoke` — reason required, append audit.
- `GET /admin/audit-events` — filtered and paginated immutable security events.

All state-changing calls accept an idempotency key to protect against browser retries and
record the actor, reason, request ID, target, and timestamp. Do not add update/rebind/delete
operations that can silently change instance or canonical login-email identity.

## 7. Data model and integrity

The central service owns its database. Suggested entities:

| Entity | Important fields and constraints |
|---|---|
| `customer_companies`, `instances` | Company identity and its centrally managed GMS instances. Each instance belongs to exactly one company and uses a company-wide shared seat pool. Downstream installs without central integration are excluded and must use a separate deployment profile. |
| `admin_users`, `admin_roles` | Platform staff principals and their platform roles/permissions. Separate from tenant identities. |
| `customer_admin_principals`, `customer_admin_memberships`, `customer_admin_permissions` | Federated customer identities, tenant-scoped memberships, and licensing-portal permissions. Each membership has status, Super Admin role flag, primary flag (unique among active memberships per company), grantor, and timestamps. A company may have multiple active Super Admin memberships; it must retain at least one and exactly one active primary. Customer identity is verified through trusted GMS SSO/assertion; never infer tenant from browser input. No shared GMS passwords. |
| `entitlement_ledger` | Append-only signed integer seat grants/debits with tenant, source, order/payment reference, actor, reason, idempotency key, timestamp. Owner-grant, verified settlement, refund/chargeback, and correction are explicit entry types; customer admins cannot write grants. |
| `seat_allocations`, `entitlement_ledger` | One seat allocation per license, company, managed instance and login email, state (`reserved`, `assigned`, `released`), source entitlement/payment, idempotency key, created/released timestamps and reason. Reassignment releases the source binding and reserves the target binding atomically using the same seat; it does not create quota. |
| `purchase_orders`, `payment_transactions`, `payment_proofs`, `gateway_webhook_events` | Company order and quantity/amount/currency/channel; separate settlements/refunds; private proof metadata/hash/review status; unique provider event/payment IDs and transaction references for idempotency. No raw card credentials. |
| `instances` | UUID, tenant ID, display name, unique public instance ID, credential hash/version, status, created/rotated timestamps. |
| `licenses` | UUID, company ID, `instance_id`, canonical login `email`, type, lifecycle status, starts/expires timestamps, activated timestamp, created-by; unique `(instance_id, email)`. Each pending/active license is charged to one seat/reservation. Historical binding rows are immutable; reassignment creates a new target row and retains the source as revoked. |
| `activation_keys`, `activation_key_deliveries` | Key HMAC, masked prefix/suffix, status, issue/activation/revocation timestamps; delivery recipient, provider message ID, status and timestamps. Never store plaintext in ordinary DB fields, logs or queue payloads. Root/admin sees masked ID and delivery history only. |
| `platform_security_settings`, `license_transfer_events` | Audited global `allow_license_reassignment` flag (default false); immutable transfer event linking source/target license, actor, reason, exact carried-forward expiry and transaction/audit reference. |
| `signing_keys` | Public metadata only (`kid`, public key, validity window/status); private key material remains in managed secret storage, never in this table. |
| `audit_events` | Append-only actor (platform or tenant), tenant, action, target type/ID, timestamp, reason, request ID, safe before/after metadata; never activation key, API secret, JWT or private key. |

Use UTC timestamps and one documented email canonicalization policy. Enforce
foreign keys, company ownership, unique constraints and indexes for `(instance_id, email)`,
tenant/order/payment/idempotency keys, lifecycle/expiry filters, key hash, `kid`, and audit
time/target. Admin lists use bounded pagination and filtering. One transaction locks tenant
balance and creates seat allocation, pending license, activation-key hash, email-delivery
record, idempotency result, and audit event. Activation changes the allocation from reserved to assigned in the same
transaction as key/license status and audit changes. Authorized expiration/revocation releases
the allocation and records the compensating state. A reassignment locks the company balance,
source license, current term and root setting; revokes the source, creates the target email
binding with exactly the source expiry and a new key, moves the same seat, emails the key, and
records a transfer event atomically or through a durable outbox. If email delivery fails, the
key is revoked and replaced without changing the expiry or using another seat. Payment
settlement and entitlement grant must post atomically and only once. No hard deletion of
issued, activated, suspended, revoked, paid, or audited records.

Migration plan: create schema additively; no GMS customer DB migration is part of this
service. If importing pre-existing license records, require an approved mapping, duplicate
report, dry run, row counts, encrypted transfer and rollback snapshot before import. Do not
import plaintext user keys into logs or repository fixtures.

## 8. Security and privacy requirements

- Admin authentication: require MFA for all privileged roles, secure session cookies, CSRF
  protection, short idle timeout, session revocation, brute-force protection, and recovery
  procedure with audit evidence. Prefer organization SSO if the owner has an identity provider;
  otherwise document account recovery and prevent self-registration.
- Authorization: deny by default; authorize each endpoint/action; prevent cross-instance
  and cross-tenant data access and object-ID enumeration. Derive tenant context from a verified
  GMS actor assertion/session. Read-only auditor cannot mutate or export secrets. Isolate
  payment proof access from tenant users outside their own order and from platform staff
  without the finance permission.
- Activation key: generate at least 128 bits of cryptographically secure entropy (prefer 160+
  bits), use a human-entry-friendly alphabet, show once, store only HMAC-SHA-256 with a
  separately managed pepper, rate-limit by instance and trusted client identity, return
  generic invalid-key errors, and never log/request-trace the body field.
  The encoded format and alphabet must be tested against the customer GMS activation form's
  exact accepted length/characters before release; do not lower entropy merely to fit an old
  input mask. If necessary, coordinate an additive client validator change before enabling
  production issuance.
- Signing keys: Ed25519 private key external to DB/container image/source control; access
  limited to signer process; separate dev/stage/prod keys; support `kid` rotation with
  overlapping public keys and documented emergency revocation. Test backup/recovery without
  exposing private material.
- Instance credentials: high entropy, one-time display, hashed at rest, least scope,
  revocable/rotatable, TLS-only; redact `Authorization` and secret headers from logs.
- Web protections: HTTPS/HSTS at deployment ingress, secure and HttpOnly cookies, SameSite
  policy, CSRF for state changes, restrictive CORS (admin portal same-origin; server API
  allowlist/no browser wildcard), CSP and output encoding, secure headers, request-size and
  timeout bounds.
- Abuse controls: rate-limit login, key activation, lookup and refresh by authenticated
  instance/principal; cap request concurrency and page sizes; do not trust arbitrary forwarded
  IP headers unless supplied by the configured proxy chain.
- Audit: record successful and denied privileged changes without secrets; restrict access;
  export/retention policy to be approved by privacy owner; detect changes to audit records.
- Payment fraud controls: never grant seats from client redirect, uploaded slip, order creation,
  invoice creation, or unverified callback. Verify settlement against trusted bank/provider
  records; compare tenant/order, merchant, amount, currency, status, references and timestamps.
  Enforce unique payment/order/event references and idempotent transitions. Compare proof file
  SHA-256 plus normalized transaction references to flag duplicates; file hash alone is only a
  signal, not proof of payment. Record reviewer identity and decision reason.
- Proof-of-payment files: private storage, random object names, size/type allowlist, content
  sniffing, malware scan or quarantine, access audit, no executable content, no public URL,
  and approved retention/deletion schedule. Hash files for integrity/deduplication but do not
  place the full document or personal data in logs.
- Data minimization: canonical login email is the license identity; minimize separate contact data; provide
  retention/deletion rules for admin identity and contact data in the privacy review.
- Supply chain: pin PHP base image digest and Composer lockfile; scan dependencies/images;
  rebuild on security fixes; keep production debug off; non-root runtime; read-only filesystem
  where compatible; no development server in production.

## 9. Operational and non-functional requirements

- Availability target, RPO/RTO, public DNS/TLS, hosting region and support ownership are open
  decisions. Before launch, define measurable values and validate restore drills.
- Initial system must be stateless at the web tier; all license, key-hash and audit state is
  in the durable database. Do not add Redis, a queue, or a separate worker for v1 unless
  email delivery or measured load requires one and a separate capacity decision approves it.
- Every request has a bounded timeout and request ID. Produce metrics for lookup/activation/
  refresh latency and availability, error classes, throttles, token issuance, and key rotation,
  without identity/key/token payloads in labels.
- Database pool, concurrency, rate limits, retention, and page size must be bounded and sized
  from expected CRM provisioning and authenticated GMS request rates. The receiving team must
  supply load assumptions and measured capacity before production; GMS's 4 GB / 2 vCPU host
  budget does not include this central service.
- Backup database with encryption at rest/in transit, least-privilege backup access,
  point-in-time recovery where supported, defined retention, and periodic restore tests.
- Proof files and payment records must be included in backup/restore and reconciliation
  procedures. A database-only restore without corresponding protected proof metadata/files
  must be detectable and must not mark an unsettled order paid.
- Clock synchronization is required for `iat`, `exp`, expiry enforcement, audit ordering,
  and incident review. Fail safely on signing/clock errors; do not issue an unsigned token.

## 10. Observability and support

- Structured logs contain request ID, route, latency, outcome code, instance ID (or a safe
  internal identifier), and actor ID where relevant. Do not log login emails unless operationally
  justified; never log activation keys, their hashes, credentials, JWTs, passwords, or private
  signing material.
- Alert on signing failures, unexpected 4xx/5xx/429 spikes, abnormal activation failures,
  key rotation failure, backup failure, and audit write failure.
- If an audit write fails, privileged mutation must roll back. If token signing fails, return
  service unavailable and do not mark activation successful unless the signing result and
  activation commit are made atomic/recoverable.
- Publish an operator runbook for instance credential rotation, key rotation, user/license
  issue, suspension/revocation, backup restore, incident response, and customer integration.

## 11. Acceptance criteria

1. An authorized admin with MFA can create a license for an instance + canonical login email; duplicate
   binding and duplicate trial are rejected under concurrent requests. The target login email
   may belong to a GMS `Super Admin`; no role bypass exists.
2. The generated activation key is delivered to the licensed email; it is never displayed to root or tenant admins. Database, audit, application logs, analytics, and error responses contain no plaintext key or signing secret.
3. Correct key + matching instance + canonical login email activates once and receives a verifiable v2
   Ed25519 token. Wrong key, other instance, other email, expired key, or invalid state
   cannot activate and leaks no binding detail.
4. Repeated failed activation is throttled; correct activation is atomic and safe against
   concurrent duplicate submissions.
5. GMS auth lookup returns `pending` for an issued/unactivated license or a verified usable
   `active` license. GMS auth may create a local user only when the pending license already
   reserves a seat or active license is eligible; `pending` users remain restricted until
   activation. Lookup itself never creates a license or grants a seat. `none`, expired,
   suspended, revoked, malformed response, timeout without permitted fallback, or explicit
   denial must not create a GMS account or send generated credentials.
6. Refresh returns a current signed status; suspended/revoked/expired licenses cannot be
   represented as active. Explicit denial and bad identity/signature are never treated as
   transient outage.
7. Admin actions enforce role permissions, require reasons for lifecycle changes, and create
   append-only auditable records. Read-only access cannot mutate.
8. A company begins with one active primary Super Admin, can add another verified Super Admin
   without schema changes, and can never be left without an active Super Admin or with more
   than one active primary. Revocation/demotion and primary transfer are atomic, tenant-scoped,
   MFA-protected, and audited. Laravel portal grants do not alter GMS module permissions.
9. Instance credential rotation supports the documented overlap and revocation behavior;
   cross-instance credentials never work.
10. Pagination, rate limits, body sizes, timeouts and database concurrency have explicit caps
   and tests. Load test results meet the approved latency/availability targets.
11. Security verification covers auth/MFA/CSRF/authorization, key hashing, token claims and
    signing-key rotation, logs, dependency/image scanning, backup restore, and failure paths.
12. Customer GMS integration passes against the exact target client build in `LICENSE_MODE=remote`;
    a successful local DB login or mock-mode login is not accepted as license integration
    evidence.
13. A centrally managed company can use its granted seat pool across all registered managed
    instances; a downstream installation that does not connect to the central service is not
    counted or silently treated as a managed instance.
14. A tenant cannot reserve/issue more user licenses than its settled or explicitly granted
    seat quantity, including under concurrent requests and idempotent retries.
15. When root reassignment is enabled, transferring an active license revokes the source
    email/key, creates a new binding and key for the replacement email, keeps the exact same
    expiry and seat, and records an audit event; when disabled, active licenses cannot be
    transferred. The old full key is never retrievable.
16. Keys are emailed to the licensed login email. Admins can inspect recipient, masked key ID,
    send/activation status and delivery history, but cannot view the full key after issuance.
    Failed delivery can be handled by revoking and issuing a new key without extending term.
17. A tenant Super Admin can view only its own seats/orders/users, request a purchase, submit
    bank proof, and create a license only after a valid seat reservation. It cannot edit quota,
    approve its own payment, or select a different tenant by request parameter.
18. Bank transfer proof, B2B settlement, gateway success, duplicate webhooks, refunds, and
    chargebacks all result in correct one-time entitlement ledger entries; no pending/unverified
    evidence grants seats.
19. A GMS Super Admin has a normal user license and consumes one seat; no administrative role
    bypass is accepted by either lookup or protected-route authorization.

## 12. Owner-confirmed requirements and remaining implementation decisions

The owner confirmed the following product rules for this revision:

- Laravel 13 is the selected framework; there is no separate LTS track to target. The owner-provided Hostinger phpMyAdmin output confirms MariaDB 11.8.9 (`11.8.9-MariaDB-log`) with InnoDB as the default engine; repeat the check on the deployment target before migrations.
- The license subject is the canonical GMS login email, mapped to the current GMS `User.username` field. The internal Better Auth `User.email` is not the license subject.
- A company has one shared seat pool across all centrally managed registered instances. Customer downstream installations for their own customers do not connect to this central licensing service.
- A company starts with one primary license-portal Super Admin and may add more. These portal permissions do not grant GMS module permissions.
- License-first and account-first orderings are supported. An account without an eligible activated license cannot use protected GMS functionality.
- Activation keys are sent by email. Root can inspect the user, status, delivery history, and masked key ID, but cannot view the full key. For failed delivery, revoke the key and issue a new one.
- Root controls a global reassignment switch. When enabled, a replacement email receives the same seat and the exact remaining expiry; the old binding/key is revoked and a new key is issued.

The following remain implementation/product decisions for the receiving team and owner review:

- Standalone Laravel repository ownership, hosting region/domain, operations/support ownership, and production deployment boundary.
- GMS-to-portal identity federation, issuer/audience and subject mapping for portal administrators, MFA assurance, invitation verification, revocation, recovery, and session behavior.
- Exact restricted login/activation experience for an existing unlicensed GMS account, including whether an activation-only session is needed.
- Seat release rules for pending-key expiry, explicit revocation, term expiry, deleted/disabled GMS users, refunds/chargebacks, and already-assigned users.
- Trial duration and repeat eligibility, term start/renewal rules, and whether a paid term may follow a trial on the same binding.
- Payment providers, bank verification, B2B credit/partial-payment/tax rules, reviewer separation, and evidence retention.
- Signing-key and activation-key pepper custody, rotation/recovery, email provider, encrypted delivery outbox controls, and retention windows.
- Confirm the deployment target still runs MariaDB 11.8.9 or a Laravel-supported compatible version with InnoDB; Hostinger VPS may differ. Confirm data residency, capacity, RPO/RTO, availability targets, and audit/log retention.
- Final API issuer/audience, exact error envelope, and compatibility/migration plan for deployed GMS license clients.
- Exact framework packages and admin UI choices after dependency and security review by the receiving team.

## 13. External framework basis (checked 2026-11-28)

Laravel's official release notes list Laravel 13, require PHP 8.3+, and give each release
18 months of bug-fix support and 2 years of security fixes. They do not describe a distinct
current LTS track. This spec therefore selects Laravel 13.x latest patched, with a mandatory
support-window review at project start and before production. Laravel 13 documents support for
MariaDB 10.3 and later; the owner-confirmed MariaDB 11.8.9 is above that documented minimum.
Recheck the version on the production Hostinger account:
[Laravel 13 release/support policy](https://laravel.com/docs/13.x/releases),
[Laravel 13 installation docs](https://laravel.com/docs/13.x),
[Laravel 13 database compatibility](https://laravel.com/docs/13.x/database).

The framework links above substantiate version and support facts only. This specification
contains the product requirements, architecture, data rules, integration contract, security
requirements, operations requirements, and acceptance criteria needed to estimate and build
the service without access to any other project document.
