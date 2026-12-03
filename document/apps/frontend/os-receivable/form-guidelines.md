# Form guidelines: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **Not applicable as a form**: O/S Receivable is a read-only report with no data entry, validation or submission. The only inputs are filters:

- Search: free text ≤ 100 characters, trimmed, 300 ms debounce, Esc clears.
- Status: single select (Not settled / Overdue / Open / Due in 7 days).
- Customers: multi-select popover with Clear, ≤ 50 selected.
- Start → Due: two date inputs; validation messages in [error-handling](error-handling.md).

All filter values live in the URL search parameters; any change resets to page 1.
