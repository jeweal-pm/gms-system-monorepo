# INV-20261021-012 — Login form can submit credentials in the URL

## Tracking

- Ticket revision: 1
- Status: resolved
- Owner: frontend
- Priority: high; credentials may be exposed in browser history and proxy access logs
- Auditor / mode / run ID: scoped read-only code and runtime diagnosis; no full audit
- Date and audit scope: 2026-10-21; login form SSR and active local Nginx ingress
- Source commit, dirty paths, and relevant content hashes: `7cf2be9`; clean source at inspection
- Related ticket / root-cause fingerprint: `frontend-login-native-form-default-get`
- Category: vulnerability
- Verdict: confirmed
- Vulnerability severity: high

## Evidence and impact

- Affected files and line numbers:
  - `frontend/src/features/auth/login-form.tsx:97` renders the login `<form>` without an explicit `method` or `action`.
  - `frontend/src/features/auth/login-form.tsx:115,122` renders named `username` and `password` inputs.
  - `docker/nginx/gms-dev.conf:73-75` forwards general page requests to the frontend.
- Attacker prerequisites and reachable entry point: a login form submission occurs before client hydration or while its submit handler is unavailable (for example, JavaScript fails or is delayed). Browsers default a form without `method` to GET.
- Concrete trust boundary and source-to-sink trace: server-rendered `/login` contains `<form class="..." noValidate="">` with named username/password inputs and no method; native form submission therefore serializes both values into the query string. Runtime response inspection confirmed those SSR attributes without printing any input values. Active Nginx configuration uses the default `main` access log format with `"$request"` and writes `/var/log/nginx/access.log`, which records the request URI including query arguments.
- Observed impact and independent verification evidence: the code path is confirmed; no actual credential-bearing GET request or credential value was captured. Normal hydrated submission calls `authClient.signIn.username(...)`, but that does not protect the pre-hydration native fallback.
- Missing validation fact / capability (if any): confirm whether a user has previously submitted the form in the fallback state; do not inspect or copy any sensitive browser history/log values as part of this record.
- Sanitized evidence sufficient for owner review: SSR form tag had no `method`; named input fields were `username` and `password`; active Nginx access log uses `$request`. No credential values were collected.
- Raw report/run links: none

## Proposed work

- Allowed code scope and assigned implementation role: frontend login form; coordinate a scoped Nginx log adjustment only if frontend remediation alone cannot prevent exposure of legacy query requests.
- Suggested remediation: explicitly prevent GET submission (for example, set the form method to POST and ensure the no-JavaScript fallback does not place credentials in the URL); ensure login request logging does not persist query arguments. Do not include credential values in telemetry or errors.
- SA design / contract / flow / dependency change needed: no
- Acceptance criteria: server-rendered login form cannot submit username/password in a query string before hydration; normal login continues to send credentials in the request body; a safe test with dummy credentials confirms no query string is generated; relevant unit/integration tests pass; no secrets appear in logs.
- Safe verification plan and prerequisites: use disposable dummy credentials only; verify server-rendered form attributes and a no-hydration submit in an isolated local browser; inspect only sanitized request paths and log-format behavior.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: earlier, the user asked for a check and called the possible credential-in-URL behaviour dangerous; that did not select a fix. Then, on 2026-12-16, the user wrote "ได้ตามนั้น INV-20261021-012 (login) INV-20261120-001 INV-20261029-003", a direct instruction to fix this ticket.
- Approval date: 2026-12-16
- Separate approved SA bundle/revision, if required: not required

## Implementation and resolution

- Selected work ID / root-cause fingerprint: INV-20261021-012 rev 1 / `frontend-login-native-form-default-get`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none (pass 1 succeeded)
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: success on pass 1
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend / branch `test/16-12-26-manual-test-inv` after 36a5041 | Native `<form>` without `method` defaults to GET before hydration | `method="post" action="/login"` on the login form; `onSubmit` unchanged (JS path still sends the body via the auth API) | unit test + SSR markup + dummy POST: pass | resolved |

- Assigned owner and start date: frontend, 2026-12-16
- Changed files / implementation revision: `frontend/src/features/auth/login-form.tsx`; `frontend/test/auth/login-design.test.ts` (asserts `method="post"` and `action="/login"`); uncommitted on `test/16-12-26-manual-test-inv`
- Checks performed, results, and limitations: before the fix, the SSR markup, source and active Nginx log format were inspected read-only, and no sensitive values were collected. After the fix:
  - On the dev stack, the server-rendered `/login` now renders `<form ... action="/login" method="post">`, so a pre-hydration submit puts the fields in the body, not the URL.
  - A dummy-field POST to `/login` answered 200.
  - The frontend suite passes 2231/2232. The one failure is the pre-existing CRLF `toast.test.ts` UT-TOAST-08.
  - tsc and ESLint are clean.
  - Not done: the optional Nginx query-argument log change, which is not needed once no query string is produced.
- Follow-up auditor and verification evidence: sec-auditor + security-auditor pre-handoff review of the combined 3-ticket diff (see INV-20261120-001 record)
- Remaining risk or reopened validation gap: whether a real credential was exposed in old logs before the fix is unknown. Owner may rotate or trim old access logs.
- Completion report under document/task/done/: none
- Final status / date: resolved / 2026-12-16
