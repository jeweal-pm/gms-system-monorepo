# INV-20261130-001 — Load to Stock in-use check ignores an applied Stock Adjustment

## Tracking

- Ticket revision: 1
- Status: resolved 2026-11-30 (pass 1; both pre-handoff reviews clear)
- Owner: backend (with sa for the in-use rule, see Proposed work)
- Priority: awaiting user review
- Auditor / mode / run ID: sec-auditor / focused pre-handoff review (guidance mode, not a full audit) / no run ID
- Date and audit scope: 2026-11-30; review of the INV-20261127-001 / -002 remediation (`lockLoadStocks`,
  `lockTransferEdit`), question "can a concurrent transfer / merge-split / adjustment row escape the Load in-use check".
  This finding is pre-existing and independent of that diff; it was found while tracing the adjustment writer.
- Source commit, dirty paths, and relevant content hashes: HEAD `4abf342`, branch `fix/30-11-26-inv`, plus the uncommitted
  `backend-api-inventory` diff (sha256 prefix of `git diff HEAD -- backend-api-inventory` 9dc32e1bce6ffcd5). File sha256
  prefixes: `src/modules/stock/stock.ts` 86223ded783c58ac, `src/modules/stock/adjust.ts` f07df9b3dec955fa,
  `src/modules/load-to-stock/service.ts` c66b477bda876451.
- Related ticket / root-cause fingerprint: related to INV-20261117-003 F2 and INV-20261127-001 (same `lockLoadStocks`
  check, different cause). Fingerprint `inventory:lockLoadStocks:in-use-rule-misses-adjust-movement`
- Category: vulnerability (data integrity / business-rule bypass)
- Verdict: needs_validation (static trace; no DB run in this review)
- Vulnerability severity: not assigned (needs validation; estimated Low–Medium if confirmed — authorized user with Load
  EDIT/DELETE, no timing window needed)

## Evidence and impact

- Affected files and line numbers:
  - `backend-api-inventory/src/modules/stock/stock.ts:58-70` (`lockLoadStocks`): in use = not locked, `transferred`, or
    `on_hand_pcs <> pcs` / `on_hand_weight_ct <> weight_ct`. Nothing else (no version, `first_used_at`, or movement kind).
  - `backend-api-inventory/src/modules/stock/adjust.ts:66-72` (`adjustStocks`): `on_hand_pcs += Δ` AND `pcs += Δ` (same for
    weight), so on hand stays equal to pcs; sets `first_used_at`, `stock_price`, bumps `version`.
  - `backend-api-inventory/src/modules/load-to-stock/service.ts:297-298`, `:414-415`, `:208-211` (Load edit, delete, tx1
    re-check use only `lockLoadStocks().inUse`).
  - `backend-api-inventory/src/modules/stock/stock.ts:91-110` (`applyStockEdit` writes absolute `pcs`, `on_hand_*`, cost and
    `stock_price` for kept rows) and `:73-85` (`reverseStocks` sets REVERSED, all buckets 0).
  - Design: ADR-0059 D4 step 3 says `first_used_at` "makes the Load used (ADR-0052)"; ADR-0052 D9 table says Load is used only
    when quantity is outside on hand and `first_used_at` is "an audit timestamp only". The two ADRs disagree and the code
    follows ADR-0052, so an adjustment never makes the Load used.
- Attacker prerequisites and reachable entry point: one authenticated user with `load-to-stock` EDIT or DELETE on an
  auto-approved Load whose stock was counted by an applied Stock Adjustment (`PUT/POST /api/inventory/v1/load-to-stock/{id}`).
  No concurrency is needed.
- Concrete trust boundary and source-to-sink trace:
  1. Stock Adjustment applies to stock S of Load L: physical 8 of 10 pcs → S.pcs = 8, S.on_hand_pcs = 8, `ADJUST -2`
     movement, cost reduced, version + 1.
  2. Load L edit: `lockLoadStocks(L)` → S not transferred and on hand = pcs → `inUse = []`.
  3. `applyStockEdit` rewrites S to the Load row values (pcs 10, on hand 10, full cost, Load `stock_price`), writes
     `LOAD_ADJUST +2`; or Load delete reverses S to 0 and master releases the purchase allocation.
- Observed impact and independent verification evidence (static only): the counted stock result (and a price-only
  adjustment's new `stock_price`) is silently undone by a Load edit, or stock that a count confirmed is reversed by a Load
  delete; the adjustment document still shows APPROVED and its own edit/delete then fails `STOCK_ADJUSTMENT_IN_USE`
  (version changed). Ledger sums stay consistent, so this is a business-rule/integrity bypass, not ledger corruption, and
  no authorization boundary is crossed beyond the Load permission.
- Missing validation fact / capability (if any): (a) an integration test: apply an adjustment to a Load's stock, then Load
  edit/delete; expected per ADR-0059 `409 LOAD_TO_STOCK_IN_USE`; (b) an SA decision on which ADR is authoritative.
- Sanitized evidence sufficient for owner review: the file/line trace above; no data or credentials involved.
- Raw report/run links: none (focused review, no run tree).

## Proposed work

- Allowed code scope and assigned implementation role: backend, `backend-api-inventory/src/modules/stock/stock.ts`
  (`lockLoadStocks`) and its tests; sa to reconcile ADR-0052 D9 with ADR-0059 D4 first.
- Suggested remediation (smallest first, keep it in the second, post-lock read statement of `lockLoadStocks`):
  - Treat a row as in use when it has any `stock_movement` other than `LOAD_IN` / `LOAD_ADJUST` (indexable
    `EXISTS` on `stock_movement.stock_uuid`), which also covers future writers; or
  - treat `first_used_at IS NOT NULL` as in use (matches ADR-0059 text; check that holds/transfer/sale/convert setting it is
    intended, and that a released hold, which ADR-0052 says makes the Load editable again, does not regress).
- SA design / contract / flow / dependency change needed: yes, a small ADR note: ADR-0052 D9 "in use" must name applied
  Stock Adjustments (and price-only adjustments). No API/schema change; the existing `LOAD_TO_STOCK_IN_USE` code is reused.
- Acceptance criteria: after an applied (quantity or price-only) Stock Adjustment on a Load's stock, Load edit and delete
  are refused `409 LOAD_TO_STOCK_IN_USE` (tx0 and tx1), and become allowed again after that adjustment is deleted
  (reversed), if SA keeps the current-state rule; existing Load, hold, transfer, merge-split and adjustment suites pass.
- Safe verification plan and prerequisites: local disposable test PostgreSQL with the existing `test/load-to-stock` and
  `test/stock-adjustment` harness; no live services.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: owner chat 2026-11-30 "แก้ INV-20261130-001 เเก้โดยการถ้าสินค้าload นั้น โดยดึงไป stockadjust เเล้วไม่ควรเเก้ใบload นั้นได้" (owner chose the in-use rule; recorded as ADR-0052 D9 note + ADR-0059 D4)
- Approval date: 2026-11-30
- Separate approved SA bundle/revision, if required:

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: inventory:lockLoadStocks:in-use-rule-misses-adjust-movement
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none (pass 1 succeeded)
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | backend / `4abf342` + diff sha256 `83e83f6ae69214f4` | Confirmed: IT-SAJ-B11 without the new clause returns `inUse = []` after an applied adjustment. | `APPLIED_ADJUSTMENT` (`stock_adjustment_line.applied_version IS NOT NULL`) OR-ed into the post-lock read of `lockLoadStocks` (tx0 edit/delete + saga tx1), Load detail `in_use`; applied adjustment doc numbers added to detail and 409 `holders` (`stock-adjustment`); FE label. Drafts/pending do not count; reversal frees the Load. | IT-SAJ-B11 fail -> pass; inventory full suite 276/0; FE load-to-stock + own-stock 80/80; tsc + ESLint clean | sec-auditor + security-auditor clear |

- Assigned owner and start date: backend (frontend label), 2026-11-30, branch `fix/30-11-26-inv`
- Changed files / implementation revision: `backend-api-inventory/src/modules/stock/{stock,holds}.ts`, `src/modules/load-to-stock/read.ts`, `frontend/src/features/load-to-stock/api.ts`; tests IT-SAJ-B11 and `frontend/test/trade-document/own-stock.integration.test.ts`; ADR-0052 D9 note, ADR-0059 D4.
- Checks performed, results, and limitations: disposable PostgreSQL 18.6 (tmpfs); owner URL only. IT-SAJ-B11 covers draft, applied, detail inUse/holders, HTTP delete 409, release after reversal, price-only. Load PUT and saga tx1 share `lockLoadStocks` (code trace, not a separate test). Frontend `tsc` not run.
- Follow-up auditor and verification evidence: sec-auditor and security-auditor on diff `83e83f6ae69214f4`, 2026-11-30: clear, acceptance criteria met, no new ticket.
- Remaining risk or reopened validation gap: advisory only — (1) a line with no quantity/price difference is not applied, so a confirming count does not lock the Load (consistent with the recorded rule); (2) once an adjusted stock moves again, `reverseAdjust` refuses STOCK_ADJUSTMENT_IN_USE, so the Load stays locked (follows from the owner rule); (3) holders do not filter stock status (display only).
- Completion report under document/task/done/:
- Final status / date: resolved, 2026-11-30
