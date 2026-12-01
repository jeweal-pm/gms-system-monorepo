# UAT Auth database identity mismatch

- Status: resolved
- Category: integration-blocker
- Owner: devops
- Source: `uat`, `81e3a44`
- Selected scope: user requested UAT deployment; latest P1000 log supplied for diagnosis.
- Acceptance: Auth migrations succeed, approved DB roles are provisioned, deployment and public HTTPS smoke check pass.

## Confirmed evidence

Read-only SSH diagnostics after Actions run `46702171276` confirmed:

- Auth's container DATABASE_URL equals the current Compose runtime URL.
- Auth attempts database user `gms_user`.
- PostgreSQL logs explicitly say `Role "gms_user" does not exist`.
- Configured existing owner is `gms_uat_db`; TCP authentication with the current runtime owner password succeeds.
- Auth migrations remain blocked. App DB role DDL has not run.
- No credentials or password hashes were retained in this record.

## Shared correction history

The prior missing-role/missing-auth-schema work and credential corrections are retained;
this finding does not reset the retry budget. No further code correction or deployment
was attempted after the latest read-only diagnosis.

| Revision | Hypothesis/change | Result |
|---|---|---|
| `4e2873f` | Provision service DB roles | Transaction rolled back because auth views were absent |
| `73b6223` | Synchronize existing owner password and start Auth | Owner sync succeeded; Auth P1000 remained |
| `81e3a44` | Refresh runtime Auth URL and owner password from current secrets | Runtime URL matches container; Auth P1000 remained |

Stop: configuration prerequisite. The configured Auth identity does not exist; the earlier
assumption that Auth used the configured PostgreSQL owner was false.

## Required configuration

For the existing owner-based Auth migration setup, set GitHub Secret AUTH_DATABASE_URL to:

`postgresql://gms_uat_db:<URL-encoded POSTGRES_PASSWORD>@postgres:5432/gms_system?schema=auth`

Use the actual POSTGRES_PASSWORD secret, encoding URI-reserved characters. Do not paste
the placeholder or a GitHub expression into the secret. This uses the already configured
owner; it does not create a new superuser or alter application module permissions.

After configuration is corrected, re-run bootstrap-db-roles and then deploy; both outcomes
remain unverified. A dedicated Auth migrator/runtime role is a separate design decision.

## Configuration correction and verification

The user confirmed both database secrets were corrected. Run `46704329346` successfully
applied Auth migrations and provisioned the documented service DB roles. This resolves
the database identity prerequisite without another source correction.

Read-only startup diagnostics then found LICENSE_PUBLIC_KEYS_JSON contained JWKS rather
than the application's required kid-to-base64-SPKI map, and LICENSE_API_URL omitted its
HTTPS scheme. The repository public variables were updated by converting the already
configured Ed25519 public key (same kid/key material) and setting the URL to
`https://license.gms-stone.com`. No private key was created or changed.

Deployment run `46704465203` passed CI/image publication. Its first deployment failed
on a stored failed Master migration; its second attempt deployed all services and
Inventory migrations, but its public smoke check returned 522.

Master's first migration failed at CREATE SCHEMA IF NOT EXISTS with PostgreSQL 42501.
Read-only checks showed no customer tables/address_type from that migration existed.
The failed migration was marked rolled back, all 47 Master migrations were applied
with temporary database CREATE permission for gms_partner, and CREATE was revoked in
a finally block. A final has_database_privilege check returned false. The initial
pnpm invocation could not start Corepack in the read-only image; the verified retry
used its installed Prisma binary directly and completed.

The remaining ingress failure was caused by Nginx joining only internal Docker
networks: HostConfig contained bindings, but NetworkSettings had no published ports.
Added public-ingress, joined only by Nginx; existing service and DB networks remain
internal. Applied the exact Compose change over SSH and recreated only Nginx with
--no-deps --no-build --pull never. Effective Compose validation passed. Host ports
80/443 are now published; no database/API host ports are published.

Final checks: origin HTTPS HTTP 200; public https://uat.gms-stone.com/ HTTP 200.
All six long-running containers are up. No authenticated browser login was tested.
The Actions run retains its historical failure; final network repair and smoke checks
were performed over SSH/local curl, not through a successful final Actions job.
