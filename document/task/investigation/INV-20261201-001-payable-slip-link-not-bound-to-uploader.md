# INV-20261201-001 — Payable slip can be linked by a user other than its uploader

## Tracking

- Ticket revision: 1
- Status: pending-review
- Owner: backend
- Priority: awaiting user review
- Auditor / mode / run ID: sec-auditor / focused pre-handoff review (guidance mode) / no full-audit run
- Date and audit scope: 2026-12-01 to 2026-12-02; Payable change (ADR-0061, SA rev 2): `backend-api-master/src/payable/**`, migration `20261201090000_payable`, shared wiring (main.ts slip route, master router, authorization, approval registry/service, purchase.service, document-engine, common/errors), `frontend/src/features/payable/**`, approve-center payable preview, `docker/nginx/gms-dev.conf`
- Source commit, dirty paths, and relevant content hashes: branch `feat/01-12-26-payable` on `b516c29`, uncommitted working tree; `git diff -- backend-api-master frontend docker | sha256sum` = `d994f6bcff0fd4f7cf4e182c78dbffaf528002388d1932518afc236791e68d2d`
- Related ticket / root-cause fingerprint: `payable.checkSlips` does not bind an unlinked slip to its uploader (`stored_files.created_by`)
- Category: hardening
- Verdict: not-applicable

## Evidence and impact

- Affected files and line numbers:
  - `backend-api-master/src/payable/payable.service.ts:571-583` (`checkSlips`): accepts any ready `payable.slip` file not linked to another payable. It does not check `f."created_by"`.
  - `backend-api-master/src/payable/payable-slip.public.controller.ts:78-82` (`streamSlip`): an unlinked slip is readable only by its uploader. A linked slip is readable by any `payable:VIEW` holder.
  - `document/apps/backend/master/payable/authorization.md` (row `GET /api/v1/payable/slips/{fileId}`): "an unlinked slip only by its uploader".
- Attacker prerequisites and reachable entry point: an authenticated user with `payable:ADD` or `payable:EDIT` plus CSRF. They must also know the `fileId` of another user's uploaded slip that is not linked yet. `payable.create` / `payable.update` accept it as `payments[n].slipFileId`.
- Concrete trust boundary and source-to-sink trace: client `slipFileId` goes to `checkSlips`, which checks only source type, ready status and "not linked elsewhere". Then `writeChildren` inserts `payable_payment.slip_file_id`. After that, `streamSlip` treats the file as `linked`, so every VIEW holder can read it. The unique index `payable_payment_slip_key` then makes the real uploader's own save fail with `invalid_reference`.
- Observed impact and independent verification evidence: static trace only. The id is a server-generated UUIDv7, returned only to the uploader, and has about 74 random bits. It cannot be enumerated in practice. Both users already hold payable grants, and a linked slip becomes visible to VIEW holders anyway. So this is a gap against the stated design invariant, not a confirmed exploitable vulnerability. The worst realistic effect is that a leaked id lets someone link or "claim" another user's slip and block it.
- Missing validation fact / capability (if any): none needed for the hardening recommendation. No runtime test was executed (read-only review).
- Sanitized evidence sufficient for owner review: yes (file/line references above; no payloads).
- Raw report/run links: none (focused review, no run tree).

## Proposed work

- Allowed code scope and assigned implementation role: backend, `backend-api-master/src/payable/payable.service.ts` (`checkSlips` and its call sites) and `backend-api-master/test/payable/**`.
- Suggested remediation: in `checkSlips`, accept a slip only if it is already linked to this payable (`payableId` matches), or if it is unlinked and `f."created_by"` equals the acting user. Pass the actor id from `create` / `update`. `submit` re-checks only slips already stored on this payable, so it keeps the current rule. Use the existing `invalid_reference` error. This needs no contract change.
- SA design / contract / flow / dependency change needed: no. It enforces the existing authorization.md rule on the write path.
- Acceptance criteria: create/update with an unlinked slip uploaded by a different user returns `PAYABLE_REFERENCE_INVALID` (`payments.N.slipFileId`, `invalid_reference`). The uploader's own unlinked slip and slips already on this payable still pass. Existing payable tests stay green.
- Safe verification plan and prerequisites: a unit test in `payable.service.test.ts`, plus a DB integration case in `payable.db.integration.test.ts` with two actors.

## User selection and approval

- Approved ticket revision:
- Actual user instruction / approval evidence:
- Approval date:
- Separate approved SA bundle/revision, if required: not required

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint:
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 0
- Active pass: none
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|

- Assigned owner and start date:
- Changed files / implementation revision:
- Checks performed, results, and limitations:
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap:
- Completion report under document/task/done/:
- Final status / date:
