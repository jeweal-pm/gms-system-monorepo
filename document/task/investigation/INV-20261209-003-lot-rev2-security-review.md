# INV-20261209-003 — Lot Revision 2: `resolveOwnLots` resolves `OS…` keys with a non-index join (stock table scan per Sale read/save/approve)

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-09 (pass 1); sec-auditor raised the same point as advisory A1 on d330ceb8f70f75f0
- Owner: backend
- Priority: awaiting user review
- Auditor / mode / run ID: security-auditor / focused technical review (once) / n/a
- Date and audit scope: 2026-12-09; lot-based-stock Revision 2 (ADR-0055 § Revision 2, owner-approved 2026-12-08) changes in backend-api-inventory, backend-api-master, frontend
- Source commit, dirty paths, and relevant content hashes: base `8c78532`, branch `fix/08-12-26-ui-bug`, uncommitted; `git diff -- backend-api-inventory backend-api-master frontend` sha256 prefix `d330ceb8f70f75f0`
- Related ticket / root-cause fingerprint: none / `inventory.resolveOwnLots:r-cte:id::text-join`
- Category: hardening
- Verdict: not-applicable

## Evidence and impact

- Affected files and line numbers: `backend-api-inventory/src/modules/sale/own-stock.ts:44-46` (CTE `r`):
  `LEFT JOIN "inventory"."stock" st ON k."key" LIKE 'OS%' AND st."id"::text = substr(k."key", 3)`
- Callers (hot paths): `sale/read.ts:114` (Sale detail read), `sale/service.ts:214` (apply/approve re-check), `:299` (create), `:348`, `:405` (update / send).
- Concrete trace: input keys are strictly validated (`sale/schemas.ts:35` regex) and parameterized, so no injection. However, casting the uuid PK column to text (`st."id"::text = …`) prevents use of the `stock` primary-key index; PostgreSQL must seq-scan (or hash-join over) the whole `inventory.stock` table for every call that carries at least one key. The sibling helper `resolveOwnLotKeys` (`stock/lots.ts:234-243`) already does the same resolution sargably (`s."id" = ANY(${ids}::uuid[])`).
- Observed impact: cost grows with total stock history rather than with the ≤ 200 requested keys; every authenticated Sale read/save/approve pays a full-table read. Under the 4 GB RAM / 2 vCPU budget this is an avoidable CPU/IO amplification (availability/hardening), not an exploitable vulnerability; no plan/EXPLAIN was run (no live DB contacted).
- Missing validation fact: `EXPLAIN (ANALYZE)` on a production-sized `inventory.stock` to quantify.
- Other checked areas (clear): no Stock ID / allocation / `currentLotKey` reaches the browser (master keeps `currentLotKey` server-side, line `lotKey` was already browser-visible); consume path locks `FOR UPDATE … ORDER BY s."id"` (deadlock-safe), stale pre-lock key resolution fails closed (`unavailable`), inventory hold/lock stays authoritative; `duplicate_lot` enforced in inventory `normalizeSale`, `consumeOwn`, apply re-check and master `completeOwnLotLines` / `planOwnLots` before any plan/hold; migrations guard `OL` keys in both directions; error payloads carry only lot keys/limits; new frontend messages are React text with numeric row values (no XSS sink).

## Proposed work

- Allowed code scope and assigned implementation role: backend, `backend-api-inventory/src/modules/sale/own-stock.ts` (`resolveOwnLots`) and its tests.
- Suggested remediation: resolve keys with the existing `resolveOwnLotKeys` (PK `= ANY(uuid[])`) and pass the resolved keys into the CTE, or join on `st."id" = substr(k."key", 3)::uuid` restricted to regex-validated `OS` keys so the PK index is used.
- SA design / contract / flow / dependency change needed: none (same contract and results).
- Acceptance criteria: identical results for `OL` / merged `OS` / unmerged `OS` / unknown keys; query plan uses the `stock` PK index for the `OS` resolution; existing own-stock integration tests pass.
- Safe verification plan and prerequisites: run inventory sale own-stock DB integration tests locally; optional `EXPLAIN` on local test data.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: owner chat 2026-12-09 "ได้แก้ไปพร้อมปัญหาความเร็วเลย"
- Approval date:
- Separate approved SA bundle/revision, if required:

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: `inventory.resolveOwnLots:r-cte:id::text-join`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 0
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|

- Assigned owner and start date:
- Changed files / implementation revision: `backend-api-inventory/src/modules/sale/own-stock.ts` `resolveOwnLots`: join `st."id" = CASE WHEN key ~ '^OS[0-9a-f-]{36}$' THEN substr(key,3)::uuid END` (primary-key lookup, no text cast). Test-only: `test/phase2/own-stock.db.integration.test.ts` IT-LS-P2-05 accepts either concurrent winner (it assumed the 4-pc approval always won and flaked 1 in 2 runs).
- Checks performed, results, and limitations: throwaway PostgreSQL 18.6 (both schemas migrated, removed after): full inventory suite 30 files / 419 tests passed, 13 skipped; IT-LS-P2-05 3/3; `tsc` and ESLint clean. No EXPLAIN on production-size data.
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap:
- Completion report under document/task/done/:
- Final status / date: resolved, 2026-12-09
