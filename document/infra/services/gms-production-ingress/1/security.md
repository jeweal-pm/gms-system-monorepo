# GMS production Nginx ingress / revision 1

- **Status:** Compose/config implementation prepared from the accepted ingress decision in ADR-0025 and direct owner request (2026-12-01). Not deployed; production DNS, certificate provision/renewal, host firewall, and external checks remain unverified.
- **Scope:** Add an unprivileged Nginx ingress to `docker-compose.yml`; make it the only public application service; keep existing same-origin routes and domain APIs; preserve local Compose behavior in the dev overrides.
- **Research checked:** 2026-12-01; review by 2027-03-01, or sooner after an Nginx advisory, image/host/Compose change, or route/TLS contract change.
- **Design:** ADR-0025 decision 1 (Nginx alone publishes 80/443 and routes auth/master/inventory paths, other paths to Next); ADR-0026 forwarded-header trust; ADR-0049 SSE; ADR-0052 inventory route; GMS target infra bundle revisions 1–2 (research precedent, not production evidence).

## Exact config revision

SHA-256 at this review: `docker-compose.yml` `cc108d934083b7c62e40bb9358fef989a74939d23744e54d7fa92614f35e54d1`; `docker-compose.dev.yml` `1f3af7d3009b667c3f6bb6b5250e3a7d7ef33b5ba413fc2b72831ba976617812`; `docker-compose.gms.dev.yml` `432d39434724010fa6fff0de723a3e32f740ca833710447237b297387291b4e2`; `docker/nginx/gms-prod.conf.template` `d53961b4526172f5707165b898304414ff73f84766cf81644544273609cf9c2d`; `docker/nginx/validate-gms-host.sh` `6fc0c64eaa1085254e73562021eb3c109ac55936b8d2a684f669e74c11dd87a9`; `.github/workflows/ci.yml` `322bd5fb0f9a3ab2a700ef4a51ee1292a1ceda00783cfd197a79f247dce29117`; `.env.example` `3d28029589de1703f09d2e0354c40bbfba915bdd999ed6bbeb8b39ae033dae20`.

## Image and container controls

The production and local GMS-preview Nginx services use the official NGINX unprivileged image `nginx/nginx-unprivileged:1.30.8-alpine3.24`, pinned to Docker Hub multi-platform index `sha256:00dd7b9d89a7683b2681184cbaa9535aa98d93d3a138ddd9ad323a16f000e35c`. The index was resolved with `docker buildx imagetools inspect`. NGINX's current stable advisory page marks 1.30.7+ fixed for the listed recent HTTP/2, TLS request-body, alias/rewrite and related issues; 1.30.8 is above that floor. This is version-selection research, not a scan of every Alpine package or runtime proof. The upstream unprivileged image uses non-root UID 101, port 8080 by default, and `/tmp` for its PID/temp paths. Its official entrypoint envsubst mechanism writes templates to `/etc/nginx/conf.d`; Compose provides that path as a bounded tmpfs while keeping the rest of the root filesystem read-only.

Nginx uses `init: true`, drops all Linux capabilities, sets `no-new-privileges`, has bounded `/tmp` and generated-config tmpfs, bounded logs, 0.10 CPU / 64 MiB / 64 PIDs, and receives `SIGQUIT` with a 130-second stop grace for stream draining. Its read-only mounts are the versioned config template, TLS files, and ACME webroot. It has no Docker socket, database credentials, DB network, or writable application storage.

## Network and routes

Only Nginx publishes host TCP 80 and 443 (`8080` and `8443` inside the unprivileged container). PostgreSQL 5432, Auth 3101, and Frontend 3000 are no longer published by the production base file. `api-master` and `backend-api-inventory` remain unpublished. The host firewall still needs verification; allow only the intended public web ports and authorized SSH access.

PostgreSQL is attached only to internal `auth-db`, `partner-db`, and `inventory-db` networks. Auth uses `auth-db` and the narrow web/internal networks, plus the default egress network for remote license verification. Master, inventory, frontend, and Nginx share only the internal networks needed for app traffic. Nginx is not attached to any DB network. The plain dev override restores host-tool ports on loopback; the GMS dev overlay replaces the production Nginx settings with the existing localhost-only HTTP preview.

The production template preserves the existing GMS route map: `/api/auth/` to Auth, `/api/master/` and master photo routes to `api-master`, `/api/inventory/` to Inventory, and remaining page/static routes to Frontend. It denies `/internal/` and `/_storage/`, bounds login attempts, limits upload bodies, and disables proxy buffering/cache for both SSE streams. HTTP serves the ACME webroot and redirects the configured public host to HTTPS; unknown hosts are rejected. TLS uses TLS 1.2/1.3 and a host-mounted certificate. `X-Forwarded-For` is replaced with Nginx's observed client address rather than trusting an incoming value.

## Host prerequisites and certificate lifecycle

Set `GMS_PUBLIC_HOST` to the actual DNS hostname. DNS must resolve to this server. UAT operation `bootstrap-tls` uses Certbot's HTTP-01 webroot flow on port 80, installs readable `fullchain.pem` and `privkey.pem` under `/srv/gms/tls`, and configures a host renewal timer/deploy hook. The hook copies renewed files as root:101 mode 0640, then reloads the running GMS Nginx container. The ACME webroot is `/srv/gms/acme-webroot`, also mounted read-only by Nginx; the HTTP virtual host serves `/.well-known/acme-challenge/` from this path. Cloudflare Proxy can remain enabled when requests for that HTTP challenge reach the origin. HTTP-01 requires inbound TCP 80. Both bind sources use `create_host_path: false`, so missing directories fail closed. The current workflow registers without an email address; the timer renews automatically, but no expiration email is sent.

Production URLs are configured from `GMS_PUBLIC_HOST` (`AUTH_BASE_URL` and `FRONTEND_URL` use HTTPS). The production ingress is part of the base Compose by default. Local plain watch mode marks it with the inactive `production-ingress` profile; local GMS preview resets the profile and supplies its own Nginx config and loopback ports. Local host DB/Auth/Frontend ports are explicitly bound to `127.0.0.1` in `docker-compose.dev.yml`.

## Verification and limits

- `docker compose config --quiet` passed for base production, base + plain dev, and base + dev + GMS dev overlay using config-only placeholders.
- `nginx -t` passed against the pinned image with a short-lived synthetic certificate and temporary DNS aliases. The one-off Nginx check container exited; the application stack was not started.
- `git diff --check` passed.
- Not run: app tests, full image vulnerability scan, production certificate issuance/renewal, public DNS/HTTPS check, firewall/port scan, live login/API/SSE/upload tests, runtime load/capacity check, backup restore, or production deployment.

## Official sources

- [NGINX security advisories](https://nginx.org/en/security_advisories.html)
- [Official unprivileged NGINX image documentation](https://github.com/nginx/docker-nginx-unprivileged)
- [Official image envsubst template behavior](https://github.com/docker-library/docs/blob/master/nginx/content.md)
- [Official Docker Hub image tag](https://hub.docker.com/layers/nginx/nginx-unprivileged/1.30.8-alpine3.24)
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)
- [Docker Compose services](https://docs.docker.com/reference/compose-file/services/)
- [Certbot webroot and automated renewal](https://eff-certbot.readthedocs.io/en/stable/using.html)
- [Let's Encrypt HTTP-01 challenge](https://letsencrypt.org/docs/challenge-types/)
- [Cloudflare proxy status](https://developers.cloudflare.com/dns/proxy-status/)
