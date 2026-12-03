# Backend dependency decisions: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Central ledger: [tech-stack.md](../../../../adr/tech-stack.md) (unchanged; no edit)
- Frontend dependencies: none new ([ui-spec](../../../frontend/aging-stock/ui-spec.md#design-system-conventions-forms-dependencies-template-topics))

| Package / workspace | Status | Purpose / TODO IDs | Evidence | Alternatives | Host impact | ADR | Approval | Installed version |
|---|---|---|---|---|---|---|---|---|
| none new: `backend-api-inventory` reuses installed `hono`, `zod`, `@prisma/client` / `prisma` 7.10.0 (`$queryRaw`, partial-index preview), `@prisma/adapter-pg`, `pg`, `Decimal` via `platform/db`, `vitest` | installed | BE-AG-001…004 | same usage as Stock Card / Stock Value | — | none | [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) | pending (with the bundle) | as installed |
| none new: `backend-api-auth` (catalog, Prisma SQL migration) | installed | BE-AG-005 | same pattern as `20261123100000_stock_card_grants` | — | none | ADR-0061 | pending | as installed |
| Excel export library | **not proposed** | Excel stays disabled | no approved library | later SA revision | — | none | n/a | n/a |
| Redis, queue, worker, cache, snapshot job | **not proposed** | stored start + one bounded statement suffice | — | — | none | ADR-0061 D11 | n/a | n/a |

New services, containers, workers or replicas: **none**. Shared manifests, lockfiles, Dockerfiles, Compose files and `.github/**`: no edit. **Infra / devops: no change** (confirmed: GET JSON on the existing `/api/inventory/` Nginx route; migrations run through the existing one-off migrate jobs of inventory and auth).
