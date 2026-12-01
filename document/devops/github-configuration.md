# GitHub Actions setup

Prepared: 2026-10-11. The user will configure GitHub settings. No remote variable/secret was
created by this task. CI works without custom credentials; publication is deliberately gated.

## Variables and secrets

Open repository **Settings -> Secrets and variables -> Actions**. Create non-sensitive
configuration under Variables; actual credentials under Secrets, never committed YAML.
[GitHub variable documentation](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-variables).

| Name | Kind / scope | Required when | Value / default | Notes |
|---|---|---|---|---|
| ENABLE_IMAGE_PUBLISH | Repository variable | UAT deploy operation | Set exactly true; unset means disabled | Preflight validates this before image publication |
| UAT_DEPLOYMENT_ENABLED | Repository variable | UAT deploy operation | Set exactly true; unset means disabled | Preflight reads this alongside ENABLE_IMAGE_PUBLISH; workflow itself restricts dispatch/source to `uat` |
| IMAGE_NAMESPACE | Repository or container-publish environment variable | Optional | Defaults to github.repository, lowercased; example your-owner/f1-system | Must be owner/project; token must have access to resulting GHCR packages |
| GITHUB_TOKEN | Automatic GitHub job token | Explicit publication | Created by GitHub; no manual secret required | Only publish jobs request packages:write; CI/build-only have contents:read |

These are the active pipeline inputs. No placeholder token/password is embedded and no
PAT, SSH key, production database URL, auth secret or SMTP credential is needed for CI.
Exception, by design (2026-10-14, BE-CUS-012): the CI Compose-validation step sets
`PARTNER_SERVICE_TOKEN=ci-compose-config-validation-only-not-a-secret` in that step's env,
because docker-compose.yml fails fast (`:?`) without it. It is a fixed non-secret literal
used only for `docker compose config --quiet`; nothing starts with it, it is not a GitHub
Secret and must never be reused as a runtime token. No repository setting is needed.
Custom target/registry changes must update this ledger and workflow rather than silently
accept a new credential path.

## Environment and permissions

Create **Settings -> Environments -> container-publish** before enabling publication.
Configure appropriate branch restrictions and required reviewer protection where the
repository plan supports it. A name alone is not a protection rule. Keep package access
limited to this repository and the intended namespace; do not make images public merely
to avoid authentication. GHCR can use scoped GITHUB_TOKEN from Actions.
[GHCR authentication/access](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry),
[environment protection](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

Allow the pinned actions under repository/organisation policy. Publishing requests
packages:write only in its job; organisation/package policy can still reject the push.
Checkout does not persist Git credentials. External PR CI gets no deployment/package-write
secrets. No pull_request_target workflow exists and there is no production deploy job.
Publication preflight also allows only refs/heads/dev or refs/heads/master; other branches
and tags can build without publication but cannot publish through this baseline. This gate
does not create GitHub environment reviewers/protection: configure those settings before
enabling the publication variable. Future branch-policy changes update both code and docs.

## Existing image workflow

1. GitHub workflow_dispatch requires the workflow to exist on the default branch (`master`)
   before manual discovery/execution. This UAT workflow is intended to run with workflow ref
   `uat`; select `source_ref=uat` to use the UAT-integrated application revision. Pushing it
   to `uat` alone does not make the manual workflow button available until the workflow is
   also present on `master`.
   [workflow_dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch).
2. CI runs on dev/master pushes, pull requests, and pushes to `feat/license-indegration`
   (the branch-scoped start trigger); it also supports manual and reusable calls. It uses
   Node from .nvmrc and pnpm from packageManager, frozen install, lint/build/typecheck,
   the four current workspace Vitest scripts (frontend, auth, api-master, inventory), and
   quiet Compose syntax checks. Build precedes typecheck because clean Next/Prisma
   generated types must exist. `PARTNER_LIVE_TESTS=0` excludes opt-in live DB integration
   tests; no E2E or remote workflow execution is claimed before the push completes.
3. In Actions choose **Service images -> Run workflow**, select the trusted source branch,
   and leave publish=false to build without registry login/push. Reusable CI must pass first.
4. To publish, configure ENABLE_IMAGE_PUBLISH and environment/package access first, then
   explicitly select publish=true. A requested publish with the flag absent fails preflight.
5. Record all four service results (frontend, auth, api-master, inventory) and each
   published digest from job summaries. Partial matrix success is not a releasable service
   set. Deployments should consume recorded digests; source-SHA tags are traceable labels,
   not immutable storage guarantees.

This baseline builds linux/amd64 with max-parallel=1 and finite job timeouts. It does not
verify production CPU architecture, runtime security, startup, migrations, connectivity or
capacity. Before deployment infra confirms platform/config and appropriate runtime checks.

## GitHub readiness checked 2026-12-01

Read-only repository settings check: the default branch is `master`. The deployment
workflow is integrated into `uat`; GitHub may require the workflow file to also exist on
the default branch before it appears in the Actions UI. Run it from branch `uat` so the
preflight and source remain on UAT. The UAT deploy workflow uses repository variables and
repository secrets directly and does not require a GitHub Environment. Its preflight
requires both `ENABLE_IMAGE_PUBLISH=true` and `UAT_DEPLOYMENT_ENABLED=true`; dispatch and
source are restricted to `uat`. The `container-publish` environment remains relevant only
to `service-images.yml`. Confirm package access before publishing and keep UAT configuration
separate from production.

## Production Nginx runtime inputs

The production Compose ingress reads these non-secret host settings from the VPS `.env` file.
The UAT workflow's `bootstrap-tls` operation provisions the Let's Encrypt certificate and
automatic renewal on the VPS.

| Name | Kind / scope | Required when | Value | Notes |
|---|---|---|---|---|
| GMS_PUBLIC_HOST | Host environment variable | Starting base production Compose | Actual public DNS hostname, without scheme | Used for TLS virtual host, HTTP-to-HTTPS redirect, `AUTH_BASE_URL`, and `FRONTEND_URL`; DNS must point to the VPS |
| GMS_TLS_HOST_PATH | Host environment variable | Starting production Nginx | Directory containing `fullchain.pem` and `privkey.pem`; defaults to `/srv/gms/tls` | Read-only mount; `bootstrap-tls` installs files with group 101 and mode 0640 |
| GMS_ACME_WEBROOT_HOST_PATH | Host environment variable | Starting production Nginx | ACME HTTP-01 webroot; defaults to `/srv/gms/acme-webroot` | Read-only Nginx mount; a host ACME client may write challenge files here |

## UAT deployment workflow (branch `uat`)

`.github/workflows/deploy-uat.yml` has five manual operations. It is intended to live and run
from branch `uat`, and only accepts `source_ref=uat`. GitHub also requires the workflow file
to exist on default branch (`master`) before the manual dispatch control appears. Once that
copy exists, select workflow branch `uat`; the selected commit is pinned through CI, image
build, and deployment.

1. `diagnose-host` performs read-only SSH checks of UFW, listening ports, Docker published
   ports, and host firewall rules. It does not change the VPS or start containers.
2. `bootstrap-postgres` uploads the production Compose file, a short-lived bootstrap env,
   and a setup helper, then starts **only** `postgres`. If Docker Engine or the Compose plugin
   is missing, the helper installs them from Docker's signed Ubuntu/Debian apt repository; it
   refuses unsupported operating systems or conflicting Docker packages. It does not run
   migrations, create roles, or start app containers, and uses no DB connection URLs. SSH
   must log in as root.
3. `bootstrap-db-roles` is a separate, explicit database-owner operation. It accepts only the
   documented `gms_*` usernames and URL schemas, extracts their passwords only into a
   short-lived SSH bundle, and runs the existing reviewed Master/Inventory role SQL plus the
   partner schema-owner bootstrap in one transaction. Before changing anything it aborts if
   any target role or application schema already exists. It also synchronizes the existing
   `POSTGRES_USER` password to `POSTGRES_PASSWORD` (Docker initialization variables do not
   rotate passwords on an existing volume), then starts Auth alone so migrations create the
   auth views before reader grants. It does not alter existing application roles or their
   permissions. No role password or URL is printed to the Actions log; transient files are
   removed on exit.
4. `bootstrap-tls` installs Certbot on the Ubuntu/Debian VPS, serves the HTTP-01 challenge
   temporarily on port 80, installs the certificate under `/srv/gms/tls`, and enables the
   Certbot renewal timer. A deploy hook copies renewed files with Nginx-readable permissions
   and reloads the running GMS Nginx container. It keeps Cloudflare Proxy enabled; issuance
   succeeds only if the HTTP-01 request reaches the VPS. No email is registered, so renewal
   depends on the enabled timer and there are no expiry notices by email.
5. `deploy` runs the reusable CI workflow, builds all four app images, pushes to GHCR using
   the job-scoped `GITHUB_TOKEN`, and deploys by immutable digest over SSH. It never sends
   runtime credentials to image builds. No separate `GHCR_PULL_TOKEN` is required when the
   GHCR packages grant this repository's Actions token read access.

For the current first UAT setup, the initial deploy started Auth and applied its schema but
stopped because `gms_partner` did not exist. It also showed that the persisted PostgreSQL
owner password predates the current secret, so Auth could not connect and its schema was not
created. A later diagnostic confirmed that the VPS runtime `.env` also retained an older
`AUTH_DATABASE_URL`. Run `bootstrap-db-roles` after the first deploy has uploaded the image and
runtime Compose files; it synchronizes the owner password, updates only `AUTH_DATABASE_URL`
and `POSTGRES_PASSWORD` in `/srv/gms/app/.env` from the current GitHub Secrets, starts Auth
migrations, and creates the roles. Then rerun `deploy`. The operation is guarded by SQL checks
and runs application role DDL in one transaction, so a guard failure rolls back those role
changes. If a target role or application schema already exists, inspect it manually; the
operation does not modify existing application roles or their permissions.

### UAT variables

Create these as repository variables unless a row says `uat` environment. `DEPLOY_PORT`
defaults to 22; `POSTGRES_DB` defaults to `gms_system`.

| Name | Scope | Value / purpose |
|---|---|---|
| DEPLOY_HOST | Repository variable | VPS address or hostname |
| DEPLOY_PORT | Repository variable | SSH port; optional, defaults to `22` |
| DEPLOY_USER | Repository variable | SSH login must be `root` (the workflow checks UID 0 for Compose and secret-file ownership) |
| DEPLOY_PATH | Repository variable | `/srv/gms/app` |
| DEPLOY_KNOWN_HOSTS | Repository variable | Public SSH host-key line for this host/port, checked against the fingerprint confirmed by the owner; never use `ssh-keyscan` output without that comparison |
| GMS_PUBLIC_HOST | Repository variable | `uat.gms-stone.com` |
| IMAGE_NAMESPACE | Repository variable | Optional GHCR owner/project namespace, lowercased; defaults to `github.repository` |
| ENABLE_IMAGE_PUBLISH | Repository variable | Must be exactly `true` to build and publish images |
| POSTGRES_DB | Repository variable | Optional; defaults to `gms_system` |
| LICENSE_MODE | Repository variable | `remote` |
| LICENSE_API_URL, LICENSE_INSTANCE_ID, LICENSE_JWT_ISSUER, LICENSE_JWT_AUDIENCE, LICENSE_PUBLIC_KEYS_JSON | Repository variables | Values supplied by the license service; public keys JSON must be one line |
| UAT_DEPLOYMENT_ENABLED | Repository variable | Must be exactly `true` to allow the UAT deploy operation; unset or another value blocks it |

### UAT secrets

Keep these as repository secrets because the preflight job checks them before any image
publication or deployment step. Do not put values in Compose YAML, workflow logs, or image
build arguments.

| Name | Used for |
|---|---|
| DEPLOY_SSH_PRIVATE_KEY | SSH access to the VPS |
| POSTGRES_USER, POSTGRES_PASSWORD | Initial PostgreSQL container owner during the first bootstrap |
| AUTH_DATABASE_URL, AUTH_SECRET, CRM_API_KEY | Auth database and service runtime; keep the existing AUTH_SECRET stable because login identity hashes depend on it |
| LICENSE_INSTANCE_API_KEY | Remote license API |
| AUTH_ACCESS_JWT_KEYS | Auth access-token signing keys |
| PARTNER_SERVICE_TOKEN | Master/partner internal API authentication |
| PARTNER_CONTAINER_DATABASE_URL | Master partner-schema access |
| MASTER_AUTHZ_DATABASE_URL | Master read-only auth authorization view |
| INVENTORY_DATABASE_URL, INVENTORY_MIGRATE_DATABASE_URL | Inventory app and one-off migration roles |
| INVENTORY_AUTHZ_DATABASE_URL | Inventory read-only auth authorization view |
| MASTER_AUTH_SERVICE_TOKEN | Auth ↔ master private endpoint |
| INVENTORY_MASTER_SERVICE_TOKEN | Inventory → master private API |
| INVENTORY_AUTH_SERVICE_TOKEN | Inventory → auth private endpoint |
| MASTER_INVENTORY_SERVICE_TOKEN | Master → inventory private API |

The five database URLs asked about are application-role connection strings, not credentials
PostgreSQL creates from their names. Do not set them before the database exists. After the
first bootstrap, provision the agreed roles, construct the URLs using host `postgres` and
database `gms_system`, and then add those five values as secrets. Keep schema query parameters
consistent with the reviewed roles (`partner`, `inventory`, or `auth`). Do not reuse the
PostgreSQL owner credentials for application services.

### Host prerequisites before deploy

The current UAT host was previously observed as a fresh Ubuntu server. The bootstrap operation
installs Docker Engine and the Compose plugin from Docker's official apt repository if absent
([Ubuntu instructions](https://docs.docker.com/engine/install/ubuntu/),
[Debian instructions](https://docs.docker.com/engine/install/debian/)). Make DNS
`uat.gms-stone.com` point to it; allow inbound TCP 80/443 and
the configured SSH port; provision readable `/srv/gms/tls/fullchain.pem` and
`/srv/gms/tls/privkey.pem`. The workflow does not change firewall rules, request/renew
certificates, or change GitHub settings. It preserves Compose volumes
and does not run `down -v`, prune, or remove existing application data.

Set repository variable `UAT_DEPLOYMENT_ENABLED=true` to allow UAT deployments; set it to
`false` or remove it to stop them. Also grant the repository's Actions token access to the
private GHCR packages. The workflow does not create or modify GitHub settings.

## Verified action pins

Resolved upstream release commits through the official repositories on 2026-10-11;
recheck releases/advisories before changing a pin. The workflows use full commit SHAs.
[GitHub action pinning/security](https://docs.github.com/en/actions/reference/security/secure-use).

| Action | Version | Commit |
|---|---|---|
| actions/checkout | v7.0.1 | 3d3c42e5aac5ba805825da76410c181273ba90b1 |
| actions/setup-node | v7.1.0 | 949feb2413d6458794dcd2491c4babbbce0c15c1 |
| pnpm/action-setup | v6.1.0 | ea17c68df8912ef543352723c149a84f56e3d413 |
| docker/setup-buildx-action | v4.4.1 | f87e5991a6d7451dcb8d9637bfbc97413f497069 |
| docker/login-action | v4.6.0 | dbcb813823bdd20940b903addbd779551569679f |
| docker/build-push-action | v7.4.0 | c3c9e263c25d99ce0380d002d59b67737d91b0dc |

Sources: [Node/cache action](https://github.com/actions/setup-node),
[pnpm manifest setup](https://github.com/pnpm/action-setup),
[Docker build action](https://github.com/docker/build-push-action),
[Docker GHCR guidance](https://docs.docker.com/build/ci/github-actions/push-multi-registries/).

[action-pins.json](action-pins.json) records the exact pinned official manifests, hashes
and runtime metadata used to validate workflow input keys during this setup.
