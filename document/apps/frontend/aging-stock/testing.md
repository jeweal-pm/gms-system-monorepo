# Testing plan: aging-stock (UI revision 1)

Per [automated testing](../../../workflow/automated-testing.md): unit and integration tests for every added or changed page, component, module and function in frontend scope. Results are recorded here by frontend; **none run yet**.

| ID | Target | Type | Check |
|---|---|---|---|
| UT-AG-01 | `model.ts` URL state | unit | parse / serialise q, location, from, to, sort (aging default desc), page, size; unknown values fall back; `from > to` problem text |
| UT-AG-02 | aging display | unit | `isOverYear(365) = false`, `366 = true`, `0` ok; accessible name "n days" / "n days, over one year"; tooltip "Since dd/MM/yyyy" and "(location change)" |
| UT-AG-03 | price / amount cells | unit | captions "Price list" / "Last sale", unit "/ct" "/pc", "—" with name "No price"; formatting only (no arithmetic) |
| UT-AG-04 | headers | unit | `headCase` output "Stock ID", "Load date", "Load no.", "Stone code", Balance sub-headers |
| UT-AG-05 | view prefs | unit | `gms.aging-stock.view.v1` persists toggles; storage failure tolerated |
| UT-AG-06 | navigation | unit | sidebar label "Aging Stock", slug `aging-stock`, href `/report/aging-stock`, permission key(s) per SA; Home Report card block; nav icon mapping (`test/home/home-cards.test.ts`, `nav-icons.test.ts` updated) |
| UT-AG-07 | table component | component | 68 px two-tier header, purple group classes, 56 px rows, red class only above 365, hover / ticked classes, header checkbox selects page, sort headers call back |
| UT-AG-08 | list page states | component | loading skeleton, empty / filtered-empty + Clear filters, error + Retry, no access, print hidden without PRINT, Excel `aria-disabled` |
| UT-AG-09 | Stock Card shared parts | regression | `test/stock-card/**` and `test/stock-value/**` pass unchanged after any generalisation |
| IT-AG-01 | `api.ts` adapter | integration | query mapping and bounds, response validation, error mapping (401/403/422/503) against the SA contract; live check after the backend item lands |
| TC-AG-01…06 | manual | manual-tester | open from sidebar and Home; filter/search/sort/page; red aging over 365; a transferred stock shows original Load date and restarted aging; print selected rows; no-access user |

Commands (frontend): `pnpm --filter frontend test -- aging-stock stock-card stock-value home`, full `vitest run`, `tsc --noEmit`, eslint on changed files, build.

## Results

Frontend, 2026-12-01 (FE-AG-010; source branch `fix/30-11-26-ui`, uncommitted):

| Target | Files | Result |
|---|---|---|
| UT-AG-01/02/03 model | `frontend/test/aging-stock/model.test.ts` | pass |
| UT-AG-05 view prefs | `frontend/test/aging-stock/view-prefs.test.ts` | pass |
| UT-AG-02/03/04/07, FE-AG-007/008 components | `frontend/test/aging-stock/components.test.ts` | pass |
| UT-AG-08 list page states | `frontend/test/aging-stock/list-page.test.ts` | pass |
| UT-AG-06 navigation | `frontend/test/aging-stock/navigation.test.ts`, `frontend/test/home/{home-cards,nav-icons}.test.ts` | pass |
| IT-AG-01 adapter (unit + contract server) | `frontend/test/aging-stock/api.test.ts`, `api.integration.test.ts` | pass |
| UT-AG-09 Stock Card / Stock Value regression | `frontend/test/stock-card/**`, `frontend/test/stock-value/**` (unchanged) | pass |

Totals: aging-stock 7 files / 53 tests; full frontend `vitest run` 172 files / 1573 tests pass; `tsc --noEmit` clean; `eslint .` 0 errors (2 pre-existing warnings, `src/features/auth/login-form.tsx`). Build not run.

Pending: live-backend check of IT-AG-01 after the backend handoff (BE-AG-006); TC-AG-01…06 manual-tester and both security reviews (FE-AG-011, parent).
