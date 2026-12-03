# Dependencies: inventory / receivable (SA revision 1, 2026-12-02, pending-review)

**No new package.** [tech-stack](../../../../adr/tech-stack.md) is unchanged.

| Need | Installed and reused |
|---|---|
| HTTP routes, body limits | `hono` (installed in `backend-api-inventory`; `bodyLimit`) |
| Validation | `zod` (installed) |
| DB access, decimals | `@prisma/client` 7 + `@prisma/adapter-pg`, `Prisma.Decimal` (decimal.js) via `platform/db.ts` |
| Slip storage | `@gms/storage` local-fs driver (workspace package; module `receivable-slip`) |
| Notifications / SSE | existing `platform/notification/*`, `hono/streaming` |
| Master reads | existing `platform/master-client.ts` / `master-api.ts` (service token, 5 s timeout) |
| Master internal routes | NestJS controller / zod already in `backend-api-master` |

Not introduced: Redis, broker, worker, cron, S3 driver, PDF handling, new container or DB role. Infra and devops impact: [architecture](architecture.md#infra--devops).
