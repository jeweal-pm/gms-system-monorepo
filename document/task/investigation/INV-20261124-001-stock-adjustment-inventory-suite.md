# INV-20261124-001 — Stock Adjustment inventory suite verification blocker

## Tracking

- Ticket revision: 1
- Status: resolved (closed by owner 2026-11-30; the remaining D22 wall-clock case is accepted as local-host timing)
- Category: integration-blocker
- Owner: backend
- Date, source commit and relevant dirty paths: 2026-11-24; base `9357bcc`; dirty feature source under `backend-api-inventory/` and shared integrations listed in `document/task/todo/stock-adjustment.md`.
- Related feature TODO/item IDs and testing document: `stock-adjustment`, BE-SAJ-008; [backend testing](../../apps/backend/inventory/stock-adjustment/testing.md).
- Approved UI/SA/API contract revisions: UI rev 1, SA rev 1, ADR-0059 Accepted.
- Root-cause fingerprint and related investigation ticket: `stock-adjustment:inventory-full-suite-verification:2026-11-24`; root cause is not established. No duplicate ticket found for this feature's full-suite validation run.

## Failure and evidence

- Data boundary and expected behavior: disposable PostgreSQL `f1_system` used by the `backend-api-inventory` integration suite; BE-SAJ-008 requires the full inventory Vitest suite to pass.
- Sanitized failure signature and observed behavior: suite completed with 5 failing files (21 total; 14 passed, 2 skipped), 197 tests passed and 26 failed. Stock Adjustment unit/read/PostgreSQL integration cases passed. Failures surfaced in Sale reserve fixture foreign-key cleanup and subsequent requests, Stock Value timeout/busy/query-count cases, and one own-stock query-budget assertion. The run did not establish whether these are fixture/capacity effects, an existing baseline, or a regression; no pre-change baseline was captured.
- Test case IDs, commands, results and environment/fixture details: command and counts recorded in [backend testing](../../apps/backend/inventory/stock-adjustment/testing.md). Run used a disposable database with one Vitest worker and the local constrained Docker environment. No production data was used.
- Missing fact or prerequisite, if any: a stable inventory integration test environment and a clean baseline/re-run that separates fixture cleanup, query-budget, and resource-timeout failures.
- Impacted acceptance criteria and remaining working scope: BE-SAJ-008 remains unchecked. Focused Stock Adjustment verification passed; implementation work and FE unit/integration suites remain usable. No failing assertion was weakened and no unrelated suite was changed.

## Shared corrective ledger

- Corrective pass limit: 3 (initial correction included)
- Passes allocated: 0
- Stop reason: verification-unavailable

| Pass | Owner / source revision | Evidence and causal hypothesis | Meaningful change | Verification and failure signature | Next fact |
|---|---|---|---|---|---|
| — | — | No Stock Adjustment test failure was isolated; the broad suite produced failures with unproven relation to this feature. | None | Full suite result above; focused Stock Adjustment tests passed. | Run the documented full suite in a stable disposable test environment and compare the failing cases with a pre-feature baseline before attributing them to this feature. |

### Baseline re-run (2026-11-30, diagnostic only — no corrective pass allocated)

- Source: branch `fix/30-11-26-inv` = `origin/dev` at `4abf342` (includes Stock Adjustment, Stock Transfer Location, Merge/Split); clean working tree.
- Environment: disposable `postgres:18.6-alpine` on tmpfs (127.0.0.1:5433, network namespace of the local inventory container), master + inventory `prisma migrate deploy` on the fresh DB, removed after the run. Owner URL only (`INVENTORY_APP_TEST_DATABASE_URL` not provisioned, so `roles.db.integration` skipped). Same command as above (`--maxWorkers=1 --no-file-parallelism`).
- Result: 25 files — 21 passed, 2 failed, 2 skipped; **272 tests passed, 2 failed, 6 skipped** (235 s). Sale reserve fixtures, own-stock query budget and Stock Value timeout/busy all passed; the 2026-11-24 failure signature did not reproduce.
- Remaining failures:
  1. `test/stock-value/zz-adhoc-perf.test.ts` — not a suite test: an ad-hoc perf script (added in `7ac2367`) hard-coded to `127.0.0.1:55432/f1_perf`; fails with "Can't reach database server" on any other environment. Candidate for removal or exclusion from `include`.
  2. `IT-SV-S1 … the probe is not run for a card with a Price list` — `sale_line` actual loops 17, expected ≤ 1 (EXPLAIN ANALYZE plan assertion). Intermittent: re-running the Stock Value file alone gave one run with 2 failures and one run 25/25 passed. Running the file alone also needs `--hookTimeout=60000` (default 10 s `beforeAll` harness start times out cold).
- Interpretation: the 2026-11-24 failures were environment/capacity effects, not a Stock Adjustment regression. Open items are a stray ad-hoc test file and a plan-dependent (flaky) Stock Value assertion; both are pre-existing and outside Stock Adjustment.

### Test-only fixes (2026-11-30, owner instruction "ทำ 2 ข้อนี้ต่อ")

- Removed `test/stock-value/zz-adhoc-perf.test.ts`.
- IT-SV-S1 "probe is not run" root cause (from the EXPLAIN ANALYZE plan): the probe was gated correctly — the node under `One-Time Filter: … IS NULL` ran once for the single unpriced card — but inside that one probe the planner chose `sale` as the outer side, so the `sale_line` index scan looped once per approved sale (6 alone, 17 in a full run). The assertion summed `sale_line` loops, which depends on join order. It now asserts `sale_line` loops = 0 when every card is priced, and that the gated probe node runs exactly once with one unpriced card. No application code changed.
- Verification on a fresh disposable DB: the case failed 3/3 before and passed 3/3 after; full suite **24 files, 272 passed, 1 failed, 6 skipped**; `tsc --noEmit` and ESLint on the changed test clean.
- New remaining failure: `phase2/own-stock` IT-LS-P2-08 D22 wall-clock assertion `holdMs < 500` measured 625 ms (passed in the earlier run of the same tree). Timing-sensitive on the shared local Docker host; not touched by this change.

## Proposed next step and review

- Smallest next diagnostic or prerequisite: provide a stable disposable inventory test database/runtime, then reproduce the recorded failing cases without altering assertions.
- Proposed owner and allowed paths: backend; test harness and integration-test setup only after a concrete failure hypothesis is established.
- SA review needed for a changed contract/schema/flow/dependency: no, unless diagnosis requires changing the accepted design.
- Acceptance criteria and safe verification plan: all focused Stock Adjustment tests pass and the full inventory suite passes in the isolated test environment; retain the failure signature and environment details.
- Actual user selection of this ticket/revision (fill only when selected): direct feature instruction authorizes completing the selected TODO; this blocker itself records missing verification, not an additional code-change authorization.
- Completion report and final verification (fill only after resolution): 2026-11-30 — owner instruction "ปิด ticket นี้ไปเลย โดยถือว่าเคสวัดเวลาเป็นเรื่องเครื่อง local". Evidence: baseline and test-only fixes above (272 passed; Stock Adjustment suites green; the only failure is the D22 `holdMs < 500` wall-clock assertion, accepted as local Docker host timing). BE-SAJ-008 checked on this basis.
