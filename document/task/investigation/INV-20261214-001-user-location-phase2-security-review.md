# INV-20261214-001 — Location scope: legacy own-stock line hold counted again for a lot line on the same stock

## Tracking

- Ticket revision: 1
- Status: resolved (2026-12-14, pass 1 of 3)
- Owner: backend (backend-api-master)
- Priority: awaiting user review
- Auditor / mode / run ID: security-auditor / focused read-only review / no run tree
- Date and audit scope: 2026-12-14; ADR-0068 Phase 2 uncommitted diff (`git diff HEAD` plus untracked) on branch feat/14-12-26-user-location-phase2
- Source commit, dirty paths, and relevant content hashes: HEAD 016ca9d plus dirty `backend-api-master/src/trade-document/{location-scope.ts,own-lot-lines.ts,own-stock-lines.ts,lot-stock.service.ts}`, `backend-api-master/src/master/router.ts`, inventory `modules/stock/location-scope.ts` and the picker/save modules
- Related ticket / root-cause fingerprint: ADR-0068 D5 / Phase 2 contract "Save checks"; fingerprint `ul-p2-held-double-count`
- Category: vulnerability
- Verdict: needs_validation

## Evidence and impact

- Affected files and line numbers:
  - `backend-api-master/src/trade-document/own-lot-lines.ts:109-112`: the lot check allows `want <= mine`, where `mine` is everything the document holds on the lot's stocks (`held`).
  - `backend-api-master/src/trade-document/own-stock-lines.ts:84-89`: a kept legacy `ownStockId` line returns before the scope check.
  - `backend-api-master/src/trade-document/customer-stock-document.ts:376-377`: the same `held` map (all the document's holds, legacy lines included) goes to both functions.
  - `backend-api-master/src/trade-document/memo-schemas.ts:43`: the duplicate key is `o:<id>` vs `l:<lotKey>`, so a legacy line and a lot line on the same stock may coexist.
  - `own-lot-lines.ts:185` `mergeHolds` adds the legacy holds and the lot plan.
- Attacker prerequisites and reachable entry point: a scoped user with UPDATE on Reserve or Memo Out edits a document that already holds a legacy own-stock line Q at an out-of-scope location. The request keeps that line and adds a crafted lot line (`lotKey` for that stock's lot, quantity at most Q) through the tRPC update.
- Concrete trust boundary and source-to-sink trace: request lines → `completeOwnStockLines` (legacy line kept, not checked) → `completeOwnLotLines` (`mine` = held(X) = Q, so the new line passes) → `mergeHolds(legacy, plan)` → inventory `putHolds` with total 2Q on stock X.
- Observed impact and independent verification evidence: this is from static trace only. The user can take up to Q more of an out-of-scope stock, bounded by its on-hand. This breaks the rule "a new or increased line is refused".
- Missing validation fact / capability (if any): not yet run against a database. Still to confirm: (a) the update flow accepts mixed legacy and lot lines on one stock, and (b) inventory `putHolds` accepts the doubled hold.
- Sanitized evidence sufficient for owner review: yes (above).
- Raw report/run links: none.

Also reviewed, no finding:
- Every master procedure goes through the scoped base `procedure`. There is no other `t.procedure`, and no REST save path.
- The inventory pickers and saves derive location from the database.
- Fail-closed paths are covered: malformed `location_keys`, an empty scope, an older master without `locationOptions`, and master down.
- SQL is bound and the queries are bounded.

## Proposed work

- Allowed code scope and assigned implementation role: backend, `backend-api-master/src/trade-document/own-lot-lines.ts` (and its caller if needed), plus tests.
- Suggested remediation: in the scope check, take out of `mine` what kept legacy lines of the same request still hold on those stocks. Alternatively, refuse a lot line and a legacy line that name the same stock.
- SA design / contract / flow / dependency change needed: none (this enforces the existing Phase 2 contract).
- Acceptance criteria: a scoped user cannot raise the total out-of-scope hold above the stored amount by any mix of line types. A stored mixed document can still be saved unchanged.
- Safe verification plan and prerequisites: a unit test in `own-lot-lines` with `held` from a kept legacy line, plus an integration test of a Reserve update.

## User selection and approval

- Approved ticket revision:
- Actual user instruction / approval evidence:
- Approval date:
- Separate approved SA bundle/revision, if required:

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

- Selected work ID / root-cause fingerprint: ul-p2-held-double-count
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 0
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|

- Final status / date: resolved 2026-12-14. Fix in `backend-api-master/src/trade-document/own-lot-lines.ts`: the quantity that single-stock (`ownStockId`) lines of the same save still take is subtracted from the held baseline before the lot-line scope check. Test: `test/trade-document/location-scope.test.ts` "INV-20261214-001". Related sec-auditor advisory (Quotation edit refusing an unchanged out-of-scope lot line) fixed in the same pass via `storedLots` (quotation.service.ts).
