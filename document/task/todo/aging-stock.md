# TODO: aging-stock (Report › Aging Stock, formerly Closing Stock)

- feature-id: `aging-stock`
- revision: 1 (UI rev 1)
- status: **approved** 2026-12-01 (UI rev 1 + SA rev 1); implementation in progress
- request: owner 2026-12-01 (Thai, relayed in English by the parent): rename the Report menu "Closing Stock" to "Aging Stock"; page like the Stock Card list; columns Stock ID, Load date, Load no., Account, Stone code, Aging (days; > 365 red), Balance group Pcs / Weight / Price / Amount; aging restarts on the day the stock's location changes (Stock Transfer Location).
- source: owner images A1 table design system (258) and A2 current table look (257) in [source/](../../apps/frontend/aging-stock/source/); no page design, no Figma; layout from the shipped Stock Card list.
- ui-spec: [ui-spec.md](../../apps/frontend/aging-stock/ui-spec.md)
- dependencies: **no new package**
- backend-bundles: SA revision 1 **pending-review**: [ADR-0061](../../adr/0061-aging-stock-report-and-stored-aging-start.md), [inventory/aging-stock](../../apps/backend/inventory/aging-stock/decisions.md); answers [SA handoff](../../coordination/handoffs/aging-stock-sa.md) SA-AG-01…10. Precedents: [ADR-0056](../../adr/0056-stock-card-report-in-inventory-service.md), [ADR-0057](../../adr/0057-stock-value-report-in-inventory-service.md), [ADR-0060 transfer](../../adr/0060-stock-transfer-location-document.md).
- source-ui-revision (backend rows): 1
- approved-revision: 1
- approved-by: owner
- approved-at: 2026-12-01
- approval-evidence: owner 2026-12-01 "อนุมัติ" after answering Q-AG-01…14 (Q-AG-03 and Q-AG-10 changed, see open-questions § Owner answers); SQ-AG-01…07 defaults accepted
- approval-evidence: none
- review-bundle: [ui-spec](../../apps/frontend/aging-stock/ui-spec.md), [open-questions](../../apps/frontend/aging-stock/open-questions.md) (Q-AG-01…14), [data-fetching](../../apps/frontend/aging-stock/data-fetching.md), [testing](../../apps/frontend/aging-stock/testing.md), [flow](../../diagram/aging-stock-flow.md), [SA handoff](../../coordination/handoffs/aging-stock-sa.md)
- related: [stock-card](stock-card.md), [stock-value](stock-value.md), [stock-transfer-location](stock-transfer-location.md), [merge-split](merge-split.md), [app-navigation](app-navigation.md)
- infra / devops: none expected

## Decisions needed from the owner

Approving "UI rev 1 with the defaults" accepts every default in [open-questions](../../apps/frontend/aging-stock/open-questions.md). The ones that change what is built:

1. **Q-AG-01** menu `aging-stock`, route `/report/aging-stock`, one permission leaf `aging-stock` replacing `closing-stock-primary` / `-consignment` with a grant migration.
2. **Q-AG-02/03** Aging = days since the later of Load date and the last location change (transfer document date), start day 0, red when > 365; Load date always the original load date.
3. **Q-AG-04** Merge/Split inherits aging unless it changes the location.
4. **Q-AG-05/06** own stock only, one row per Stock ID; Balance = on hand + reserved; Price = Price list, else Last sale; Amount = balance x price.
5. **Q-AG-09/11** no row click, no Total row, Excel disabled.

## Implementation items (frontend)

Items reading the API (FE-AG-005/006) are built against the SA contract once approved; typed fixtures live only in tests.

| Done | ID | Owner | Task / component | Allowed files | Depends on / requires-sa | Acceptance criteria | Verification |
|---|---|---|---|---|---|---|---|
| [x] | FE-AG-001 | frontend | `model.ts` / `types.ts`: route constant `/report/aging-stock`, menu key, sort keys (`aging` default desc …), URL state wrappers over Stock Card helpers (import, not copy), `NO_ACCESS` "You don't have access to Aging Stock", texts | `frontend/src/features/aging-stock/{model,types}.ts`, `frontend/test/aging-stock/model.test.ts` | approval | Pure functions; unknown params fall back; Stock Card helpers reused | UT-AG-01 |
| [x] | FE-AG-002 | frontend | Toolbar: search (placeholder "Search stock ID, stone code, load no. or account"), All locations, Load date Start -> Due, tool icons | `frontend/src/features/aging-stock/components/aging-stock-list-page.tsx` (+ test) | FE-AG-001; Q-AG-07/08/13 | 300 ms debounce, URL filters, page 1 on change, range problem text | UT-AG-01, UT-AG-08 |
| [x] | FE-AG-003 | frontend | Aging cell: integer days, `text-gms-danger` (#DF1016) + medium weight when > 365, accessible name, "Since dd/MM/yyyy (location change)" tooltip | `frontend/src/features/aging-stock/components/aging-cell.tsx`, helpers in `model.ts` (+ tests) | FE-AG-001; Q-AG-02/03; **requires-sa** SA-AG-03 (`agingDays`, `agingStartDate`, `agingRestarted`) | 365 not red, 366 red; colour not the only signal; no date arithmetic beyond display | UT-AG-02 |
| [x] | FE-AG-004 | frontend | Price / Amount cells reusing Stock Value `value-cells.tsx` (caption, unit /ct /pc, "—" No price) | `frontend/src/features/aging-stock/components/*` (import from `stock-value`; generalise there only with no behaviour change) | Q-AG-06; **requires-sa** SA-AG-04 | Formatting only (`formatMoney`, `pricePlaces`); Stock Value suites unchanged | UT-AG-03, UT-AG-09 |
| [ ] | FE-AG-005 | frontend | Typed REST client + hooks (`options`, `rows`), response validation, error mapping, access hook on leaf `aging-stock` | `frontend/src/features/aging-stock/api.ts`, `frontend/test/aging-stock/api.test.ts`, `api.integration.test.ts` | **requires-sa** SA-AG-02/05/06/07 contract; backend | Bounds pageSize 10/25/50, page <= 200, `q` <= 100; keys `["aging-stock", …]`; live check after backend | IT-AG-01 |
| [x] | FE-AG-006 | frontend | Table: checkbox (+ header page select), #, Stock ID, Load date (= aging start, "Location change" caption after a move; owner 2026-12-01), Load no. (link to the Load document), Account, Stone code (+ spec line), Aging, purple **Balance** group Pcs / Weight / Price / Amount; headers via `headCase()`; 68 px header, 56 px rows, nowrap, horizontal scroll; Default / Hover / Checkbox-active states with purple tints (`#DDCEEE` / `#EBE1F5` / `#F6F2FB`, hover `#DDD7E4`, ticked `#E6E7F0`); server sort; pager; loading / empty / error / no-access states | `frontend/src/features/aging-stock/components/aging-stock-table.tsx`, `aging-stock-list-page.tsx` (+ tests) | FE-AG-001…005; Q-AG-09/10/14 | Matches ui-spec tables; no row navigation (Load no. link only); Stock Card / Stock Value unchanged | UT-AG-04, 07, 08 |
| [x] | FE-AG-007 | frontend | Print view (selected rows else page, filters + printed time) and disabled Excel | `frontend/src/features/aging-stock/components/print-view.tsx`, `print.module.css` (+ test) | FE-AG-006; Q-AG-11 | Print hidden without PRINT; Excel `aria-disabled` "Excel export isn't available yet" | UT-AG-08 |
| [x] | FE-AG-008 | frontend | View panel + `view-prefs.ts` (`gms.aging-stock.view.v1`): Load no., Account, stone detail line | `frontend/src/features/aging-stock/{view-prefs.ts,components/view-panel.tsx}` (+ tests) | FE-AG-006; Q-AG-12 | Persists per browser; storage failure tolerated; Escape returns focus | UT-AG-05 |
| [x] | FE-AG-009 | frontend (navigation file serialized with the parent) | Menu rename: Closing Stock -> **Aging Stock**, slug `aging-stock`, `REAL_PAGE_HREFS["aging-stock"]`, permission key(s) per SA, icon kept (rename export if desired), Home Report card block, route page with `TabPage` "Aging Stock" and breadcrumbs Home › Report › Aging Stock | `frontend/src/features/home/{navigation.ts,home-dashboard.tsx,nav-icons.tsx}`, `frontend/src/app/(app)/report/aging-stock/page.tsx`, `frontend/test/home/{home-cards,nav-icons}.test.ts`, `frontend/test/aging-stock/navigation.test.ts` | Q-AG-01; **requires-sa** SA-AG-09 (catalog leaf + grant migration) | No "Closing Stock" text left in the UI; sidebar and Home open the real page; access by the new leaf | UT-AG-06 |
| [x] | FE-AG-010 | frontend | Tests for every added/changed target per [testing](../../apps/frontend/aging-stock/testing.md); full frontend suite, typecheck, lint, build | `frontend/test/aging-stock/**`, touched tests | FE-AG-001…009 | All pass; results recorded in testing.md | vitest, `tsc --noEmit`, eslint, build |
| [ ] | FE-AG-011 | frontend -> parent | ~~Both security reviews~~ **Waived by the owner 2026-12-01 ("Aging Stock ไม่ต้องทำ sec audit"): no sec-auditor / security-auditor run.** (`sec-auditor` + `security-auditor`) once on one source revision; manual-tester run | `document/apps/frontend/aging-stock/testing.md`, `document/testing/user-check/` | FE-AG-010 | Reviews recorded; findings to investigation | review records |

### Backend items

- SA revision: **1** (approved 2026-12-01), source UI revision 1. Bundle: [ADR-0061](../../adr/0061-aging-stock-report-and-stored-aging-start.md) (Proposed), [inventory/aging-stock](../../apps/backend/inventory/aging-stock/decisions.md) (decisions, architecture, api-contract, authorization, database-diagram, sequence-diagram, error-handling, dependencies, testing). SA owner questions **SQ-AG-01…07** with defaults are in [decisions](../../apps/backend/inventory/aging-stock/decisions.md#owner-questions).
- sa-approved-revision: 1; approved-by: owner; approved-at: 2026-12-01; approval-evidence: owner 2026-12-01 "อนุมัติ" after answering Q-AG-01…14 (Q-AG-03 and Q-AG-10 changed, see open-questions § Owner answers); SQ-AG-01…07 defaults accepted.
- Parent-serialized shared files: `backend-api-inventory/src/app.ts`, `backend-api-inventory/prisma/**`, `backend-api-auth/src/permission/catalog.ts`, `backend-api-auth/src/trpc/auth-trpc.router.ts` (menu list only), `backend-api-auth/prisma/migrations/**`, `document/task/index.md`. **Do not touch** the uncommitted `backend-api-auth/src/trpc/auth-trpc.csrf.ts` and `backend-api-auth/test/trpc/auth-trpc.csrf.test.ts`.
- Infra / devops: **none** (confirmed by SA: no container, image, network, secret, volume, Nginx, Compose or workflow change; migrations run through the existing migrate jobs).

| Done | ID | Owner | Task | Allowed files | Depends on | Acceptance criteria | Verification |
|---|---|---|---|---|---|---|---|
| [x] | BE-AG-001 | backend (schema/app via parent) | Migration `20261201100000_aging_stock` (two columns, backfill in apply order, NOT NULL, two CHECKs, `stock_aging_idx`) + rollback script + `schema.prisma`; writers set `aging_start_date` / `aging_start_kind`: `stock.ts` Load insert and edit, `transfer.ts` insert (transfer `doc_date` in the apply context), `convert.ts` insert (earliest same-location source start, else restart on the document date); update DB fixtures that insert `inventory.stock` directly | `backend-api-inventory/prisma/{schema.prisma,migrations/20261201100000_aging_stock/**,rollback/20261201100000_aging_stock.down.sql}`, `src/modules/stock/{stock,transfer,convert}.ts`, `test/{phase2/own-stock,stock-card/support,stock-card/stock-card,stock-card/perf,stock-value/stock-value}.db.integration.test.ts` (fixtures only), `test/aging-stock/**` | approval; ADR-0061 D3/D4/D5; SQ-AG-01…04 | Rules and worked examples of [decisions](../../apps/backend/inventory/aging-stock/decisions.md#aging-rule-worked-examples); no extra statement in Load / transfer apply; Stock Adjustment untouched | IT-AG-M1, W1…W4, S3, X1; PF-AG-04 |
| [x] | BE-AG-002 | backend | `src/modules/stock/aging.ts` `readAgingRows` (one statement, page-first plan except `amount`, Bangkok `asOf`, per-Stock-ID price / amount) and `value.ts` refactor of the Last sale probe into a parameterised fragment (no Stock Value change); `AGING_STOCK_CODES` in `reports/guard.ts` | `backend-api-inventory/src/modules/stock/{aging,value}.ts`, `src/modules/reports/guard.ts`, `test/aging-stock/**` | BE-AG-001; SQ-AG-05 | [api-contract](../../apps/backend/inventory/aging-stock/api-contract.md) rules; enumerated sort; bound inputs; Stock Value suite unchanged | UT-AG-S2, IT-AG-R1…R3, B1, X1 |
| [x] | BE-AG-003 | backend (`app.ts` via parent) | Module `src/modules/reports/aging-stock/{routes,schemas}.ts`: `GET /aging-stock/options`, `GET /aging-stock/rows`, `aging-stock:VIEW`, strict Zod, `runReport` with the **shared** guard; register in `app.ts` with `reportGuard` | `backend-api-inventory/src/modules/reports/aging-stock/**`, `src/app.ts` (one registration line), `test/aging-stock/**` | BE-AG-002 | Contract shapes and codes; `no-store`; third concurrent report call → `AGING_STOCK_BUSY` | UT-AG-S1, A1, G1, IT-AG-A1 |
| [ ] | BE-AG-004 | backend | Tests for every added/changed function, route, writer and migration per [testing](../../apps/backend/inventory/aging-stock/testing.md); PF-AG-01…04 measured and recorded; full inventory suite, typecheck, lint | `backend-api-inventory/test/**`, `document/apps/backend/inventory/aging-stock/testing.md` (Results) | BE-AG-001…003 | All pass; PF numbers recorded (misses reported, not hidden) | vitest, `tsc --noEmit`, eslint |
| [x] | BE-AG-005 | backend (auth files via parent) | Auth: catalog leaf `aging-stock` (VIEW, PRINT, EXCEL) replaces group `closing-stock`; migration `20261201100000_aging_stock_grants` (union of VIEW/PRINT/EXCEL); `auth-trpc.router.ts` Report menu entry `aging-stock` "Aging Stock"; catalog test 42 / 341; grant-migration DB test; update [user-permission api-contract](../../apps/backend/auth/user-permission/api-contract.md) REPORT row | `backend-api-auth/src/permission/catalog.ts`, `src/trpc/auth-trpc.router.ts` (menu list only), `prisma/migrations/20261201100000_aging_stock_grants/**`, `test/permission/{catalog.test.ts,aging-stock-grants.db.integration.test.ts}`, menu test if present, `document/apps/backend/auth/user-permission/api-contract.md` | approval; SQ-AG-06; parallel with BE-AG-001 | No `closing-stock*` key in catalog or router; grants copied idempotently; **CSRF files untouched** | UT-CAT-01, IT-AG-AUTH-01, UT-AG-MENU; auth suite |
| [ ] | BE-AG-006 | backend → parent | ~~Both security reviews~~ **Waived by the owner 2026-12-01 ("Aging Stock ไม่ต้องทำ sec audit"): no sec-auditor / security-auditor run.** (`sec-auditor` + `security-auditor`) once on the same source revision; handoff the verified contract to frontend (FE-AG-005/006/009) | `document/coordination/handoffs/aging-stock-backend.md`, `document/task/investigation/` (findings only) | BE-AG-004, BE-AG-005 | Reviews recorded; findings to investigation | review records |

Backend status 2026-12-01 (backend agent; handoff [aging-stock-backend](../../coordination/handoffs/aging-stock-backend.md)): BE-AG-001/002/003/005 **done and verified** (typecheck, lint, `test/aging-stock` 22/22 on a disposable PostgreSQL, auth catalog/router/grant tests green). BE-AG-004 **functional part done; PF-AG-01…04 deferred by owner 2026-12-01** (owner: get the backend working first, stop performance tuning; the opt-in `test/aging-stock/perf.db.integration.test.ts` exists, numbers observed on a dev machine before the stop are informational only, not a fit claim for the 4 GB / 2 vCPU host). BE-AG-006 security reviews: run by the parent on the combined revision.

Order after approval: BE-AG-001 ∥ BE-AG-005 → BE-AG-002 → BE-AG-003 → BE-AG-004 → BE-AG-006 → frontend FE-AG-005/006/009.

## Approval and revisions

| Revision | Date | Change | Affected IDs | Status |
|---|---|---|---|---|
| 1 | 2026-12-01 | First analysis of the owner request and images A1/A2; layout reused from Stock Card; Q-AG-01…14 with defaults; owner answers 2026-12-01 (Q-AG-03, Q-AG-10 changed) | all | approved 2026-12-01 |
| SA 1 | 2026-12-01 | SA bundle: stored aging start (ADR-0061), API `/api/inventory/v1/aging-stock/{options,rows}` (`items`, flat stone attributes), leaf `aging-stock` + grant migration; BE-AG-001…006; SQ-AG-01…07 with defaults. One owner approval covers UI 1 + SA 1. | FE-AG-003/004/005/006/009, BE-AG-* | approved 2026-12-01 |

Approval of a revision starts its code work immediately (no second handoff). A changed source, flow, contract or package choice increments the revision and invalidates the approval of the affected items only.

## Handoffs, evidence, and completion

- SA handoff: [aging-stock-sa](../../coordination/handoffs/aging-stock-sa.md) (2026-12-01).
- Frontend check results (2026-12-01, FE-AG-001…010): `test/aging-stock/**` 7 files / 53 tests pass; full frontend vitest 172 files / 1573 tests pass; `tsc --noEmit` clean; `eslint .` 0 errors (2 pre-existing warnings in `auth/login-form.tsx`). Details in [testing](../../apps/frontend/aging-stock/testing.md#results). FE-AG-005 stays open only for the **live-backend check** (pending BE-AG-006 handoff); its client, schemas and contract-server tests are done. FE-AG-011 (security reviews, manual-tester) is run by the parent.
- Customer report, completion report: none yet.
- Registry and pointer: [index](../index.md) row `aging-stock`; [frontend-latest](../frontend-latest.md) points here as **draft / pending-review**.

## Corrective work

Root-cause ledger: none (frontend implemented without a corrective pass). Defects during implementation follow [bounded remediation](../../workflow/remediation.md): default limit 3 passes including the first fix; allocated 0.
