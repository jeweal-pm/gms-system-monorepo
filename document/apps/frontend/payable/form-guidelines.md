# Form guidelines: payable (UI revision 2)

Follows the project [form guidelines](../template/form-login-guildlines.md) and the shared `DocumentForm` behaviour (C).

- Error timing: first check on blur; after an error, re-check on change; Save checks everything and focuses the first invalid field. Save is **not** disabled because the form is invalid — only while saving ("Saving…").
- Required marks `*`: Doc Date, Vendor, Currency (read-only, company currency), Paid per row; Bank and Date & Time on the Bank method; Describe on Other.
- Money inputs: `inputMode="decimal"`, right-aligned, typing allowed then validated (only non-numeric characters blocked, as `NumberInput`); shown with 2 dp and thousands separators after blur; value is a decimal string in the company currency.
- Paid: starts at 0.00; 0 < Paid ≤ Outstanding (company currency); Balance and totals update on each keystroke.
- Payment methods: each method at most once; Add method lists only unused methods. One method follows the Grand Total until its amount is typed; "Fill", "Add {d} to …" and "Use the Grand Total ({Z})" set amounts; a method left at 0 is dropped on save.
- Bank: plain text input, placeholder "e.g. KBank", trimmed, 1–100.
- Text fields are trimmed before validation; Remark ≤ 250, Note / Describe ≤ 200, Bank ≤ 100, Ref. ≤ 100, Document Note ≤ 250 with a counter.
- Every field has a visible label (placeholders are examples only). Dialog: focus trap, Esc closes, focus returns to Outstanding Payable; checkboxes toggle with Space; OK with Enter when enabled.
- Dirty-state confirm on Cancel, Create New, a vendor change with rows, Send to approve with unsaved edits (C `useDocumentFlow`), and closing the tab (C).
