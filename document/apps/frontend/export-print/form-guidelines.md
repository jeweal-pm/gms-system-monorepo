# Form guidelines: export-print (UI revision 1)

Status: **pending-review**. The settings column is not a submitted form (nothing is saved to the server); it follows these rules:

- Changes apply immediately to the preview; there is no Apply button.
- Validation is limited to "at least one column" and the row caps (see [error-handling](error-handling.md)); messages appear under the section and are linked with `aria-describedby`.
- Disabled options (e.g. Payment details without bank details, an over-cap ROWS choice) stay visible with their reason as the description text.
- Enter on a focused control does not print; only the primary button prints. Esc cancels.
- Login / credential guidance from the template does not apply (no credentials or personal data are entered here).
