# INV-20261209-001 — Editing a document that holds a whole own-stock row may report the lot as short

## Tracking

- Ticket revision: 1 — fix approved by owner 2026-12-09 ("งั้นแก้เลย"); corrective pass 1
- Status: **resolved** 2026-12-09 — reproduced, fixed in pass 1, verified in dev by manual-tester ([report](../../testing/user-check/2026-12-09-inv-20261209-001.md))
- Owner: backend (backend-api-inventory own-stock candidates; backend-api-master Quotation / Reserve / Memo Out edit path); frontend only if the error text changes
- Priority: medium — blocks editing a saved document, no wrong stock movement
- Auditor / mode / run ID: senior-nestjs-developer, found while implementing lot-based-stock Revision 2 (2026-12-08)
- Date and audit scope: 2026-12-09; own-stock lot pickers and re-validation on save of Quotation, Reserve, Memo Out (and Sale own-stock lines)
- Source commit, dirty paths, and relevant content hashes: branch `fix/08-12-26-ui-bug` (uncommitted lot rev 2, `git diff` prefix d330ceb8f70f75f0)
- Related ticket / root-cause fingerprint: ADR-0055 (lot-based stock) Revision 2; [todo/lot-based-stock.md](../todo/lot-based-stock.md)
- Category: functional defect (pre-existing, made more likely by Revision 2)
- Verdict: not-applicable (no security impact)

## Evidence and impact

- The inventory own-stock candidate read leaves out a Stock ID whose on-hand is 0 because **this same document** already holds all of it.
- When the user edits and saves such a document, the lot's available quantity is counted without the document's own hold, so the save can fail as "short" / unavailable although nothing else took the stock.
- Revision 2 merges several Stock IDs into one lot, so a lot more often contains a Stock ID fully held by the document being edited; the problem appears more often.
- Reproduction (confirmed 2026-12-09): Reserve approval **Off**; Reserve RS-9 holds all of own-stock lot MT-2026-12-04-E2E-L2 (1 pc / 0.50 ct, SAFE1) → Edit → change Ref only → Save → toast **"Row 1: this lot has nothing left"**, 3 of 3 tries; stored data unchanged. A Draft (no hold) saves fine; with approval On an approved Reserve is read-only, so the bug needs approval Off (save = approve + hold). RS-9 is kept for verifying the fix. Quotation / Memo Out not re-tried.

## Proposed work

- Allowed code scope and assigned implementation role: backend — include rows held by the document being edited (pass the document id / its holds to the candidate read and add them back to available), in inventory `src/modules/stock/lots.ts` / own-stock candidates and the master callers; tests.
- Suggested remediation: candidate query takes `excludeHoldsOf: { documentType, documentId }` (or the master sends its current holds) and treats them as available for that document only.
- SA design / contract / flow / dependency change needed: **yes, small** — the internal master→inventory candidates contract gains an optional field; needs SA note + owner approval of the ticket revision.
- Acceptance criteria: editing a saved Quotation / Reserve / Memo Out / Sale that holds a whole Stock ID saves without a false "short"; another document still cannot take the held stock.
- Safe verification plan and prerequisites: DB integration on disposable PostgreSQL; reproduction above in dev.

## User selection and approval

- Approved ticket revision:
- Actual user instruction / approval evidence:
- Approval date:
- Separate approved SA bundle/revision, if required:

## Implementation and resolution

- Selected work ID / root-cause fingerprint:
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 0
- Active pass:
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite:
- Reopen evidence and explicit selection:

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|

- Assigned owner and start date:
- Changed files / implementation revision:
- Checks performed, results, and limitations:
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap:
- Completion report under document/task/done/:
- Final status / date:

## Fix (pass 1, 2026-12-09)

- Root cause: master already adds the document's own holds back (`candidatesOf`), but inventory `lotCandidates` dropped stocks with 0 on hand, so a stock held in full by the edited document never reached master.
- Change: `POST /internal/v1/master/stock/lots` takes optional `heldIds`; inventory also lists those `ACTIVE` stocks with 0 on hand. Master sends the document's held stock ids from `completeOwnLotLines` / `planOwnLots` (Reserve, Memo Out; Quotation holds nothing). Files: inventory `src/internal/master-routes.ts`, `src/modules/stock/lots.ts`; master `src/inventory-client/inventory-client.ts`, `src/trade-document/own-lot-lines.ts`; contract note in [api-contract.md](../../apps/backend/shared/lot-based-stock/api-contract.md).
- Tests: master UT-INV-20261209-001 (held → saves and plans; no holds → STOCK_LOT_UNAVAILABLE / short); inventory IT-INV-20261209-001 on disposable PostgreSQL (listed only when named; other lot / reversed stock never). Full suites: inventory 420 passed / 13 skipped; master 1063 passed (one company-logo DB test failed once under parallel load, passes alone; unrelated). Both typecheck clean.
- Dev verification 1 (manual-tester, 15:13): edit refused with 503 `INVENTORY_UNAVAILABLE`, because inventory answered 422. Cause: in dev, the inventory process started (15:09:39) before its `tsc --watch` compile finished (15:10:02). It never reloaded, so it still ran the old strict schema, which refuses `heldIds`. This was not a code defect: the new route test UT-INV-20261209-001 (`test/internal/stock-lots-route.test.ts`) accepts the same lot key and v7 uuid. Inventory restarted at 15:21; retest pending. The negative check passed: another Reserve is not offered the held lot.
- **Deploy order:** release backend-api-inventory **before or together with** backend-api-master. A new master talking to an old inventory gets 422 on `heldIds`, and every Reserve / Memo Out own-lot save then fails as `INVENTORY_UNAVAILABLE`.
- Dev verification 2 (manual-tester, 15:21–15:23, after the inventory restart): **pass**. RS-10 was approved and held all of lot MT-2026-12-04-E2E-L2. Changing only its Ref saved without error, and the hold kept the same 1 pc / 0.50 ct. Another Reserve was not offered the lot. RS-9 and RS-10 are deleted, and Reserve approval is restored On.
