# INV-20261204-001 — Payable / Receivable manual-test findings (P-1…P-8)

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-04 (pass 1; P-1…P-5, P-7, P-8 fixed; P-6 partly fixed — see remaining risk); both pre-handoff reviews clear
- Owner: frontend (P-1…P-3, P-5…P-8; shared `features/settlement/**`); infra (P-4 Nginx receivable slip location, the deferred INF-RC-001); backend only if P-6 needs the stored file name returned (additive field)
- Priority: P-1 first (wrong money amounts), then P-2…P-8
- Auditor / mode / run ID: manual-tester, customer-perspective UI run through the dev app (headless Chrome), 2026-12-04
- Date and audit scope: 2026-12-04; Payable `/account/payable`, Receivable `/account/receivable`, O/S Receivable `/account/account-outstanding/receivable`
- Source commit, dirty paths, and relevant content hashes: branch `fix/04-12-26-inv` at origin/dev `d7c6759` (two INV status edits only)
- Related ticket / root-cause fingerprint: report [2026-12-04-payable-receivable-os-receivable](../../testing/user-check/2026-12-04-payable-receivable-os-receivable.md); TODOs [payable](../todo/payable.md) FE-PA-012, [receivable](../todo/receivable.md) FE-RC-012 / INF-RC-001, [os-receivable](../todo/os-receivable.md) FE-OR-011
- Category: hardening (functional defects found by manual testing; no security impact)
- Verdict: not-applicable

## Evidence and impact

Reproduction steps are in the report. Summary:

| ID | Finding | Impact |
|---|---|---|
| P-1 | Clicking inside a Paid / Received field that shows `0.00` puts the caret before `0.00`; typing `100` gives `1,000.00` (Payable and Receivable) | **Serious** — an amount 10× too large is easy to save |
| P-2 | Bank empty + payment split mismatch: toast says "2 things to fix" but the Bank field shows no "Enter the bank." message | Medium |
| P-3 | "Add method" menu does not close on Esc or outside click | Minor |
| P-4 | Receivable refuses slips above ~256 KB (Nginx default; the 6m location INF-RC-001 was deferred) while the UI promises "up to 5 MB" | Minor, misleading |
| P-5 | Paid above outstanding shows a negative Balance labelled "settled" until Save | Minor |
| P-6 | After Save, the slip's file name shows as "slip.png" | Minor |
| P-7 | Outstanding Payable / Receivable button looks enabled before a vendor / customer is chosen; no "Choose a vendor first." tooltip | Minor |
| P-8 | Date inputs cut the year ("04/12/202") in the Bank Date & Time and O/S Receivable range | Minor |

Out of scope (not in this ticket): Sale approve confirmation "Its 0 items are recorded as sold"; P-9 rounding (follows ADR-0061 D3, owner to confirm).

## Proposed work

- Allowed code scope and assigned implementation role: frontend `frontend/src/features/{settlement,payable,receivable,os-receivable}/**` and the shared date / money input components they use (additive, regression-tested); infra `docker/nginx/gms-dev.conf` one location `^~ /api/inventory/v1/receivable/slips` with `client_max_body_size 6m`, mirroring the Payable slip block; backend only an additive slip `filename` read field if P-6 cannot be fixed client-side.
- Suggested remediation: P-1 select-all / caret-to-end on focus of a zero money value (or empty display for 0); P-2 run every field rule on Save so each problem shows inline and the toast count matches; P-3 close on Esc / outside click; P-4 add the deferred Nginx location so the 5 MB promise is true; P-5 show over-paid rows as an error ("More than outstanding") with no "settled" label; P-6 keep and show the original file name; P-7 disabled style + tooltip; P-8 widen / fix the date display so the 4-digit year is visible.
- SA design / contract / flow / dependency change needed: none (P-4 is the already-approved INF-RC-001; a slip filename field, if needed, is additive).
- Acceptance criteria: each P-n reproduction from the report no longer reproduces; unit/integration tests cover P-1, P-2, P-3, P-5, P-7, P-8; existing Payable / Receivable / O/S Receivable tests still pass; Nginx `nginx -t` ok and a 5 MB receivable slip accepted in dev.
- Safe verification plan and prerequisites: full frontend vitest, tsc, ESLint; dev Nginx config test + reload; optional manual-tester re-run of P-1…P-8.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: owner chat 2026-12-04 "เปิด INV แล้วแก้ P-1 ถึง P-8 เลย"
- Approval date: 2026-12-04
- Separate approved SA bundle/revision, if required: not required

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: P-1…P-8 of the 2026-12-04 manual test
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: 1
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend (pass 1), branch `fix/04-12-26-inv` on origin/dev `d7c6759`; infra P-4 Nginx block by parent | P-1 the focused money box showed the raw "0.00", so a click before it prepended digits. P-2 the split issue sat on path `payments`; the resolver's `toNestErrors` then replaced (or turned into an index-keyed object) the nested `payments.N.bankName` errors, so `paymentErrorMap` found nothing. P-3 the menu had no dismiss listeners. P-5 Balance sub text was `> 0 ? left : "settled"` and the over check ran only on Save. P-6 the stored file keeps only the storage-key name (`stored_files.filename` = key basename, both services), so the client named it `slip.png`. P-7 the `dark` button variant has no disabled style and the disabled button swallowed hover. P-8 date box width (Bank: squeezed by the `w-full` time box; O/S Receivable: 110px − 40px calendar button) | P-1 `MoneyInput` starts empty when focused on a zero amount (`focusText`), untouched blur keeps the value. P-2 balance issue moved to `paymentSplit` (`BALANCE_ERROR_KEY`); `paymentErrorMap` also reads index-keyed objects. P-3 Add method uses the shared `useDismiss` (Esc → focus back, outside mousedown). P-5 row message "Paid/Received can't be more than the outstanding X." shown at once (`rowMessage`), Balance sub text "More than outstanding" in red (`balanceLabel`), never "settled". P-6 client-side: upload name remembered per file id (`rememberSlipName`, ≤50 entries, sessionStorage optional) and used by `fromSavedPayments`; no backend change. P-7 `PICKER_BUTTON_DISABLED` grey disabled style + `pointer-events-none` so the wrapper tooltip shows; title also on the button. P-8 Bank date box fixed `w-[150px]`, time box `flex-1`; O/S Receivable range boxes `w-[132px]`; shared `DateInput` unchanged. P-4 copy confirmed: Receivable uses `SLIP_INVALID` "Use a JPEG or PNG up to 5 MB." with the 5 MB client limit | Full frontend vitest 200 files / 1,843 tests pass; `tsc --noEmit` no source errors (only stale generated `.next/types/validator.ts` entries, pre-existing); `eslint .` 0 errors (2 pre-existing warnings in `auth/login-form.tsx`). Not verified in a browser (no DOM test environment; no manual re-run) | Pass 1 succeeded on automated checks; awaiting sec-auditor + security-auditor on this revision and optional manual-tester re-run of P-1…P-8 |

- Assigned owner and start date: frontend + infra, 2026-12-04, branch `fix/04-12-26-inv`
- Changed files / implementation revision: pass 1 (uncommitted on `fix/04-12-26-inv`): `frontend/src/features/settlement/components/money-input.tsx` (P-1), `settlement/form.ts` + `settlement/page-helpers.ts` (P-2, P-7 helpers), `settlement/components/payment-methods-panel.tsx` (P-3, P-8), `settlement/components/settlement-table.tsx` (P-5), `settlement/slip.ts` + `settlement/components/slip-attachment.tsx` (P-6), `payable/components/PayablePage.tsx` + `receivable/components/ReceivablePage.tsx` (P-7), `os-receivable/components/filters.tsx` (P-8); tests `frontend/test/settlement/inv-20261204-001.test.ts`, `frontend/test/settlement/add-method-dismiss.test.ts` (new), `test/payable/payable-page.integration.test.ts`, `test/receivable/receivable-page.integration.test.ts`, `test/receivable/form.test.ts` (updated). No backend change. Infra (parent): `docker/nginx/gms-dev.conf` P-4.
- Checks performed, results, and limitations: frontend `npx vitest run` 200 files / 1,843 tests pass (new: P-1 focus text, P-2 resolver → inline Bank error + count 2 with and without registered names, P-3 Esc / outside click / cleanup / wiring, P-5 label + immediate row message + render, P-6 name memory / reload / bounded / blocked storage, P-7 disabled style + tooltip on both pages, P-8 widths); `npx tsc --noEmit` no errors in source (stale `.next/types` generated entries only); `npx eslint .` 0 errors. Limitations: no DOM test environment, so focus / Esc / outside click are tested through the logic and hook with a fake document; not re-run in the browser. P-6 name is per browser tab session: another user, browser or tab still sees "slip.png"/"slip.jpg" because neither service stores the original name; a durable fix needs the upload to store the (sanitized) original name and return it (write-path change, needs SA/owner decision).
- Follow-up auditor and verification evidence: security-auditor (focused, read-only, 2026-12-04) on `git diff -- frontend docker` sha256 prefix `b5e505980307291c` — **clear, no vulnerability**. P-1 `money-input.tsx:13,42-53`: focus never calls `onValueChange`; untouched blur keeps the value; paste/typing go through `sanitizeDecimal` (2 dp). P-2 `form.ts:366-372`: balance issue still raised by the resolver (Save blocked), toast count comes from `validate*` not resolver errors, `paymentErrorMap` (`page-helpers.ts:20-29`) only reads own numeric keys. P-3 `useDismiss` removes both document listeners on close/unmount. P-6 `slip.ts:35-68`: Map store (no prototype keys), try/catch parse, type checks, ≤50 entries × ≤255 chars, name only rendered as React text/aria and never sent to the API (`toPaymentInputs` sends `slipFileId` only). P-4 `gms-dev.conf:176-180`: `^~` prefix (longer than `/api/inventory/`) mirrors sibling slip/photo blocks incl. backslash guard; backend keeps `photoCap` on `/receivable/slips` and `jsonCap` elsewhere (`backend-api-inventory/src/app.ts:136-143`). Advisory hardening H-1 (category hardening, verdict not-applicable, owner frontend, optional): original slip file names stay in tab `sessionStorage` / module memory after sign-out (`slip.ts:31-33,61`); consider clearing `gms.settlement.slipNames` on sign-out. File names may carry personal data — privacy overlap for compliance-auditor, no legal conclusion. Limits: not run in a browser; no live services contacted. sec-auditor (focused, 2026-12-04) on the same prefix `b5e505980307291c` — **clear**, no ticket (file names render as React text, never sent; money input cannot commit a wrong/blank amount; Nginx 6m only on `/api/inventory/v1/receivable/slips`).
- Remaining risk or reopened validation gap: P-6 partial — the original slip file name is remembered only in the uploading browser tab; other users / tabs still see `slip.png` because neither backend stores the uploaded name (a lasting fix changes both upload endpoints → owner/SA decision). Optional hardening H-1 (security-auditor): clear remembered names on sign-out. No browser re-run of P-1…P-8 yet (manual-tester recommended). Production Nginx profile still absent (INV-20261021-011).
- Completion report under document/task/done/:
- Final status / date: resolved, 2026-12-04
