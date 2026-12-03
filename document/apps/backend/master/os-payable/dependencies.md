# Dependencies: master / os-payable

- SA revision 1 (approved 2026-12-03). [tech-stack ledger](../../../../adr/tech-stack.md): **unchanged** (no row added).

| Dependency | Status | Use |
|---|---|---|
| `@nestjs/*`, `@trpc/server`, `zod`, `@prisma/client` / `@prisma/adapter-pg` (preview `partialIndexes`), `pg` | installed (existing master versions) | router, strict input, raw SQL, partial index declaration |
| Master platform `src/master/{router,authorization}.ts` (`permitted`, `withFieldErrors`, `domainCall`), `src/common/{errors,persistence}.ts` (`partnerException`, `escapeLike`, `isStatementTimeout`) | existing code | grant, validation, envelope, timeout detection |
| `src/common/report-guard.ts` | **new code** (port of inventory `src/modules/reports/guard.ts`; no package) | concurrency + timeout bound |
| Purchase counters `paid_amount` / `payable_reserved_amount` (ADR-0061 D4), `partner.company_profile.currency_code` | existing schema | Paid / Pending / Balance, rate rule |

- Proposed packages: **none**. Server Excel stays rejected / deferred (`exceljs`), as for O/S Receivable.
- Infra: **none** — no new route prefix (`/api/master/trpc` already proxied), body limit, container, network, volume, secret or egress.
- Devops: **none** — same `backend-api-master` image and build context, no new variable; the new migration runs through the existing master migration step.
- Frontend: consumes this contract through the existing `masterTrpc` client; no new frontend package implied by the backend design.
