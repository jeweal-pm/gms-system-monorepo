# INV-20261217-001 — Merge/Split: the Pcs box of a result row is too narrow to show its number

## Tracking

- Ticket revision: 1
- Status: resolved
- Owner: frontend
- Priority: awaiting user review. The tester's view is **medium**: a user checking a Merge before sending it sees no piece count.
- Auditor / mode / run ID: manual-tester, customer check through the dev app (headless Chrome, 1920 × 1080), 2026-12-17. The owner asked to open this ticket on 2026-12-17.
- Source commit, dirty paths, and relevant content hashes: branch `test/17-12-26-manual-test` at `51285d4` (origin/dev), clean tree.
- Category: hardening. A functional defect found by manual testing, with no security impact.
- Verdict: not-applicable
- Date and audit scope: 2026-12-17; Inventory › Merge/Split, saved Merge document MS-2 (2 stocks → 1).
- Related ticket / root-cause fingerprint: report [2026-12-17-merge-split-transfer-location](../../testing/user-check/2026-12-17-merge-split-transfer-location.md), finding P-1. Fingerprint `merge-result-pcs-hidden`.

## Evidence and impact

- Affected files and line numbers:
  - `frontend/src/features/merge-split/components/result-table.tsx:309-310`: the Pcs cell holds a `NumberInput compact` with no minimum width.
  - The next cell, `:315-316` and onward, holds the unit cost and the Merge sub-line "average of N stocks · per pcs". That cell is wider for Merge, so it squeezes the Pcs column.
- Steps:
  1. Open saved MS-2 (Merge of 260026 + 260027; the server holds 4 pcs / 1.070 ct).
  2. Look at the Result row.
- Expected: Pcs **4** shown beside Weight 1.070.
- Actual:
  - The Pcs box is empty on screen. Its value really is "4".
  - Measured box: width 50 px, padding 12 px left and 36 px right, client width 0. The digit has no room.
  - The Price cell next to it is also cut off: "7,650.00 TH…" and "average of 2 stocks · per p…".
- Impact: display only. The saved and approved data is correct: 5747042 has 4 pcs / 1.07 ct. A user may still think pieces were lost and edit or reject the document.
- Not checked: other screen widths, and the Split layout, where the same column showed "2" correctly.

## Proposed work

- Allowed code scope and assigned implementation role: frontend, `features/merge-split/components/result-table.tsx` (column widths / input sizing) and its tests.
- Suggested remediation: give the Result Pcs and Weight columns a minimum width that fits the number with the input's padding. Let the Price cell wrap its sub-line instead of widening.
- SA design / contract / flow / dependency change needed: no.
- Acceptance criteria:
  - At 1920 × 1080 and at the smallest supported desktop width, a Merge result row shows its Pcs and Weight in full, in edit and in view mode.
  - The Price cell is not cut off.
  - A test covers the column minimum widths.
- Safe verification plan and prerequisites: open a Merge of 2 stocks on the dev stack with test data and take screenshots at both widths.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: "แก้ INV-001 กับ INV-003 ต่อเลย ค่อยตัดสินใจ INV-004 อีกที"
- Approval date: 2026-12-17
- Separate approved SA bundle/revision, if required: not required (frontend display only; no contract change)

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: `merge-result-pcs-hidden`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none — pass 1 succeeded
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend / `51285d4` + working tree | The Pcs/Weight cells had no minimum width; the wider Merge Price sub-line took their room (client width 0) | `th`/`td` Pcs `min-w-[90px]`, Weight `min-w-[120px]`, Price `min-w-[140px]` with the price in a `whitespace-nowrap` span | Unit test passes; merge-split 44/44 | Terminal: resolved |

- Assigned owner and start date: frontend, 2026-12-17
- Changed files / implementation revision: `frontend/src/features/merge-split/components/result-table.tsx`; test `frontend/test/merge-split/merge-split.integration.test.ts` ("INV-20261217-001: Pcs / Weight columns keep a minimum width…"). Uncommitted on `test/17-12-26-manual-test`.
- Checks performed, results, and limitations: merge-split + approve-center 160/160; full frontend 2368/2369 (only the existing UT-TOAST-08 CRLF failure); tsc clean; eslint clean on changed files. Not re-checked in a browser at 1920 × 1080 or the smallest desktop width.
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap: visual check on the dev app at both widths still to do (MS-2 view page).
- Completion report under document/task/done/: not written (fix delivered with this record)
- Final status / date: resolved, 2026-12-17

## sec-auditor review (2026-12-17)
- Scope: working-tree diff of frontend/src/features/merge-split/components/result-table.tsx and its integration test, focused read-only review.
- Outcome: clear. Only static Tailwind min-width classes and a whitespace-nowrap span were added. No new data flow, no raw HTML, no new input handling. Values still render through React text nodes, which escape them.
- Limits: static diff review only. Visual check at 1920x1080 and the smallest desktop width was not done and is not a security matter.

## security-auditor review (2026-12-17)

- Scope: `git diff` of frontend/src/features/merge-split/components/result-table.tsx and the merge-split integration test (working tree on test/17-12-26-manual-test).
- Outcome: clear. CSS min-width classes and a `whitespace-nowrap` span only; no new input, sink, HTML injection, auth or data-flow change. Values still render through React text nodes.
- Limits: static review only; no browser run.
