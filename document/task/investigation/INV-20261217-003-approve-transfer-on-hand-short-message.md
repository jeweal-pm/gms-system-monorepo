# INV-20261217-003 — Approve Center: a Transfer whose stock is no longer on hand fails with only "Try again"

## Tracking

- Ticket revision: 1
- Status: resolved
- Owner: frontend
- Priority: awaiting user review. The tester's view is **medium**: the approver is told to retry something that can never succeed, and is not told which stock is short.
- Auditor / mode / run ID: manual-tester, customer check through the dev app (headless Chrome, 1920 × 1080), 2026-12-17. The owner asked to open this ticket on 2026-12-17.
- Source commit, dirty paths, and relevant content hashes: branch `test/17-12-26-manual-test` at `51285d4` (origin/dev), clean tree.
- Category: hardening. A functional defect found by manual testing, with no security impact.
- Verdict: not-applicable
- Date and audit scope: 2026-12-17; Approve › Transfer Location, ST-3 after MS-1 had split the same stock.
- Related ticket / root-cause fingerprint: report [2026-12-17-merge-split-transfer-location](../../testing/user-check/2026-12-17-merge-split-transfer-location.md), finding P-3; related to P-4 in the same report. Fingerprint `approve-transfer-on-hand-short-message`.

## Evidence and impact

- Steps:
  1. MS-1 (Split of all 4 pcs of 5747032) is pending.
  2. ST-3 moves 1 pc of 5747032. It is saved and sent; the Transfer picker still lists held stock (P-4).
  3. Approve MS-1, then approve ST-3.
- Server: `409 STOCK_TRANSFER_EXCEEDS_ON_HAND` "Some stocks no longer have enough on-hand quantity", with `details.lines[0]` `{rowPath: "lines.0", onHandPcs: 0, onHandWeightCt: "0.000"}`. Correct: nothing moved.
- Screen: toast "Couldn't approve ST-3. Try again." and the same "Couldn't approve. Try again." under the row's buttons.
- Affected file:
  - `frontend/src/features/approve-center/model.ts:339-363`, `actionFailure`.
  - Only `*_PENDING_SHORT` / `*_OUTSTANDING_SHORT` get a stock message (`:345-348`). `*_EXCEEDS_ON_HAND` falls through to the generic "Try again" (`:363`).
- Impact: the approver retries or gives up without knowing to Reject or to send the document back. The stock itself is safe.
- Not checked:
  - Other inventory refusal codes that may also fall through, for example Merge/Split source-short codes and Stock Adjustment codes.
  - The implementer should list them from the inventory error-handling docs.

## Proposed work

- Allowed code scope and assigned implementation role: frontend, `features/approve-center/model.ts` (`actionFailure`) and its tests.
- Suggested remediation:
  - Map `*_EXCEEDS_ON_HAND`, and any other inventory "not enough stock" codes, to a stock message with `link: true`, in the same way as `_PENDING_SHORT`. For example: "Some stocks no longer have enough on hand. Open the document to send it back or reject it."
  - Refetch the list so the row reflects the current state.
- SA design / contract / flow / dependency change needed: no. The codes are already in the approved contracts.
- Acceptance criteria:
  - Approving a Transfer, or another inventory document, that is short of stock shows a stock-specific message and a way to open the document, never a bare "Try again".
  - Unit tests cover each mapped code.
- Safe verification plan and prerequisites: repeat the steps above with test stock on the dev stack.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: "แก้ INV-001 กับ INV-003 ต่อเลย ค่อยตัดสินใจ INV-004 อีกที"
- Approval date: 2026-12-17
- Separate approved SA bundle/revision, if required: not required (frontend display only; no contract change)

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: `approve-transfer-on-hand-short-message`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none — pass 1 succeeded
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend / `51285d4` + working tree | `actionFailure` only knew `_PENDING_SHORT`/`_OUTSTANDING_SHORT`; other inventory stock-short codes fell to "Try again", and `*_STOCK_CHANGED` hit the `_CHANGED` rule ("changed by someone else") | `STOCK_SHORT_CODE` (`_EXCEEDS_ON_HAND`, `_EXCEEDS_REMAINING`, `_EXCEEDS_AVAILABLE`, `_SOURCE_SHORT`, `_SOURCE_UNAVAILABLE`, `_SOURCE_PENDING`, `_LINE_UNAVAILABLE`, `_STOCK_CHANGED`) → stock message + `link: true`, checked before `_CHANGED` | New unit tests pass; approve-center 160/160 with merge-split | Terminal: resolved |

- Assigned owner and start date: frontend, 2026-12-17
- Changed files / implementation revision: `frontend/src/features/approve-center/model.ts` (`STOCK_SHORT_CODE`, `STOCK_SHORT_TEXT`, `actionFailure`); new test `frontend/test/approve-center/stock-short-failure.test.ts`. Uncommitted on `test/17-12-26-manual-test`. No list refetch: the document is still pending and unchanged, same as the existing `_PENDING_SHORT` rule.
- Checks performed, results, and limitations: full frontend 2368/2369 (only the existing UT-TOAST-08 CRLF failure); tsc clean; eslint clean. ST-3 replay on the dev app not repeated.
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap: the message does not name which stock is short (details.lines is not shown); P-4 (Transfer picker lists held stock) is separate and not fixed here.
- Completion report under document/task/done/: not written (fix delivered with this record)
- Final status / date: resolved, 2026-12-17

## sec-auditor review (2026-12-17)
- Scope: working-tree diff of frontend/src/features/approve-center/model.ts (STOCK_SHORT_CODE, STOCK_SHORT_TEXT, early return in actionFailure) and frontend/test/approve-center/stock-short-failure.test.ts, focused read-only review.
- Outcome: clear. The UI text is a fixed constant. Only the domain code is matched, and the server message and details are not rendered. The regex is a single end-anchored alternation of literals with no nested quantifiers, so there is no ReDoS risk. `code` is always a string (`domainCode ?? ""`). The early return only adds a document link and does not widen what is shown. The test confirms that document-level `_CHANGED` and other codes keep their own messages.
- Limits: static review. Not run against a live inventory service.

## security-auditor review (2026-12-17)

- Scope: `git diff` of frontend/src/features/approve-center/model.ts (STOCK_SHORT_CODE, STOCK_SHORT_TEXT, early return in actionFailure) and test stock-short-failure.test.ts.
- Outcome: clear. The regex is end-anchored on `_(...)$` against a server domain code and matches only inventory stock-quantity codes. It cannot shadow PERMISSION_DENIED, FORBIDDEN, UNAUTHORIZED, CSRF_INVALID, license codes, APPROVAL_TYPE_OFF, `_STATUS_INVALID`, `_DELETED` or `_NOT_FOUND`, because none ends in the listed suffixes. `STOCK_TRANSFER_CHANGED` is not matched (tested). The message is a fixed string with no server text, details or request id echoed (no info disclosure), and it is rendered as React text. The rule adds a document link and no automatic retry. A broader `*_STOCK_CHANGED` suffix is acceptable because the UI only offers the document, and the server still enforces.
- Advisory (hardening, not a vulnerability): the regex is suffix-only, so a future unrelated code ending in `_SOURCE_PENDING` or `_STOCK_CHANGED` would also get this message. Keep new codes distinct.
- Limits: static review; backend code mapping not re-verified in this pass.
