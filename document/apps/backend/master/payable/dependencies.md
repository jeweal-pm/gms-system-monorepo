# Dependencies: master / payable (SA revision 2, 2026-12-01, APPROVED)

**No new packages.** Everything uses installed libraries in `backend-api-master`: NestJS, tRPC, zod, Prisma (with `partialIndexes`; `Prisma.Decimal` / decimal.js for money and rate arithmetic), `@gms/storage` (local-fs driver), express raw body parser. Ledger: [tech-stack.md](../../../../adr/tech-stack.md) — unchanged by this revision.

Internal dependencies (same service): Document Setup numbering, Purchase (counters + used-by guard), Vendor, Company Profile (currency read only), the ADR-0050 approval framework (setting, flow helpers, Approve Center registry), notifications, the line-photo upload boundary and its limiter.

Feature dependencies: none blocking. The Company Profile bank-account list is deferred (future work); BANK_TRANSFER uses the typed bank name meanwhile. The Approval Setup and Approve Center frontend pages need the new `payable` entry (FE items by ui-spec); until then the backend type works but is not visible in those pages.
