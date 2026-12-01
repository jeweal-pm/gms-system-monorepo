# Central User License Service — Database Design

- Status: **Proposed — owner approval pending**
- Revision: 7
- Date: 2026-11-28 (Asia/Bangkok)
- Service: standalone Laravel central license-control application
- Database compatibility target: owner-verified Hostinger MariaDB 11.8.9 (`11.8.9-MariaDB-log`) with InnoDB as the default engine; the supplied `SHOW ENGINES` output confirms transaction, row-locking, foreign-key, and savepoint support. Re-check the target hPanel account before deployment in case the hosting environment changes.
- Scope: central and customer-admin identities, company tenants, purchased/owner-granted seat entitlements, seat reservations, instances, user licenses, activation-key hashes, payment evidence/reviews, payment-gateway events, signing-key public metadata, fraud controls, idempotency, and audit history

This is a standalone design brief. It includes the ownership and GMS integration assumptions
needed to review the data model without access to other project files. Physical schema features
must be checked against the owner-verified Hostinger MariaDB 11.8.9 before migration work and rechecked on the deployment target.

## 1. Ownership and invariants

- This database belongs only to the central license-control application. It is separate
  from the CRM database and each customer GMS database. The Laravel service never connects
  to customer databases.
- CRM requests user creation from the customer GMS auth API. GMS auth checks this central
  service using the customer's registered instance credential before creating a local GMS
  account. The central license service never creates customer users. Tenant-portal license
  issuance completes independently; no cross-service user-creation saga is required.
- A customer company may own multiple centrally managed GMS instances. Purchased or
  explicitly owner-granted seats form one shared company pool across those registered
  instances. Downstream installations that a customer deploys for its own customers do not
  connect to this license system, are not registered/countable instances, and use a separately
  approved deployment profile. Do not implement this as a caller-controlled bypass.
- Every issued license reserves one seat, including the customer's Super Admin license. A
  seat is reserved before a key is emailed, preventing concurrent requests from exceeding the
  quota. An unverified purchase request, uploaded payment slip, or unsigned webhook grants
  zero seats. Only verified funds or a separately authorized, audited owner grant creates
  entitlement.
- Customer Super Admins sign into a federated/login tenant area in this Laravel service.
  Their portal identity and company membership are separate from their GMS user account.
  A tenant admin creates a central licensed-user record (GMS login email, license and one-time
  activation key) and reserves a company seat. The portal does not create a local GMS auth
  account. Once the central license is `pending`, the existing GMS auth/CRM provisioning
  flow may create that account; protected use remains restricted until activation. A pre-
  existing GMS account may also receive a license later; it remains blocked from protected
  APIs until eligible and activated.
- Each company starts with exactly one active primary Super Admin membership and may have
  multiple active Super Admin memberships. The schema must not enforce one Super Admin per
  company. A separate primary marker permits exactly one active primary while allowing
  additional Super Admins. The service transactionally prevents removing/demoting the final
  active Super Admin. Laravel portal grants do not create or change GMS module permissions.
- Payment gateway events are accepted only after signature, timestamp, amount, currency,
  order, and provider transaction checks. Provider event IDs and transaction IDs are unique;
  duplicate webhooks must not issue duplicate entitlement.
- A license is bound to `(instance_id, canonical_login_email)`. GMS auth currently carries the
  login email in `User.username`; the internal Better Auth `User.email` value is not the
  license subject. Canonicalize by trimming and lowercasing, then validate as email. The v2
  API body and signed JWT `sub` use this canonical email.
- Root owns a global `allow_license_reassignment` setting, initially false. When enabled, a
  company Super Admin can transfer an active license to a replacement email with the exact
  remaining expiry and the same seat. Revoke the old license/key and create a new binding and
  a new activation key; never reuse the old key. Root and company admins can see recipient,
  masked key ID, delivery/activation state and audit history, but never the full issued key.
- The license rule covers every customer GMS account, including the customer's `Super Admin`
  / superuser. GMS role or permission level does not bypass the license check. Laravel
  license-portal staff accounts are separate principals and do not receive customer GMS
  license records.
- There is at most one license aggregate for each instance + canonical login email. Renewals and plan
  changes add terms to that license; they do not move it or create a second identity binding.
- An activation key is generated by this service, emailed to the licensed login email, and activated once. Store only HMAC-SHA-256 using a secret pepper held outside the database plus a masked identifier. Admins, including root, cannot retrieve the full key.
- Customer GMS stores a signed token, not the raw activation key. The central service signs
  Ed25519 JWTs with `EdDSA`; it stores public signing-key metadata only. The private signing
  key is kept in a managed secret/KMS facility and never in this database.
- All security-sensitive mutations have a durable audit event in the same transaction. Audit
  records are append-only for application roles.
- No row stores a complete JWT. Token issuance is stateless to avoid a database write on every
  protected request; metrics count issuance without storing tokens or putting identities into
  metric labels.

## 2. Entity relationship diagram

```mermaid
erDiagram
    ADMIN_USERS ||--o{ ADMIN_USER_ROLES : receives
    ADMIN_ROLES ||--o{ ADMIN_USER_ROLES : grants
    ADMIN_ROLES ||--o{ ADMIN_ROLE_PERMISSIONS : contains
    ADMIN_PERMISSIONS ||--o{ ADMIN_ROLE_PERMISSIONS : assigned
    ADMIN_USERS ||--o{ ADMIN_SESSIONS : opens
    CUSTOMER_ADMIN_PRINCIPALS ||--o{ CUSTOMER_ADMIN_SESSIONS : opens
    ADMIN_USERS ||--o{ INSTANCES : registers
    CUSTOMER_COMPANIES ||--o{ INSTANCES : owns
    CUSTOMER_COMPANIES ||--|| COMPANY_ENTITLEMENT_BALANCES : has_quota
    CUSTOMER_ADMIN_PRINCIPALS ||--o{ CUSTOMER_ADMIN_MEMBERSHIPS : joins
    CUSTOMER_COMPANIES ||--o{ CUSTOMER_ADMIN_MEMBERSHIPS : grants_tenant_access
    CUSTOMER_ADMIN_MEMBERSHIPS ||--o{ CUSTOMER_ADMIN_PERMISSIONS : receives
    ADMIN_USERS ||--o{ CUSTOMER_ADMIN_PRINCIPALS : provisions
    INSTANCES ||--o{ INSTANCE_CREDENTIALS : authenticates
    INSTANCES ||--o{ LICENSES : owns
    CUSTOMER_COMPANIES ||--o{ LICENSES : binds
    LICENSES ||--|{ LICENSE_TERMS : has
    LICENSES ||--o{ ACTIVATION_KEYS : issued_for
    ACTIVATION_KEYS ||--o{ ACTIVATION_KEY_DELIVERIES : delivered_by
    LICENSES ||--|| SEAT_ALLOCATIONS : consumes
    LICENSES ||--o{ LICENSE_TRANSFER_EVENTS : source_license
    LICENSES ||--o{ LICENSE_TRANSFER_EVENTS : target_license
    CUSTOMER_COMPANIES ||--o{ SEAT_ALLOCATIONS : allocates
    CUSTOMER_COMPANIES ||--o{ ENTITLEMENT_LEDGER : earns_or_adjusts
    PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_LINES : contains
    CUSTOMER_COMPANIES ||--o{ PURCHASE_ORDERS : places
    CUSTOMER_ADMIN_MEMBERSHIPS o|--o{ PURCHASE_ORDERS : requests
    PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_REVIEWS : reviewed
    ADMIN_USERS ||--o{ PURCHASE_ORDER_REVIEWS : decides
    PURCHASE_ORDERS ||--o{ PAYMENT_TRANSACTIONS : paid_by
    PURCHASE_ORDER_LINES ||--o| ENTITLEMENT_LEDGER : grants_seats_after_verification
    ENTITLEMENT_LEDGER o|--o{ ENTITLEMENT_LEDGER : reversed_by
    PAYMENT_TRANSACTIONS ||--o{ PAYMENT_PROOFS : evidenced_by
    PAYMENT_TRANSACTIONS ||--o{ PAYMENT_REVIEWS : verified_by
    ADMIN_USERS ||--o{ PAYMENT_REVIEWS : decides
    PAYMENT_TRANSACTIONS ||--o{ GATEWAY_WEBHOOK_EVENTS : receives
    CUSTOMER_ADMIN_MEMBERSHIPS o|--o{ PAYMENT_PROOFS : uploads
    LICENSES ||--o{ AUDIT_EVENTS : affects
    INSTANCES ||--o{ AUDIT_EVENTS : affects
    CUSTOMER_COMPANIES ||--o{ AUDIT_EVENTS : affects
    CUSTOMER_ADMIN_MEMBERSHIPS o|--o{ AUDIT_EVENTS : performs
    CUSTOMER_ADMIN_MEMBERSHIPS ||--o{ IDEMPOTENCY_RECORDS : submits
    PURCHASE_ORDERS o|--o{ AUDIT_EVENTS : affects
    PAYMENT_TRANSACTIONS o|--o{ AUDIT_EVENTS : affects
    ENTITLEMENT_LEDGER o|--o{ AUDIT_EVENTS : affects
    PAYMENT_PROOFS o|--o{ AUDIT_EVENTS : access_or_review_audit
    ADMIN_USERS o|--o{ AUDIT_EVENTS : performs
    ADMIN_USERS ||--o{ IDEMPOTENCY_RECORDS : submits
    ADMIN_USERS ||--o{ PLATFORM_SECURITY_SETTINGS : updates
    INSTANCES o|--o{ ACTIVATION_RATE_BUCKETS : optionally_scopes_to
    LICENSE_SIGNING_KEYS o|--o{ AUDIT_EVENTS : records_key_rotation

    ADMIN_USERS {
      binary(16) id PK
      varchar email
      varchar email_normalized UK
      varchar display_name
      varchar password_hash
      blob mfa_secret_ciphertext
      boolean mfa_enabled
      varchar status
      datetime(6) last_login_at
      datetime(6) created_at
      datetime(6) updated_at
    }
    ADMIN_ROLES {
      binary(16) id PK
      varchar code UK
      varchar name
      datetime(6) created_at
    }
    ADMIN_PERMISSIONS {
      binary(16) id PK
      varchar code UK
      varchar description
    }
    ADMIN_USER_ROLES {
      binary(16) admin_user_id PK,FK
      binary(16) admin_role_id PK,FK
      binary(16) granted_by_admin_user_id FK
      datetime(6) granted_at
    }
    ADMIN_ROLE_PERMISSIONS {
      binary(16) admin_role_id PK,FK
      binary(16) admin_permission_id PK,FK
    }
    ADMIN_SESSIONS {
      binary(16) id PK
      binary(16) admin_user_id FK
      char session_id_hash UK
      datetime(6) created_at
      datetime(6) last_seen_at
      datetime(6) expires_at
      datetime(6) revoked_at
    }
    CUSTOMER_COMPANIES {
      binary(16) id PK
      varchar company_code UK
      varchar legal_name
      varchar display_name
      varchar status
      varchar billing_contact_email
      binary(16) created_by_admin_user_id FK
      datetime(6) verified_at
      datetime(6) created_at
      datetime(6) updated_at
    }
    COMPANY_ENTITLEMENT_BALANCES {
      binary(16) company_id PK,FK
      integer entitled_seats
      integer allocated_seats
      bigint revision
      datetime(6) recalculated_at
      datetime(6) updated_at
    }
    CUSTOMER_ADMIN_PRINCIPALS {
      binary(16) id PK
      varchar identity_provider
      varchar provider_issuer
      varchar provider_subject
      varchar login_email
      varchar display_name
      varchar status
      datetime(6) created_at
      datetime(6) last_login_at
    }
    CUSTOMER_ADMIN_MEMBERSHIPS {
      binary(16) id PK
      binary(16) customer_admin_principal_id FK
      binary(16) company_id FK
      varchar status
      boolean is_super_admin
      boolean is_primary
      binary(16) granted_by_admin_user_id FK
      datetime(6) granted_at
      datetime(6) revoked_at
    }
    CUSTOMER_ADMIN_SESSIONS {
      binary(16) id PK
      binary(16) customer_admin_principal_id FK
      char session_id_hash UK
      datetime(6) created_at
      datetime(6) last_seen_at
      datetime(6) mfa_verified_at
      datetime(6) expires_at
      datetime(6) revoked_at
    }
    CUSTOMER_ADMIN_PERMISSIONS {
      binary(16) customer_admin_membership_id PK,FK
      varchar permission_code PK
      binary(16) granted_by_admin_user_id FK
      datetime(6) granted_at
    }
    INSTANCES {
      binary(16) id PK
      binary(16) customer_company_id FK
      varchar instance_id UK
      varchar display_name
      varchar customer_reference
      varchar status
      binary(16) created_by_admin_user_id FK
      datetime(6) created_at
      datetime(6) updated_at
    }
    INSTANCE_CREDENTIALS {
      binary(16) id PK
      binary(16) instance_id FK
      varchar credential_id UK
      char secret_hash
      varchar pepper_version
      varchar status
      datetime(6) valid_from
      datetime(6) valid_until
      datetime(6) last_used_at
      binary(16) created_by_admin_user_id FK
      datetime(6) created_at
      datetime(6) revoked_at
    }
    LICENSES {
      binary(16) id PK
      binary(16) customer_company_id FK
      binary(16) instance_id FK
      varchar login_email
      varchar status
      text internal_note
      binary(16) created_by_admin_user_id FK
      binary(16) issued_by_customer_admin_membership_id FK
      datetime(6) activated_at
      datetime(6) suspended_at
      datetime(6) revoked_at
      datetime(6) created_at
      datetime(6) updated_at
    }
    LICENSE_TERMS {
      binary(16) id PK
      binary(16) license_id FK
      integer term_number
      varchar license_type
      datetime(6) starts_at
      datetime(6) expires_at
      boolean is_current
      binary(16) created_by_admin_user_id FK
      datetime(6) created_at
    }
    SEAT_ALLOCATIONS {
      binary(16) id PK
      binary(16) company_id FK
      binary(16) license_id FK,UK
      varchar status
      integer quantity
      binary(16) allocated_by_customer_admin_membership_id FK
      binary(16) allocated_by_admin_user_id FK
      datetime(6) allocated_at
      datetime(6) released_at
      varchar release_reason
    }
    ENTITLEMENT_LEDGER {
      binary(16) id PK
      binary(16) company_id FK
      binary(16) purchase_order_line_id FK
      binary(16) payment_transaction_id FK
      binary(16) reverses_ledger_id FK
      binary(16) actor_admin_user_id FK
      varchar source_type
      varchar external_reference
      varchar source_operation_key UK
      integer quantity_delta
      datetime(6) valid_from
      datetime(6) valid_until
      text reason
      datetime(6) created_at
    }
    PURCHASE_ORDERS {
      binary(16) id PK
      binary(16) company_id FK
      binary(16) requested_by_customer_admin_membership_id FK
      binary(16) created_by_admin_user_id FK
      varchar order_number UK
      varchar channel
      varchar status
      char idempotency_key_hash UK
      varchar currency
      integer total_amount_minor
      datetime(6) submitted_at
      datetime(6) created_at
      datetime(6) updated_at
    }
    PURCHASE_ORDER_LINES {
      binary(16) id PK
      binary(16) purchase_order_id FK
      varchar product_code
      integer seat_quantity
      integer unit_amount_minor
      varchar currency
      integer term_months
      datetime(6) created_at
    }
    PURCHASE_ORDER_REVIEWS {
      binary(16) id PK
      binary(16) purchase_order_id FK
      binary(16) reviewer_admin_user_id FK
      varchar decision
      text reason
      datetime(6) decided_at
    }
    PAYMENT_TRANSACTIONS {
      binary(16) id PK
      binary(16) purchase_order_id FK
      varchar method
      varchar status
      varchar provider_code
      varchar provider_transaction_id
      varchar bank_code
      char bank_reference_hmac
      integer amount_minor
      varchar currency
      datetime(6) verified_at
      datetime(6) created_at
      datetime(6) updated_at
    }
    PAYMENT_PROOFS {
      binary(16) id PK
      binary(16) payment_transaction_id FK
      binary(16) uploaded_by_customer_admin_membership_id FK
      varchar private_storage_object_id
      char content_fingerprint_hmac
      varchar detected_media_type
      bigint size_bytes
      varchar malware_scan_status
      varchar status
      datetime(6) uploaded_at
      datetime(6) retention_until
      datetime(6) deleted_at
    }
    PAYMENT_REVIEWS {
      binary(16) id PK
      binary(16) payment_transaction_id FK
      binary(16) proof_id FK "nullable for gateway or invoice verification"
      binary(16) reviewer_admin_user_id FK
      varchar decision
      integer verified_amount_minor
      varchar currency
      text reason
      datetime(6) decided_at
    }
    GATEWAY_WEBHOOK_EVENTS {
      binary(16) id PK
      varchar provider_code
      varchar provider_event_id "nullable until signature verification passes"
      binary(16) payment_transaction_id FK
      char payload_fingerprint
      boolean signature_verified
      varchar processing_status
      varchar outcome_code
      datetime(6) provider_created_at
      datetime(6) received_at
      datetime(6) processed_at
    }
    ACTIVATION_KEYS {
      binary(16) id PK
      binary(16) license_id FK
      char key_hmac UK
      varchar pepper_version
      varchar display_prefix
      varchar display_suffix
      varchar status
      datetime(6) issued_at
      datetime(6) activated_at
      datetime(6) revoked_at
      datetime(6) created_at
    }
    ACTIVATION_KEY_DELIVERIES {
      binary(16) id PK
      binary(16) activation_key_id FK
      varchar recipient_email
      varchar provider_code
      varchar provider_message_id
      varchar delivery_status
      varchar safe_failure_code
      blob encrypted_key_payload "nullable; mailer-only, KMS envelope encrypted"
      datetime(6) payload_expires_at
      datetime(6) queued_at
      datetime(6) sent_at
      datetime(6) delivered_at
      datetime(6) failed_at
    }
    LICENSE_TRANSFER_EVENTS {
      binary(16) id PK
      binary(16) company_id FK
      binary(16) source_license_id FK
      binary(16) target_license_id FK
      binary(16) actor_customer_admin_membership_id FK
      binary(16) changed_by_admin_user_id FK
      datetime(6) carried_expiry_at
      text reason
      datetime(6) transferred_at
    }
    PLATFORM_SECURITY_SETTINGS {
      boolean allow_license_reassignment
      integer revision
      binary(16) updated_by_admin_user_id FK
      text update_reason
      datetime(6) updated_at
    }
    LICENSE_SIGNING_KEYS {
      varchar kid PK
      varbinary(32) public_key
      varchar algorithm
      varchar status
      datetime(6) not_before
      datetime(6) not_after
      binary(16) created_by_admin_user_id FK
      datetime(6) created_at
      datetime(6) retired_at
    }
    ACTIVATION_RATE_BUCKETS {
      char bucket_hash PK
      binary(16) instance_id FK "nullable; null only before instance authentication"
      integer failed_attempts
      datetime(6) window_started_at
      datetime(6) locked_until
      datetime(6) expires_at
    }
    IDEMPOTENCY_RECORDS {
      binary(16) id PK
      binary(16) admin_user_id FK "nullable; exactly one actor principal is required"
      binary(16) customer_admin_membership_id FK "nullable; exactly one actor principal is required"
      varchar operation_scope
      char idempotency_key_hash
      char request_fingerprint
      varchar resource_type
      binary(16) resource_id
      varchar outcome_code
      datetime(6) created_at
      datetime(6) expires_at
    }
    AUDIT_EVENTS {
      binary(16) id PK
      binary(16) actor_admin_user_id FK
      varchar actor_kind
      binary(16) customer_company_id FK
      binary(16) customer_admin_membership_id FK
      binary(16) instance_id FK
      binary(16) license_id FK
      binary(16) purchase_order_id FK
      binary(16) payment_transaction_id FK
      binary(16) entitlement_ledger_id FK
      binary(16) payment_proof_id FK
      varchar signing_kid FK "nullable; set for signing-key lifecycle events"
      varchar action
      varchar outcome
      text reason
      varchar request_id
      json redacted_change_summary
      datetime(6) occurred_at
    }
```

`ACTIVATION_RATE_BUCKETS.instance_id` is a nullable UUID foreign key for a request rejected
before a valid instance can be identified. The relationship to `INSTANCES` is optional; a
null value is allowed only for a pre-authentication bucket whose request could not resolve an
instance.

## 3. Table definitions and constraints

Use InnoDB for every transactional table (licenses, terms, keys, allocations, balances,
orders, payments, idempotency, and audit). All `binary(16)` ID fields store RFC 4122 UUID
bytes in one consistent application-generated byte order; do not apply MySQL byte-swapping
inconsistently between services. All times use `datetime(6)` and are written/read in UTC because
MySQL/MariaDB `DATETIME` carries no timezone. The owner-provided Hostinger phpMyAdmin output reports MariaDB 11.8.9 (`11.8.9-MariaDB-log`) and InnoDB as `DEFAULT`; verify that same engine/version on the actual deployment target before finalizing migrations. Use database `CHECK` constraints only
when the selected MySQL/MariaDB version enforces them; enforce critical invariants in application
transactions and unique indexes as well. Password hashes use Laravel's supported password
hashing configuration; MFA seed material is encrypted with a key outside the database. `email` is an admin login/contact field only and is not a license identity.

### `admin_users`

Stores only staff portal accounts, never customer GMS users. Required fields: `id`, email,
normalized login email, display name, password hash, status, MFA enabled flag, encrypted TOTP
secret where applicable, and timestamps. Normalize/trim email in the application and enforce a
unique index on the normalized value; select a case-sensitive collation compatible with the
actual Hostinger MySQL/MariaDB server. No self-registration. Create initial admin via controlled one-time operator
bootstrap, remove bootstrap ability afterwards, and audit role grants and account changes.

### `admin_roles`, `admin_permissions`, `admin_user_roles`, `admin_role_permissions`

Normalized RBAC tables. Seed only the minimum roles, for example `license-admin`,
`license-operator`, and `license-auditor`; permission codes include `instance.view`,
`instance.manage`, `license.view`, `license.issue`, `license.renew`, `license.suspend`,
`license.revoke`, `audit.view`, and `admin.manage`. Composite primary keys prevent duplicate
grants. Admin users receive no permission implicitly. Role changes are audited.

### `admin_sessions`

Stores a hash of the opaque session ID, not the bearer session secret. Index
`(admin_user_id, expires_at)` and `expires_at`; revoke by setting `revoked_at`. Never log
session IDs. If the selected Laravel session driver does not use this table, the session
store must still support server-side revocation and the equivalent data handling must be
documented before approval.

### `customer_companies`

One legal/customer company is one tenant boundary. The company owns one or more GMS
instances and one shared seat-entitlement account. Store an internal unique company code,
legal/display names, optional billing contact email, status
(`pending_verification`, `active`, `suspended`, `closed`), verification time, creator, and
timestamps. Internal licensing staff verify company identity and control suspension. A
customer Super Admin may read their company's profile but cannot change the legal identity,
verification status, quota, or company status. Closed/suspended tenants remain in history;
do not hard-delete them.

### `company_entitlement_balances`

One locking/projection row per company. `entitled_seats` is the current number of seats
granted by verified purchases or explicit owner grants. `allocated_seats` counts all active
reservations and assigned user licenses. Both must be non-negative and
`allocated_seats <= entitled_seats`. Increment `revision` on every change. This is a fast
projection, not the entitlement source of truth; periodically reconcile it against valid
entitlement-ledger entries and active seat allocations. Lock this row with `SELECT ... FOR
UPDATE` for quota changes and assignments so concurrent requests cannot exceed the quota.

### `customer_admin_principals`, `customer_admin_memberships`, `customer_admin_permissions`

The Laravel service provides a federated/login tenant area for customer company administrators.
`customer_admin_principals` is the federated human identity: identity-provider code, issuer,
provider subject, login email/display name, status and last login. Enforce unique
`(provider_issuer, provider_subject)`; email is display/contact data, not the identity key.
Never store external IdP passwords, ID/access tokens, browser cookies, or session secrets. Use
the Laravel session store's server-side revocation. The selected IdP, MFA assurance and
whether a local-login fallback is allowed remain open decisions.

`customer_admin_memberships` grants that principal access to a company. It stores the
principal/company pair, active/revoked status, whether the person is that company's Super
Admin, whether they are the primary Super Admin, internal staff grantor, and timestamps.
Enforce unique `(customer_admin_principal_id, company_id)`. One principal may belong to more
than one company, and a company may have multiple active Super Admin memberships. At initial
onboarding there is one active Super Admin marked primary; the design supports adding more
without schema changes. Enforce at most one active primary with a generated-column unique index; the onboarding/transfer operation
must ensure the primary is also an active Super Admin. Serialize membership/primary changes
by locking the company row. The transactional service must reject deactivation, revocation,
or demotion of the last active Super Admin. Every tenant read/write is scoped server-side to
the selected active membership. A browser-supplied company ID alone never authorizes access.

`customer_admin_permissions` are per-membership grants for the Laravel licensing portal such as `license.view`,
`license.assign`, `license.release`, `purchase.request`, `payment.proof.upload`, and
`purchase.view`. A customer Super Admin cannot receive internal permissions such as
`quota.grant`, `company.verify`, `payment.verify`, `purchase.approve`, or `payment.refund`.
Only internal license staff may verify tenants and grant/reduce purchased quota. Membership
and permission changes are audited. Super Admin status grants the tenant-admin capabilities
for this portal, but never grants GMS module permissions; those remain in GMS auth and are
enforced by GMS domain APIs. Platform staff establishes the initial verified Super Admin;
an active Super Admin may add another verified identity with recent MFA and an audit event.
SSO deprovisioning and the identity verification process must be agreed before production.

### `company_entitlement_balances`, `entitlement_ledger`, `seat_allocations`

The effective company quota is the sum of valid positive ledger grants and negative reversals
or adjustments. Grant sources are `verified_purchase`, `owner_grant`, and
`owner_adjustment`; negative rows are `reversal` or `owner_adjustment`. Each row records
company, signed integer quantity delta, effective interval, reason, actor, optional purchase
line/payment origin, optional row it reverses, and a globally unique source operation key.
Enforce one purchase grant per purchase-order line and at most one reversal for an original
grant. An owner grant requires an internal admin with `quota.grant`, a reason, a unique
idempotency/source key, and an audit entry. A payment purchase grant requires a verified
payment for the correct order/line, exact expected amount and currency, and a unique source
key. An invoice/request or an uploaded slip does not create a grant.

`seat_allocations` reserves exactly one seat for each user license key issued by a customer
Super Admin or internal operator. Both `reserved` (key issued, not activated) and `assigned`
(activated) consume quota. The company's own Super Admin also consumes one seat. One unique
allocation per license; no-seat or suspended-company errors create no user license or key.
A pending license/key cancelled before activation releases its reservation. An active license
remains allocated until term expiry or explicit revocation. If reassignment is enabled, source
release and target reservation occur in one transaction against the same company balance, so
no extra seat becomes available. Preserve the exact expiry timestamp on the new binding.

### `purchase_orders`, `purchase_order_lines`, `purchase_order_reviews`

Purchase channels are `bank_transfer`, `b2b_request`, and `payment_gateway`. Customer Super
Admins may submit an order request; internal sales/finance staff review and set final
approval. States include `draft`, `submitted`, `awaiting_payment`, `payment_review`,
`approved`, `fulfilled`, `rejected`, `cancelled`, and `refunded`. Store unique order number,
company, customer requester or internal creator, channel, currency, integer minor-unit total,
status, timestamps, and idempotency key. Lines specify the purchased product, requested seat
quantity, integer minor-unit price, currency and any seat-term length. Require positive seat
quantity and non-negative price; line/order currency must match. Never calculate/store money
using floating point.

`purchase_order_reviews` is append-only with reviewer, decision, reason and timestamp. B2B
purchase requests/invoice approval do not grant seats under the default policy. A credit sale
may grant seats only if an owner-approved credit policy exists and an authorized finance
reviewer records the decision and audit. If the request is declined or abandoned, no
entitlement is written.

### `payment_transactions`, `payment_proofs`, `payment_reviews`

Each payment attempt belongs to an order. Methods are `bank_transfer`, `b2b_invoice`, or
`payment_gateway`; statuses include `initiated`, `pending_verification`, `verified`,
`failed`, `rejected`, `refunded`, `chargeback`, and `reversed`. Store amount and currency in
integer minor units. Enforce unique provider transaction IDs and a unique HMAC of normalized
bank code + bank reference to prevent a single transfer being attached to multiple orders.
Payment for a particular line must reconcile to its order/company, currency, amount and
recipient account.

For bank transfer, the customer uploads the slip into quarantine. This creates a
`pending_verification` transaction/proof only. A designated internal finance reviewer must
compare the payment to the actual cleared bank transaction, beneficiary, reference, amount,
currency and order. The reviewer must not be the uploader (when the same principal model
applies) or the person who requested the order. A slip image, customer's confirmation,
submitted B2B request, issued invoice, or customer Super Admin approval never grants quota.
After successful manual verification, the payment, entitlement grant, balance update and
audit event commit atomically.

Payment proof files are not stored in the database. Store only a private opaque storage object
ID, content-fingerprint HMAC, detected MIME type, size, malware-scan state, uploader, review
status and retention dates. Store bytes in encrypted private quarantine/object storage with
no public URL or unrestricted signed URL. Scan file type and malware before reviewers can
view it; authorize each preview/download against company membership and reviewer role, audit
access, enforce upload size/type limits, and never place proof data in logs, analytics or
error messages. Approve retention/deletion timing with finance/privacy owners; deletion must
follow a recorded legal retention policy and retain audit metadata without retaining the
proof bytes longer than required. Backups of the proof store must be encrypted and access
restricted separately from the license database.

`payment_reviews` is append-only and records reviewer, proof, decision
(`verified`, `rejected`, `needs_information`), reconciled amount/currency, reason and time.
Only `verified` with an actual cleared payment may create the corresponding purchase grant.

### `gateway_webhook_events`

Persist one metadata row per provider event before processing. Unique
`(provider_code, provider_event_id)` makes deliveries idempotent. Store event fingerprint,
signature verification result, provider event time, processing status/outcome, related
payment, and receive/process timestamps; never store a raw webhook body, authorization
header, provider secret, or full card/bank data. Verify the provider signature and timestamp,
merchant account, order reference, unique provider transaction ID, amount, and currency before
marking payment verified. Apply monotonic state changes only. A repeated or out-of-order
webhook returns its recorded result and cannot create another grant. Refund/chargeback creates
a reviewed negative entitlement-ledger entry; retain the original purchase grant and audit
history. Reconcile gateway transactions against provider reports.

### `instances`

One record per centrally managed customer GMS environment registered with this licensing service. Customer downstream installations do not register or connect here. Fields: internal UUID, unique
public `instance_id`, required `customer_company_id`, display name, optional CRM/customer
reference, status (`active`, `disabled`), creator and timestamps. Enforce a composite unique
key `(id, customer_company_id)` so a license cannot pair an instance with a different company.
`instance_id` is an identifier, not a secret. A disabled instance cannot lookup, activate,
refresh, allocate seats, or use its credentials. Do not hard-delete an instance once a
credential, order, entitlement, or license has been issued.

### `instance_credentials`

Supports one current API credential plus temporary overlap during rotation. Store a random
credential ID and HMAC/hash of the secret, pepper version, status (`active`, `overlap`,
`revoked`), validity window, creator, last-used timestamp, and revocation time. Never persist
or display the secret again after initial issue. Unique `credential_id`; index
`(instance_id, status, valid_until)`. A credential authenticates only the instance in its FK.

### `licenses`

One immutable binding per `(instance_id, canonical login_email)` for every GMS account, including
customer `Super Admin`. Required: ID, company FK matching the owning instance, instance FK,
canonical login email, status (`pending`, `active`, `suspended`, `revoked`), redacted internal
note, creator, issuing customer-admin membership, optional source transfer event, activation/
suspension/revocation timestamps, and audit times. Enforce unique `(instance_id, login_email)`
after trim/lowercase canonicalization and email validation. In the current GMS schema, login
email maps to `User.username`; never use the internal Better Auth `User.email` column as the
license identity. Renewals update term history on the same binding. `expired` is derived when
the current term's `expires_at <= now()`; an `active` status alone is insufficient.

When `allow_license_reassignment` is false, an active binding cannot be transferred and its
seat remains allocated until term expiry or explicit root revocation. When enabled, transfer
creates a new target license binding and preserves exactly the source's remaining expiry; the
source license/key remain revoked in history. Every active license has one seat allocation.
Customer Super Admin does not bypass seat accounting or create quota.

### `license_terms`

Append-only term history for trial, paid, renewal, and plan changes. `license_type` is
`trial` or `paid`; timestamps are UTC. Enforce unique `(license_id, term_number)` and at most
one current term per license with a generated-column unique index on nullable `current_license_id`.
Enforce `expires_at > starts_at`. Enforce at most one trial term per license with a generated-column unique index on nullable `trial_license_id`, so trial remains consumed after
expiry/revocation. To renew, mark the former term non-current and insert the next term in one
transaction; do not overwrite history. At most one term may be current.

### `activation_keys`

Keep one or more historical key rows for a license, but allow at most one `issued` key per
license using a generated-column unique index on nullable `issued_license_id`. `key_hmac` is HMAC-SHA-256 of the normalized activation
key using an independent pepper held in a secret manager; `pepper_version` identifies which
secret to use for comparisons. Store only a masked prefix/suffix for staff display. Never store
the raw key or reversible ciphertext for later staff retrieval. Key states are `issued`,
`activated`, `revoked`; an issued key activates once for its exact instance and login email.
On pre-activation replacement or active-license reassignment, revoke the old key and insert a
new HMAC in the same transaction. Enforce unique `key_hmac`, index `(license_id, status)`, and
rate-limited constant-time comparisons.

### `activation_key_deliveries`

Append-only delivery attempts link a key to its canonical recipient email, provider message
ID, status (`queued`, `sent`, `delivered`, `failed`, `bounced`), safe provider error code and
timestamps. Never store the key in cleartext, delivery history, logs, provider metadata or
ordinary queue payloads. If asynchronous delivery needs the key after the transaction, store
only an envelope-encrypted transient payload readable by the mailer role; expire/delete it
after success or a bounded failure window. Root and tenant admins can inspect recipient,
masked key ID and delivery/activation history, but cannot retrieve the full key. If delivery
fails, revoke the key and create/email a replacement without extending the license term.

### `platform_security_settings`, `license_transfer_events`

`platform_security_settings` is a singleton/versioned settings row with global
`allow_license_reassignment` (initially false), last actor, reason, revision and timestamp.
Only root may change it, with recent MFA and audit. Disabling prevents new transfers but does
not reverse completed transfers. Each immutable `license_transfer_events` row links the
company, source license/email, target license/email, actor, reason and exact carried-forward
expiry. A transfer revokes the source binding/key and creates a target license with a new key;
it moves the same company seat and does not grant quota or extend term.

### `license_signing_keys`

Stores only public Ed25519 key material, JWT algorithm, `kid`, validity window and lifecycle
metadata (`active`, `overlap`, `retired`, `revoked`). The private key must never appear in
this table, backups, application images, logs, or source control; keep it in external managed
secret/KMS storage accessible only to the signer runtime. Use separate private keys per
environment. Allow multiple public keys during a planned `kid` rotation. Unknown or revoked
`kid` must not produce a token. Any key lifecycle mutation requires an audit event.

### `activation_rate_buckets`

Database-backed limiter state for repeated activation failures, avoiding a new Redis
dependency. `bucket_hash` is an HMAC of the limiter scope (for example instance + canonical login email
or trusted source bucket); do not store a raw IP address or activation key. Enforce a window
and lockout rule (recommended initial policy: 3 failed attempts, then lock the bucket for
1 minute, subject to joint agreement with the GMS activation client). Index `expires_at` for
bounded cleanup. Delete only expired limiter buckets in a periodic bounded cleanup operation;
this is not license or audit data.

### `idempotency_records`

Prevents browser retries from creating duplicate instances, licenses, keys, renewal terms, or
revoke actions. Uniqueness: `(admin_user_id, operation_scope, idempotency_key_hash)`. Store a
request fingerprint and resulting resource ID/outcome code; do not store a serialized response
that contains a one-time activation or instance credential secret. A retry for a completed
secret-issuing operation returns the resource ID and a safe “secret already issued; revoke and
reissue” result, never the secret. Index `expires_at`; purge only after the approved retry
window.

### `audit_events`

Append-only audit history for admin and system actions: actor (admin or system), optional
instance/license FK, action and outcome, required reason for suspend/revoke/renew and
administrative issue actions, request ID, redacted before/after summary, and timestamp.
Never include passwords, MFA secrets, API credentials, activation keys, key hashes, JWTs,
private signing keys, or full request bodies. Index `(occurred_at DESC)`, `(license_id,
occurred_at DESC)`, `(instance_id, occurred_at DESC)`, and `(actor_admin_user_id,
occurred_at DESC)`. App DB role can insert/select according to permission but cannot update
or delete audit rows. Periodic export to separately protected immutable retention is an
operations decision; do not silently purge audit history.

No `token_issuances` table is proposed. Per-request token refresh/issuance can be high
volume; store no JWT and avoid a write for each protected request. Record only security
events such as signing-key lifecycle and license lifecycle changes; use aggregate metrics for
issuance counts.

## 4. Indexes and database-enforced invariants

Required unique indexes and MySQL generated-column equivalents:

- `admin_users(email_normalized)` unique; normalize/trim the staff email in the application and use a case-sensitive collation for the canonical value.
- `admin_roles(code)` and `admin_permissions(code)` unique.
- `(admin_user_id, admin_role_id)` and `(admin_role_id, admin_permission_id)` primary keys.
- `instances(instance_id)` unique.
- `instances(id, customer_company_id)` unique for composite company/instance FK enforcement.
- `customer_companies(company_code)` unique; `customer_companies(status)` for admin filtering.
- `customer_admin_principals(provider_issuer, provider_subject)` unique.
- `customer_admin_memberships(customer_admin_principal_id, company_id)` unique; index
  `(company_id, status)` for tenant scoping.
- MySQL has no partial unique indexes. Add a stored generated nullable column `active_primary_company_id = CASE WHEN status = 'active' AND is_primary = 1 THEN company_id ELSE NULL END` and a unique index on it. Do not add uniqueness to active Super Admin membership per company. The transaction service ensures at least one active Super Admin remains.
- `customer_admin_permissions(customer_admin_membership_id, permission_code)` primary key.
- `company_entitlement_balances(company_id)` primary key; `entitled_seats >= 0`,
  `allocated_seats >= 0`, `allocated_seats <= entitled_seats` checks.
- `instance_credentials(credential_id)` unique and `(instance_id, status, valid_until)`.
- `licenses(instance_id, login_email)` unique using trim/lowercase canonicalization and email validation.
- `licenses(id, customer_company_id)` and `instances(id, customer_company_id)` composite FK
  pair to guarantee the license's company owns its instance.
- `seat_allocations(license_id)` unique; `quantity = 1`; index
  `(company_id, status, allocated_at)`; only `reserved` and `assigned` count against quota.
- `entitlement_ledger` source operation key unique; one purchase grant per order line; one
  reversal per original grant; index `(company_id, valid_from, valid_until)` for effective
  quota and `(purchase_order_line_id)` for idempotent fulfillment.
- `purchase_orders(order_number)` and `(company_id, status, created_at DESC)`; stable
  idempotency key unique in scope.
- `purchase_order_lines(purchase_order_id)`; positive seat quantity; non-negative integer
  minor-unit amount; total currency must match the parent order.
- `payment_transactions(provider_code, provider_transaction_id)` unique when the provider
  reference is present; `bank_reference_hmac` unique when present; index
  `(purchase_order_id, status)`.
- `payment_proofs(content_fingerprint_hmac)` unique across retained evidence to detect
  duplicate slip reuse; index `(payment_transaction_id, status)` and
  `(retention_until)` for controlled cleanup.
- `gateway_webhook_events(provider_code, provider_event_id)` unique; index
  `(payment_transaction_id, processing_status)`.
- `payment_reviews(payment_transaction_id, decided_at DESC)` and
  `purchase_order_reviews(purchase_order_id, decided_at DESC)`.
- `license_terms(license_id, term_number)` unique; enforce one current term with a stored generated nullable `current_license_id = CASE WHEN is_current = 1 THEN license_id ELSE NULL END` and unique index; enforce one trial term with `trial_license_id = CASE WHEN license_type = 'trial' THEN license_id ELSE NULL END` and unique index; enforce `expires_at > starts_at` with a MySQL `CHECK`.
- `activation_keys(key_hmac)` unique; enforce one issued key per license with stored generated nullable `issued_license_id = CASE WHEN status = 'issued' THEN license_id ELSE NULL END` and a unique index.
- `activation_key_deliveries(activation_key_id, queued_at DESC)` and
  `(delivery_status, payload_expires_at)` for delivery retries and bounded ciphertext cleanup.
- `license_transfer_events(source_license_id)` and `license_transfer_events(target_license_id)`
  indexed; unique event/idempotency key for transfer retries.
- `platform_security_settings` contains exactly one row; updates increment `revision` and
  retain actor/reason in the audit log.
- `license_signing_keys(kid)` primary key; lookup by `status` and validity window.
- `audit_events.signing_kid` nullable FK to `license_signing_keys.kid`; set only for key
  lifecycle events. Retain retired/revoked public-key rows so historical audit references do
  not break.
- `idempotency_records` uses separate unique indexes for `(admin_user_id, operation_scope, idempotency_key_hash)` and `(customer_admin_membership_id, operation_scope, idempotency_key_hash)`. MySQL permits multiple `NULL` values in unique indexes; enforce that exactly one actor column is non-null with a `CHECK` constraint.
- Audit query indexes listed above; limiter expiry index for cleanup.

Use InnoDB tables and foreign keys with `RESTRICT` for instance/license/audit history so records cannot be
accidentally removed. Use `CASCADE` only for pure join tables (`admin_user_roles`,
`admin_role_permissions`) when deleting an admin/role is permitted; prefer deactivation over
deletion for any principal that has audit history. Add explicit `CHECK` constraints for
enumerated states and valid date windows.

## 5. Transaction and concurrency rules

1. **Customer Super Admin issues a licensed-user record:** authenticate the federated portal
   principal; resolve an active company membership and `license.assign`; lock the company
   entitlement-balance row and check the instance belongs to that company; validate the
   immutable `(instance_id, canonical_login_email)` binding, available seat quota, trial eligibility and
   dates; insert the central `pending` license, first term, one-seat `reserved` allocation,
   generated key HMAC, idempotency outcome, and audit event; increment the allocated-seat
   projection; commit all records together; then enqueue encrypted email delivery and return the license ID plus masked key ID only. If persistence fails,
   send no email. Do not rely on application-only duplicate checks; unique constraints are final
   arbiter. This transaction ends at central license/key issuance; it does not call GMS auth
   to create a local account and needs no cross-service saga.
2. **Activate:** authenticate the instance; load and lock the matching license/key rows; use
   constant-time HMAC comparison; verify instance, canonical login email, issued status, current term and
   current time; sign the token from the exact locked status/term snapshot; update key and
   license states and insert audit event in the transaction; commit only when signing
   succeeds. On a repeated matching activation, return a newly signed current token without
   reactivating the key. Concurrent attempts must have one state transition and no duplicate
   activation.
3. **Renew/change plan:** lock the license; validate authorized reason and lifecycle; close
   the current term and insert the next term; update any denormalized values only if used;
   append audit; commit atomically. Do not alter instance or canonical login email.
4. **Suspend/revoke:** lock license, change state, append audit, commit. Token generation on
   subsequent refresh/check reflects the denial state. Never keep an older active result as a
   positive answer to explicit denial.
5. **Rotate instance credential:** insert replacement credential as `overlap`; audit it;
   verify the overlap deadline; then revoke the previous credential in a separate explicit
   step/audit event. Only the new raw secret is displayed once.
6. **Rotate signing key:** publish/register the new public key and signer secret with an
   overlap period; sign with the selected active `kid`; retain old public key until all old
   tokens are outside acceptance window; audit each transition. Emergency revocation disables
   the compromised `kid` immediately and fails verification closed.
7. **Audit failure:** any administrative or activation mutation that requires an audit event
   rolls back if audit insertion fails. Never commit a lifecycle change with no corresponding
   audit record.
8. **Idempotency:** lock/check the idempotency row within the mutation transaction. Same key
   + same request fingerprint returns the same resource/outcome; same key + different
   fingerprint returns `409 IDEMPOTENCY_KEY_REUSED`. Secret-bearing outputs are never replayed.
9. **Customer tenant-portal issue/assign:** validate the federated customer-admin principal,
   active membership and `license.assign`; verify company ownership of the selected instance;
   lock the company balance row; reject if `allocated_seats >= entitled_seats`; insert the
   central `pending` license, one-seat `reserved` allocation, key HMAC, idempotency outcome and
   audit event; increment `allocated_seats` and `revision`; commit together, then enqueue encrypted email delivery and return only the masked key ID. Concurrent requests serialize on the balance row. This is the complete portal
   operation. Later GMS auth/CRM provisioning may create a local account after seeing the
   `pending` central license; no success callback or cross-service saga is required.
10. **Invite/revoke customer Super Admin or transfer primary:** authenticate an active Super
    Admin membership with recent MFA; lock the company row and the affected membership rows;
    verify the invited principal's trusted identity and company association; ensure the result
    retains at least one active Super Admin and exactly one active primary; update memberships
    and primary flags atomically; insert append-only audit events and commit. Reject a removal,
    revocation, or demotion that would remove the final active Super Admin. Never allow the
    tenant caller to set another company ID as the authorization scope.
11. **Grant purchased quota:** verify company, order line, fully reconciled amount/currency,
    payment or authorized credit decision; lock company balance; verify the entitlement
    source has not already been fulfilled; insert one immutable grant-ledger row; update
    `entitled_seats` and `revision`; insert audit event; commit atomically. Reject if the
    entitlement source key, provider transaction, webhook event or order-line grant already
    exists.
12. **Manual bank-transfer verification:** accept slip into private quarantine and create a
    pending proof/payment state only. A designated finance reviewer compares the bank's
    actual cleared transaction to order amount, currency, recipient and unique bank reference;
    reviewer cannot be the proof uploader. Only a successful review transaction may mark the
    payment verified and invoke quota grant. A slip image alone never grants entitlement.
13. **Gateway webhook:** receive into a bounded endpoint; verify signature and timestamp
    before trusting provider event ID; persist a sanitized rejected-security event for invalid
    signatures without reserving the provider idempotency key. For a valid event, insert under
    the unique provider/event ID, lock event, payment, order, and company balance; verify
    transaction/order/amount/currency/merchant; apply one monotonic payment transition and one
    entitlement grant; store outcome and audit; commit. On duplicate callback, return the
    recorded outcome without repeating state changes. Invalid signatures never link to a
    payment or grant seats.
14. **B2B request/invoice:** request creation and invoice issuance change order state only;
    they do not write an entitlement grant. Under the default rule, cleared funds are required.
    If owner approves credit terms later, require an internal finance approver distinct from
    requester and a specific audited credit decision before granting seats.
15. **Quota reduction/refund/chargeback:** append a negative adjustment/reversal row; never
    edit a prior grant. Lock company balance and refuse a reduction that would make effective
    entitlement less than allocated seats. For a refund/chargeback after seats were assigned,
    freeze new allocations and require an operator decision to revoke/release affected seats;
    do not silently invalidate existing users or set a negative balance.

The customer-facing license service uses one bounded MySQL-compatible (Hostinger MariaDB where applicable) connection pool shared only
within the central application. Pool size, transaction timeout, request concurrency and
connection limits must be selected from measured API traffic; no central-host RAM/CPU budget
is specified here, so the receiving team must submit its own capacity estimate. Keep lock
duration short, paginate admin queries, and never hold database transactions open while
waiting on unbounded network calls.

## 6. Migration, backfill, rollback and retention

### Initial schema rollout

1. In the intended Hostinger account, use phpMyAdmin to run `SELECT VERSION(), @@version_comment;` and `SHOW ENGINES;`; record the result and confirm InnoDB is available/default. Web/Cloud plans currently use MariaDB; a VPS may differ. Confirm canonical login email collation/canonicalization, secret manager, and capacity before finalizing DDL.
2. Apply additive migrations in dependency order: admin/RBAC, instances/credentials,
   licenses/terms/activation keys, signing public metadata, idempotency/rate buckets, audit
   indexes/constraints. Use expand-then-enforce for any constraint that may encounter legacy
   data.
3. Keep public licensing API disabled until the schema, signing key, instance credentials,
   admin MFA, rate limits, backup, and restore procedure are ready.
4. Seed only non-secret role/permission codes. Bootstrap the first platform admin and each
   company's first verified Super Admin membership through an audited command or approved
   SSO provisioning; mark the initial company membership primary. Never seed a default
   password or key.
5. Validate constraints and indexes on staging with concurrent duplicate issue/activation
   attempts before enabling customer traffic.

### Backfill/import

No pre-existing central license database is assumed. Do not import mock records or copy
customer-local tokens as licenses. If a separate approved source of license records later
exists, prepare a row mapping for instance ID + canonical login email, trial history, current
term/status, and contact email; run a dry-run report, resolve duplicates, encrypt transfer,
record counts/checksums, and retain a rollback snapshot. If source activation keys exist in
plaintext, calculate their HMAC in a controlled one-time environment, transmit no raw keys to
logs or fixtures, then securely discard plaintext copies after reconciliation. The import
must preserve immutable identity and must not infer login-email mappings without an
owner-confirmed mapping.

### Rollback

- Before any real license is issued, an unsuccessful deployment can disable API routes and
  roll back application code while retaining the additive schema for a forward fix.
- After any real license/key/token has been issued, do not drop, truncate, or restore over
  license, activation-key, credential, or audit state as a routine code rollback. Disable
  issuance/activation endpoints, preserve data and audit history, and roll forward a fix.
- If the central service is unavailable, customer GMS applies its defined fixed outage grace
  only for transient timeout/5xx and only until the earliest grace/token/license expiry. An
  explicit denial, 429, bad signature, or identity mismatch fails closed. This behavior is
  independent of database rollback.
- Any destructive data repair requires an approved maintenance plan, verified backup restore,
  signed record counts, and a recovery decision by the service owner.

### Retention

- Retain license identity and lifecycle history for as long as needed to enforce no-transfer
  and trial-once rules; do not hard-delete issued/revoked licenses.
- Retain audit events under an owner-approved legal/security schedule; application roles
  cannot edit/delete them.
- Expire idempotency rows after the chosen safe retry window and activation rate buckets after
  their lockout/retention window, using bounded cleanup batches.
- Retain revoked credential/key hashes and non-secret identifiers sufficiently to prevent
  reuse and investigate abuse; never retain raw secrets.

## 7. Owner-confirmed requirements and remaining decisions

Owner-confirmed product rules: Laravel 13; canonical GMS login email as the license identity
(mapped to current `User.username`); company-wide seat pool across centrally managed
instances; downstream customer installations excluded from central licensing; multiple
license-portal Super Admins supported; account-first and license-first provisioning; email key
delivery with root visibility limited to masked key ID and delivery/status history; and a root-
controlled reassignment switch that preserves the exact remaining term and same seat while
revoking the source binding/key and issuing a new key.

Remaining decisions for design approval and implementation:

- Confirm the exact MariaDB/MySQL-compatible engine, version and plan available in the target Hostinger account (or separately configured Hostinger VPS), along with managed database configuration.
- Confirm customer portal identity federation, MFA assurance, invitation identity proof,
  revocation/recovery, and session behavior.
- Confirm internal staff authentication and customer Super Admin federation providers,
  allowed MFA assurance, identity verification for invitations, and account-recovery policy. The
  customer tenant area is proposed as federated login; no customer password is stored here.
- Confirm generated activation-key encoding/length against the current GMS activation input
  validator while preserving at least 128 bits of entropy.
- Confirm trial duration, eligibility if a user was previously licensed, allowed renewals,
  and whether a paid term can follow a trial on the same immutable license.
- Confirm whether failed-activation throttling uses 3 attempts / 1 minute and how its
  persistent bucket is scoped and cleaned.
- Confirm signing-key and activation-key pepper storage provider, key rotation overlap,
  emergency revocation, and recovery custody.
- Confirm purchase grant expiry, term renewal, seat release after user disable/revoke/expiry, and handling of refunds/chargebacks when seats are already in use. The seat pool scope is confirmed company-wide for centrally managed instances.
- Confirm payment-provider list, bank-account verification procedure, slip and audit retention,
  proof-storage provider/region, allowed proof formats/size and whether customer-uploaded
  proofs may be deleted after financial retention ends.
- Confirm database backup retention, audit retention, data residency, capacity, RPO/RTO and
  service availability targets.
- Confirm final OpenAPI values for issuer/audience, key IDs, error envelope and migration behavior for deployed GMS clients.

## 8. Hostinger database compatibility sources

The owner provided phpMyAdmin output from the target Hostinger account: `SELECT VERSION(), @@version_comment;` returned `11.8.9-MariaDB-log` / `MariaDB Server`, and `SHOW ENGINES;` showed InnoDB as `DEFAULT` with transactions, row-level locking, foreign keys, and savepoints. This establishes the current target as MariaDB 11.8.9 using InnoDB. Re-run these read-only queries on the deployment database before migrations; Hostinger VPS may use a different installation.

- [Hostinger: Which database management system is used](https://www.hostinger.com/support/1583226-which-database-management-system-is-used-at-hostinger/)
- [Hostinger: Supported databases and storage engines](https://www.hostinger.com/support/which-databases-and-data-tools-are-supported-at-hostinger/)
- [Hostinger: Check database version in phpMyAdmin](https://www.hostinger.com/support/how-to-check-your-database-version-in-phpmyadmin-at-hostinger/)
- [Laravel 13: Supported database versions](https://laravel.com/docs/13.x/database)
- [MariaDB: Generated columns and indexes](https://mariadb.com/docs/server/reference/sql-statements/data-definition/create/generated-columns)

## 9. Review and acceptance

Laravel 13 documents first-party MariaDB support from 10.3+, so the observed MariaDB 11.8.9 meets that documented database-version floor. Confirm this again when the receiving team pins Laravel and the Hostinger deployment image.

Owner approval of this database design covers the entity boundaries, multi-admin membership
and primary-admin constraints, proposed InnoDB/MySQL-compatible constraints, key-handling approach,
transaction rules, migration/backfill/rollback behavior,
and the open decisions explicitly resolved by that approval. This file remains Proposed until
the owner records approval. The database schema and migrations must not be implemented before
approval of this exact revision. The diagram is editable Mermaid and the field definitions
above are the authoritative detail if a Mermaid renderer omits a nullable or generated-column uniqueness
constraint.
