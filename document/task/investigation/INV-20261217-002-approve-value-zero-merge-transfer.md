# INV-20261217-002 — Approve Center: Merge/Split and Transfer Location rows show Value 0.00 THB and no Merge/Split detail

## Tracking

- Ticket revision: 1
- Status: resolved
- Owner: frontend. The backend owns the alternative that adds a field (SA decision).
- Priority: awaiting user review. The tester's view is **medium**: an approver may approve without opening a document that looks worthless.
- Auditor / mode / run ID: manual-tester, customer check through the dev app (headless Chrome, 1920 × 1080), 2026-12-17. The owner asked to open this ticket on 2026-12-17.
- Source commit, dirty paths, and relevant content hashes: branch `test/17-12-26-manual-test` at `51285d4` (origin/dev), clean tree.
- Category: hardening. A functional defect found by manual testing, with no security impact.
- Verdict: not-applicable
- Date and audit scope: 2026-12-17; Approve › Merge/Split Stock (MS-1, MS-2) and Approve › Transfer Location (ST-2, ST-3).
- Related ticket / root-cause fingerprint: report [2026-12-17-merge-split-transfer-location](../../testing/user-check/2026-12-17-merge-split-transfer-location.md), finding P-2. Fingerprint `approve-value-zero-merge-transfer`.

## Evidence and impact

- Affected files and line numbers:
  - `frontend/src/features/approve-center/inventory.ts:69-70`, in `toPendingItem`: `grandTotal: item.value ?? item.valueBase ?? "0"`. With neither field present, the row shows "0.00 THB".
  - The pending rows of `merge-split` and `stock-transfer-location` carry no `value` or `valueBase`:
    - `document/apps/backend/inventory/merge-split/api-contract.md:69`;
    - `stock-transfer-location/api-contract.md:68`;
    - `backend-api-inventory/src/modules/{merge-split,stock-transfer-location}/read.ts` `approvalPending`.
  - The Merge/Split row's Detail is "—". The row has no mode or stone, and `partyName` is "".
- Observed:

| Doc | Real cost moved | Approve list Value | Detail |
|---|---|---|---|
| MS-1, Split | 800.00 THB | 0.00 THB | — |
| MS-2, Merge | 30,600.00 THB | 0.00 THB | — |
| ST-2 | 200.00 THB | 0.00 THB | Ref. + "1 line" |

- Impact: misleading review information, with no data error. The approver sees "0.00 THB" for documents that convert or move real stock.

## Proposed work

- Allowed code scope and assigned implementation role: frontend, `features/approve-center/{inventory.ts,model.ts}`, row rendering, and tests.
- Suggested remediation (owner chooses):
  1. **Frontend only, no contract change.**
     - Show "—" in Value when the row has no value, rather than 0.00.
     - For Merge/Split, show the mode ("Split · 1 → 2", "Merge · 2 → 1") in Detail. This needs the existing `mode`, `sourceCount` and `resultCount` fields of the Merge/Split pending row.
  2. **Additive response field.** The pending rows return the cost moved, in the company currency (`valueBase`). The Approve Center shows it. This is a contract change, so SA approval is needed.
- SA design / contract / flow / dependency change needed: none for option 1; option 2 is additive (SA decision).
- Acceptance criteria:
  - No Merge/Split or Transfer row shows "0.00 THB" unless the moved value really is zero.
  - Merge/Split rows say Split or Merge.
  - Tests cover both menus.
- Safe verification plan and prerequisites: on the dev stack, send a test Split, Merge and Transfer, then open both Approve menus.

## User selection and approval

- Approved ticket revision: 1, option 1 (frontend only)
- Actual user instruction / approval evidence: "P-2 เลือกแบบ 1" (owner, 2026-12-17)
- Approval date: 2026-12-17
- Separate approved SA bundle/revision, if required: not required. This uses the existing `mode`, `sourceCount` and `resultCount` of the approved merge-split pending row.

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: `approve-value-zero-merge-transfer`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none (pass 1 succeeded)
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend / `test/17-12-26-manual-test` after 51285d4 | Rows with no `value`/`valueBase` fell back to "0"; Merge/Split `partyName` is "" and the schema dropped `mode` | Fallback "" renders "—"; schema keeps `mode`/`sourceCount`/`resultCount`; Detail shows "Split · 1 → 2 stocks" / "Merge · 2 → 1 stock" | unit tests + full frontend suite: pass | resolved |

- Assigned owner and start date: frontend, 2026-12-17
- Changed files / implementation revision (uncommitted):
  - `frontend/src/features/load-to-stock/types.ts`: `pendingItemSchema` gains the optional `mode`, `sourceCount` and `resultCount`.
  - `frontend/src/features/approve-center/inventory.ts`: `mergeSplitDetail`; `toPendingItem` uses it for the merge-split party name, and the `grandTotal` fallback is now "".
  - `frontend/src/features/approve-center/components/ApprovalTable.tsx`: an empty value shows "—".
  - New `frontend/test/approve-center/inventory-pending-value.test.ts`.
- Checks performed, results, and limitations:
  - The new tests pass 3/3.
  - The full frontend suite passes 2355/2356. The one failure is the pre-existing CRLF `toast.test.ts` UT-TOAST-08.
  - tsc and ESLint are clean.
  - Not checked live: no Merge/Split or Transfer document was pending on dev after the 2026-12-17 manual test.
  - The Transfer preview modal still has `grandTotal "0"` (`inventory.ts` stockTransferPreview), but the modal hides an equal grand total. Not in this ticket's scope.
- Follow-up auditor and verification evidence: sec-auditor + security-auditor pre-handoff review (outcome appended below).
- Remaining risk or reopened validation gap: the row value itself is still unknown (option 2, a backend `valueBase`, was not chosen).
- Completion report under document/task/done/: none
- Final status / date: resolved / 2026-12-17

## sec-auditor — pre-handoff review, 2026-12-17
- clear (focused, static, uncommitted diff on base 51285d4): new fields are zod-validated (mode enum, int counts) and rendered as React text only; the "—" and Detail string are built from constants and numbers, with no HTML sinks, URLs or new requests. The "" grandTotal fallback is guarded in ApprovalTable. No new security issues. Tests and live checks were not run, by instruction.

## security-auditor — pre-handoff review, 2026-12-17

- Scope: uncommitted frontend diff on test/17-12-26-manual-test (base 51285d4): `load-to-stock/types.ts`, `approve-center/inventory.ts`, `ApprovalTable.tsx`, new `inventory-pending-value.test.ts`. Read-only static review; no suites run.
- Schema: `mode` is `z.enum(["SPLIT","MERGE"]).optional()`; `sourceCount` and `resultCount` are `z.number().int().optional()`. All are validated and typed. No unvalidated string enters the new Detail text, which is built only from the enum label and integers.
- Rendering: `mergeSplitDetail` output goes into `party.name` and is rendered as a React text node. No `dangerouslySetInnerHTML` exists in approve-center. The "—" branch compares to the literal `""` and renders a constant.
- Empty `grandTotal`: the row value is only read at `ApprovalTable.tsx:234` (guarded) and mapped at `model.ts:156`. No sort, bulk-confirm or export uses it. The preview modal uses `view.totals.*`, which is separate and unchanged.
- Result: clear. No finding or ticket. Hardening: none required.
- Limits: static review only; `lineValue` and `format.money` were not tested with `""`, but the table never calls them with it.
