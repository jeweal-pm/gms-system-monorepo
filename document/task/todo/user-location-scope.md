# TODO: user-location-scope

- Revision: 2 — status: Phase 1 and Phase 2 done (2026-12-14)
- Source: owner request 2026-12-11; [ADR-0068](../../adr/0068-user-location-access-scope.md) (Accepted 2026-12-11, "อนุมัติ เริ่มเฟส 1 เลย"; D3 → options from master); SA note [architecture.md](../../apps/backend/shared/user-location-scope/architecture.md)
- Owners: backend (backend-api-auth, backend-api-master, backend-api-inventory), frontend

| Done | ID | Owner | Item | Paths | Verification |
|---|---|---|---|---|---|
| [x] | BE-UL-001 | backend | master `locationMaster.userOptions` (active `{id,name}`, ≤ 500, gate `user-and-permission:VIEW`) — done 2026-12-11 | `backend-api-master/src/location-master/location-master.service.ts`, `src/master/{router,authorization}.ts` | router UT; DB IT-LM-B04 |
| [x] | BE-UL-002 | backend | auth `locationKeys` = `all` or ids; static options removed; data migration `20261211090000_user_location_all` — done 2026-12-11 | `backend-api-auth/src/user-admin/**`, `src/trpc/auth-trpc.router.ts`, `prisma/migrations/20261211090000_user_location_all` | UT-UL-01, UT-UL-S01; migration + rollback on disposable PG |
| [x] | FE-UL-001 | frontend | Location field from master + "All locations" (exclusive); new user starts empty — done 2026-12-11 | `frontend/src/features/user-permission/**` | `test/user-permission/location-options.test.ts` |
| [x] | BE-UL-003 | backend | Phase 2: resolve scope; filter the From Stock / Stock Transfer / Merge-Split / Stock Adjustment pickers; `LOCATION_FORBIDDEN` on save — done 2026-12-14 (contract in architecture.md "Phase 2 contract") | backend-api-master `trade-document/location-scope.ts`, `own-lot-lines.ts`, `own-stock-lines.ts`, `lot-stock.service.ts`, `master/{router,auth-context,authorization}.ts`, `inventory-internal` reference; backend-api-inventory `modules/stock/location-scope.ts`, principal / authz, pickers, transfer / merge-split / adjustment / sale services | UT-UL-M01…03, UT-UL-I01…04; DB IT-UL-I01…04, IT-SO-UL01 |
| [-] | BE-UL-004 | backend | **Declined by the owner 2026-12-14 ("ไม่ต้อง").** Was: Before/with Phase 2: a delegated admin may only give locations they hold themselves (`all` only if they hold `all`), like DA-02 for permissions — from [INV-20261211-001](../investigation/INV-20261211-001-user-location-phase1-security-review.md); needs the rule added to ADR-0068 first | `backend-api-auth/src/user-admin/**` | UT for delegated admin |
| [x] | FE-UL-002 | frontend | Phase 2: map `LOCATION_FORBIDDEN` to the row error — done 2026-12-14 (`src/lib/location-forbidden.ts`; Quotation, Reserve, Memo Out, Sale, Stock Transfer, Merge/Split, Stock Adjustment) | `frontend/src/features/trade-document/**`, stock pickers | unit tests |
