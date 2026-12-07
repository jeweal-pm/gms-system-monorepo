# Dependencies: Daybook filters (SA revision 1)

- **No new package** in any workspace. Uses the installed `zod`, Prisma Client (`groupBy`, `$queryRaw`, `Prisma.sql`), `@trpc/server` (master) and `hono` (inventory). See the [tech-stack ledger](../../../../adr/tech-stack.md), which is unchanged.
- No manifest, lockfile, Prisma schema, migration, Dockerfile, Compose, Nginx or GitHub workflow change.
- Shared files that need parent serialization: `backend-api-master/src/master/router.ts` (9 `daybookCounts` entries) and `backend-api-inventory/src/app.ts` (Load to Stock routes).
- Infra: none (no container, image, network, storage or runtime change). DevOps: none (no build or variable change).
- Cross-feature: the frontend Daybook (`frontend/src/features/trade-document/document-api.tsx`) and every `use*Daybook` hook; ui-spec `daybook-filters` UI revision 1 (pending).
