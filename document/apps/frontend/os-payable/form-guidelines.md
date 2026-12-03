# Form guidelines: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **Not applicable as a form**: O/S Payable is a read-only report with no data entry or submission. Filters only:

- Search: ≤ 100 characters, trimmed, 300 ms debounce, Esc clears.
- Status: single select (Not settled / Overdue / Open / Due in 7 days).
- Vendors: multi-select popover with Clear, ≤ 50 selected.
- Start → Due: two date inputs on the Purchase Doc Date; messages in [error-handling](error-handling.md).

All filter values live in the URL search parameters; any change resets to page 1.
