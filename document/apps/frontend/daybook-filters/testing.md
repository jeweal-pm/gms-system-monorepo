# Testing: daybook-filters (UI revision 1)

Status: **pending-review**. Per [automated testing](../../../workflow/automated-testing.md); tests under `frontend/test/trade-document/daybook/**` plus touched page suites.

| ID | Level | Target | Checks |
|---|---|---|---|
| UT-DB-01 | unit | `model.ts` period ranges | This month / Last month / Last 3 months / This year / All time in Asia/Bangkok, month and year boundaries, leap year |
| UT-DB-02 | unit | chip ↔ status mapping | Awaiting = Pending + Revise; approval OFF merges Draft into Approve, hides Draft, hides zero Reject / Awaiting; counts shown only > 0 |
| UT-DB-03 | unit | selection reducer | toggle, Select all over loaded rows, indeterminate, cap 100, Clear, filter change clears, load more keeps, dropped ids |
| UT-DB-04 | unit | print row formatting | dates dd/mm/yyyy, totals with Decimal Setup places + currency, null total, status labels |
| UT-DB-05 | component | `DaybookPanel` | header (no subtitle), filter row, party hidden for no-party types, chip toggle `aria-pressed` + strikethrough, "1 document" / "n documents", rows without "#n", Revise note, empty icon + "No results found.", loading / error, footer, Esc / focus return |
| UT-DB-06 | component | no Active / Deleted toggle | no such control rendered on any config |
| UT-DB-07 | component | PRINT gating | no checkboxes / footer without PRINT |
| UT-DB-08 | component | print view | title, scope line, columns per type (Details / no total for 13–15), order follows sort |
| UT-DB-09 | component | rail layout | ≥ 1280 inline slot beside the item content, 40 px rail, Summary uses same slot; < 1280 overlay; editor dock hides panel |
| IT-DB-01 | integration | list + counts + print over a contract-following fake transport (master tRPC and inventory) | filter inputs sent, counts parsed, total, Load more cursor, print ids ≤ 100, missing ids toast |
| PG-DB-01…15 | page regression | each of the 15 pages | Daybook opens inline, uses the right party label, existing page tests stay green |

Commands: frontend vitest (full), `tsc --noEmit`, eslint, build. Then `sec-auditor` + `security-auditor` once on the same source revision, and manual-tester on two pages (Quotation, Stock Transfer Location) plus print.

## Evidence (2026-12-07, frontend)

| Item | Result |
|---|---|
| UT-DB-01…04 | `frontend/test/trade-document/daybook/model.test.ts` (period ranges incl. Bangkok boundary / leap year, chips incl. approval OFF, list / counts inputs per party key, selection cap 100, print rows) |
| UT-DB-05…09, FE-DB-002 | `frontend/test/trade-document/daybook/panel.test.ts` (panel markup, no Active / Deleted, PRINT gating, print view per type, rail slot on all pages, 15 callers pass filters + counts); `daybook-rail-layout.test.ts` (637 px, parent) |
| IT-DB-01 | `frontend/test/trade-document/daybook/integration.test.ts` (inventory query strings + `/daybook-counts` for 6 modules, master tRPC list / `daybookCounts` inputs, cursor, Load to Stock totals, cap) |
| PG-DB | existing page suites green; updated `page-surface`, `soft-delete`, `approval-flow.integration`, memo-return / memo-out-return access tests |
| Commands | `npx vitest run` 207 files / 1902 tests passed; `npx tsc --noEmit` clean; `npx eslint .` clean. Build and manual-tester: parent. Security audits waived by the owner. |

Print follows SA-DBK-11: no print endpoint, so the missing-ids toast check of IT-DB-01 does not apply.
