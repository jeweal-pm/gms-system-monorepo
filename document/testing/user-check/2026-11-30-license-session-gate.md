# License session gate — manual user check

- Feature: `license-session-gate`, UI revision 1
- Related TODO: [license session gate](../../task/todo/license-session-gate.md)
- Date: 30 November 2026
- Result: **Not run — no browser/UI tool was available**

## What I could check

I could not open the sign-in, license access, or home pages as a customer in this run. The available environment provided terminal and source checks, but no browser control. I did not sign in, activate a key, or change account data.

The automated refresh/session tests passed, and lint and typecheck passed. Those checks do not confirm how the pages look or behave in a real browser.

## Customer-flow checks not run

- Sign in with an eligible license and confirm Home appears only after the secure GMS session starts.
- Sign in with a REQUIRED license and confirm there is no Home/menu/notification shell, while the license activation field remains available.
- Check EXPIRED, REVOKED, and UNVERIFIABLE states and confirm activation is not offered unless the status is REQUIRED.
- Simulate an eligible account with a refused refresh and confirm it returns to sign-in; simulate a temporary service failure and confirm a retry is offered.
- Activate an issued key and confirm the app opens only after a successful domain refresh.
- Confirm the existing role-based menu and module permissions are unchanged.

No browser pass or failure is claimed. These checks need a browser session against the local app with a non-production test account and license states.
