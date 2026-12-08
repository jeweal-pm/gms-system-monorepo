# Testing: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1) (plan only; no results yet). Follows [automated testing](../../../workflow/automated-testing.md). Tests live in `frontend/test/os-receivable/**`.

| ID | Level | Target | Checks |
|---|---|---|---|
| UT-OR-01 | unit | `model.ts` URL state | parse / serialise search, status, customers, dates, sort, page; unknown values fall back; page reset on filter change; range validation (Start ≤ Due, ≤ 366 days) |
| UT-OR-02 | unit | due caption formatter | overdue n ≥ 1 red ("1 day overdue" singular), 0 "Due today" amber, 1–7 "in n days" amber, > 7 grey |
| UT-OR-03 | unit | money / currency cells | company value + "{x} {CUR} @ {rate}" when foreign; "-" when Received 0; "+ x pending"; "No exchange rate" row |
| UT-OR-04 | component | table | columns, sentence-case headings, sort toggles call with server keys, status badges text, Sale / receivable links vs plain text by grant, Total row from summary with excluded caption |
| UT-OR-05 | component | expansion | chevron `aria-expanded`, row-click expands but links/checkbox do not, one batched call for open rows, empty "No receivables yet for this sale.", error + Retry |
| UT-OR-06 | component | toolbar | debounce 300 ms, status options with counts, customer popover multi-select + Clear, date range, Clear filters |
| UT-OR-07 | component | states | loading skeleton, empty (with / without filters), error banner + Retry, no-access card |
| UT-OR-08 | component | print / Excel | print selected else page, PRINT grant hides Print, Excel disabled with tooltip |
| UT-OR-09 | unit | view prefs | persist per browser, storage failure tolerated, locked columns, Esc returns focus |
| UT-OR-10 | unit | navigation | `REAL_PAGE_HREFS["os-receivable"]`, sidebar link opens the route, leaf `outstanding-receivable` gating, tab title |
| IT-OR-01 | integration | `api.ts` against the SA contract | request params / bounds, response parsing, error mapping; live check after backend |

Run: `vitest` (frontend), `tsc --noEmit`, eslint, `next build`. Record results here when implemented. Security reviews and manual-tester per AGENTS.md before handoff.

## Revision 2 evidence (FE-OR-012…017, 2026-12-07)

- Unit: `test/os-receivable/model.test.ts` (UT-OR-01/02 rev 2: URL keys, both-ends rule, status enum / labels / reset, settled values, print "Due:" line, selected-party merge; presets across week / month / year ends, Sunday, leap February, Asia/Bangkok today), `api.test.ts` (options input / key), `components.test.ts` (settled pill "Received", balance "-", no pending / due caption, expansion, print, `DueDateRange` presets / hint / problem), `list-page.test.ts` (toolbar labels, presets, status options with / without range, options range, "Choose both dates." keeps the list enabled).
- Integration: `api.integration.test.ts` (range lists open and settled rows due in it, no overdue outside; counts `all` / `settled`; `settled` filter; one end alone sends no range; options keyed by range; 422 `dueFrom` / `dueTo` → range text).
- Shared: `test/memo-outstanding-vendor/report-toolbar-figma.test.ts` (ReportDateRange placeholder props; defaults unchanged), `test/settlement/inv-20261204-001.test.ts` (132 px date boxes kept).
- Results 2026-12-07: full frontend vitest 203 files / 1892 tests pass; `tsc --noEmit` clean (src / test); ESLint 0 errors (2 pre-existing warnings outside this change). Frontend container restarted; both report routes answer 200 with `dueFrom` / `dueTo`.
- Security reviews: **waived by owner 2026-12-07 ("ไม่ต้องตรวจ security")**. `next build` and manual-tester: not run in this pass.
