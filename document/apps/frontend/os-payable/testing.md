# Testing: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1) (plan only; no results yet). Follows [automated testing](../../../workflow/automated-testing.md). Tests in `frontend/test/os-payable/**`; mirrors [O/S Receivable testing](../os-receivable/testing.md).

| ID | Level | Target | Checks |
|---|---|---|---|
| UT-OP-01 | unit | `model.ts` URL state | search, status, vendorIds, dates, sort (`vendor`, `paid` keys), page; fallbacks; page reset; range validation |
| UT-OP-02 | unit | due caption | overdue red ("1 day overdue"), "Due today" / 1–7 amber, > 7 grey |
| UT-OP-03 | unit | money cells | company value + "{x} {CUR} @ {rate}"; "-" when Paid 0; "+ x pending"; "No exchange rate" |
| UT-OP-04 | component | table | columns (Document "Purchase", Vendor, Paid), sentence case, sort keys, badges, Purchase / payable links vs plain text by `purchase` / `payable` VIEW, Total row + excluded caption |
| UT-OP-05 | component | expansion | chevron `aria-expanded`, row click vs links / checkbox, one batched `purchaseIds` call, "No payables yet for this purchase.", error + Retry, truncated note |
| UT-OP-06 | component | toolbar | 300 ms debounce, status counts, "All vendors" popover + Clear, date range, Clear filters |
| UT-OP-07 | component | states | skeleton, empty (with / without filters), error + Retry, no-access card |
| UT-OP-08 | component | print / Excel | print selected else page, no PRINT hides Print, Excel disabled tooltip |
| UT-OP-09 | unit | view prefs | `gms.os-payable.view.v1`, storage failure tolerated, locked columns, Esc focus return |
| UT-OP-10 | unit | navigation | `REAL_PAGE_HREFS["os-payable"]` = `/account/account-outstanding/payable`, leaf `outstanding-payable` gating, tab title |
| UT-OP-11 | unit | notifications | `payable` and `purchase` hints invalidate the O/S Payable root key; existing invalidations unchanged (Q-OP-24) |
| UT-OP-12 | regression | O/S Receivable | if components are generalised, the existing `frontend/test/os-receivable/**` suite passes unchanged |
| IT-OP-01 | integration | `api.ts` vs the SA contract | params / bounds, parsing, error mapping; live check after backend |

Run: `vitest`, `tsc --noEmit`, eslint, `next build`. Record results here when implemented. Security reviews and manual-tester per AGENTS.md before handoff.

## Revision 2 evidence (FE-OP-013…018, 2026-12-07)

- Unit: `test/os-payable/model.test.ts` (UT-OP-01/02 rev 2: URL keys, both-ends rule, status enum / labels / reset, settled values, print "Due:" line, selected-party merge; presets across week / month / year ends, Sunday, leap February, Asia/Bangkok today), `api.test.ts` (options input / key), `components.test.ts` (settled pill "Paid", balance "-", no pending / due caption, expansion, print, `DueDateRange` presets / hint / problem), `list-page.test.ts` (toolbar labels, presets, status options with / without range, options range, "Choose both dates." keeps the list enabled).
- Integration: `api.integration.test.ts` (range lists open and settled rows due in it, no overdue outside; counts `all` / `settled`; `settled` filter; one end alone sends no range; options keyed by range; 422 `dueFrom` / `dueTo` → range text).
- Shared: `test/memo-outstanding-vendor/report-toolbar-figma.test.ts` (ReportDateRange placeholder props; defaults unchanged), `test/settlement/inv-20261204-001.test.ts` (132 px date boxes kept).
- Results 2026-12-07: full frontend vitest 203 files / 1892 tests pass; `tsc --noEmit` clean (src / test); ESLint 0 errors (2 pre-existing warnings outside this change). Frontend container restarted; both report routes answer 200 with `dueFrom` / `dueTo`.
- Security reviews: **waived by owner 2026-12-07 ("ไม่ต้องตรวจ security")**. `next build` and manual-tester: not run in this pass.
