# Handoff: daybook-filters (shared Daybook filters, counts and print)

- Feature ID / UI revision: `daybook-filters` / UI 1 (pending-review)
- SA revision / source UI revision: SA bundle in progress in parallel (owner decision 3, 2026-12-04); source UI revision 1
- From role/scope: ui-spec
- To role/scope / parent integration owner: sa (via parent)
- Exact TODO IDs and source documents: BE items placeholder in [todo/daybook-filters.md](../../task/todo/daybook-filters.md); FE-DB-004/005/006 depend on it. Needs in [data-fetching](../../apps/frontend/daybook-filters/data-fetching.md) R-1…R-3; rules S-01…S-12 in [ui-spec](../../apps/frontend/daybook-filters/ui-spec.md); Q-DB-04/05/06/10.
- Approval status: none (UI rev 1 pending-review; SA needs its own approval)
- Required contract: filtered `<doc>.list` (period, party, statuses, sort, total), status counts for period + party, bounded print read (≤ 100 ids, PRINT grant) for the 15 types across `backend-api-master` and `backend-api-inventory`; indexes; deleted / cancelled exclusion unchanged.
- Dependency ledger entries: none
- Allowed paths: SA documents only (`document/apps/backend/**/daybook-filters/`, ADR if needed, BE section of the central TODO)
- Resource budget: 4 GB / 2 vCPU; no new service, bounded queries (page ≤ 50, ids ≤ 100), one grouped count per filter change
- Expected output: SA bundle + BE items; parent presents for owner approval with UI rev 1
- Resume action: after approvals, backend implements, then frontend FE-DB-004…006 integrate
