# Production capacity

Host: **6 GB RAM / 2 vCPU** (owner-reported 2026-12-01; [historical baseline ADR-0024](../adr/0024-production-host-4gb-2vcpu.md)
was 4 GB / 2 vCPU). Source of truth for the limits is `docker-compose.yml`; update this table in
the same change.

| Container | CPU | Memory | Node heap cap |
|---|---|---|---|
| postgres | 0.60 | 1536 MiB | —; `/dev/shm` allocation ceiling 512 MiB |
| backend-api-auth | 0.30 | 512 MiB | 320 MiB |
| api-master | 0.25 | 384 MiB | 256 MiB |
| frontend | 0.30 | 640 MiB | 384 MiB |
| nginx | 0.10 | 64 MiB | — |
| backend-api-inventory ([ADR-0052](../adr/0052-load-to-stock-in-backend-api-inventory.md) D14, from 2026-11-17) | 0.20 | 256 MiB | 160 MiB (pids 128) |
| **Total (production Compose)** | **1.75 vCPU** | **3392 MiB** | |
| Headroom (OS, Docker, page cache) | ≈ 0.25 vCPU | ≈ 2752 MiB | |

One-off `backend-api-inventory-migrate` (0.20 vCPU / 256 MiB) exits before `backend-api-inventory`
starts (`service_completed_successfully`), so it does not raise the peak.

History of the total (merged production Compose and local GMS ingress share the same Nginx resource cap):
**1.55 vCPU / 2624 MiB** before ADR-0052 → **1.75 vCPU / 2880 MiB** after. The current
6 GB host allocation raises PostgreSQL memory to 1536 MiB, so the current total is **1.75 vCPU / 3392 MiB**. The figure
"1.70 vCPU / 2944 MiB" still quoted in ADR-0024, `tech-stack.md`, `workflow/ui-delivery.md`,
`apps/backend/architecture.md` and older bundles is the ADR-0024 five-service stack that included
`backend-api-gateway` (0.25 / 384 MiB) and no Nginx; the gateway is no longer a Compose service
(1.70 − 0.25 + 0.10 = 1.55; 2944 − 384 + 64 = 2624). ADR-0024 keeps its historical figure.

DB connections: auth ≤ 5, api-master 5 + authz reader 1, inventory 5 + authz reader 1, +1 during the
inventory migration job.

Dev watch mode (`docker-compose.dev.yml`): auth and frontend 1 vCPU / 1536 MiB with heap caps cleared;
api-master 1 GiB with `--max-old-space-size=768`; backend-api-inventory 0.5 vCPU / 768 MiB with
`--max-old-space-size=512` (its migrate job 0.5 vCPU / 512 MiB); Postgres and GMS-preview Nginx retain their caps.

PostgreSQL `shm_size: 512mb` sets the container's `/dev/shm` capacity for dynamic shared-memory
operations (including parallel queries). This is an allocation ceiling inside the 1536 MiB
Postgres container limit, not extra host memory beyond its container limit. PostgreSQL uses
`shared_buffers=384MB`, `effective_cache_size=1GB`, `work_mem=8MB`,
`max_connections=40`, and bounded parallel workers follow the resource profile. `work_mem` is
per query operation, so actual concurrent memory use can multiply. This is a conservative starting
configuration for the owner-reported 6 GB / 2 vCPU host, not a measured performance result. Actual
query memory use and production load still require measurement.

## Measurements

| Date | Environment | auth | legacy gateway | legacy partner | frontend | postgres | Notes |
|---|---|---|---|---|---|---|---|
| 2026-10-19 | local, **dev watch mode**, idle | 538 MiB | 433 MiB | 398 MiB | 630 MiB | 45 MiB | Not production: includes compilers / Next dev server |

Pending (ADR-0024 capacity update): production images idle and under load, and verification of the reported
6 GB / 2 vCPU host with `free -m` / `nproc`.
Pending (ADR-0052 D14): `backend-api-inventory` built-image idle RSS, RSS/p95 during a 200-row apply and with
200 open SSE streams, and host `free -m` with all containers.
