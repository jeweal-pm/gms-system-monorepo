# Form guidelines: receivable (UI revision 1)

Identical to [Payable form guidelines](../payable/form-guidelines.md) (P) with these substitutions: Vendor → **Customer**, Paid → **Received**, Purchase → **Sale**, Outstanding Payable → **Outstanding Receivable**.

- Required marks `*`: Doc Date, Customer, Currency (read-only), Received per row; Bank and Date & Time on the Bank method; Describe on Other.
- Received: starts at 0.00; 0 < Received ≤ Outstanding (company currency); live Balance and totals.
- Bank: free text, placeholder "e.g. KBank", trimmed, 1–100 — the company bank that received the money.
- Dirty-state confirm on Cancel, Create New, a customer change with rows ("Change customer? The sales in the table will be removed."), Send to approve with unsaved edits, closing the tab.
- Dialog focus trap, Esc closes, focus returns to Outstanding Receivable.
