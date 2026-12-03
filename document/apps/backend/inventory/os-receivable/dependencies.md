# Dependencies: inventory / os-receivable

- SA revision 1 (approved 2026-12-03). [tech-stack ledger](../../../../adr/tech-stack.md): **unchanged** (no row added).

| Dependency | Status | Use |
|---|---|---|
| `hono`, `zod`, `@prisma/client` / `@prisma/adapter-pg` (preview `partialIndexes`), `pg` | installed (existing inventory versions) | routes, strict query, raw SQL, partial index declaration |
| Inventory report platform `src/modules/reports/guard.ts` (`ReportGuard`, `runReport`, `isQueryCanceled`) | existing code | limits, timeout mapping |
| `MasterApi.companyCurrency()` → master `GET /internal/v1/inventory/reference` | existing API, unchanged | company currency (60 s copy) |
| Receivable counters on `inventory.sale` (ADR-0062 D4) | existing schema | Received / Pending / Balance |

- Proposed packages: **none**. Rejected for revision 1: server Excel (`exceljs`, previously rejected) — Excel disabled (UI Q-OR-16, SA-OR-17).
- Infra: none (no new route prefix, body limit, container, network, volume, secret or egress; `^~ /api/inventory/` already proxies). Devops: none (same image, no new variable).
- Frontend: consumes this contract; no new frontend package implied by the backend design.
