# Open questions: daybook-filters (UI revision 1)

Status: **pending-review**. Each question has a proposed default used by the spec and TODO; the owner can accept all defaults with one answer. Owner decisions already given (2026-12-04): scope = all 15 Daybook pages, print table columns, backend counts, no Active / Deleted toggle.

| ID | Topic | Proposed default | Affects |
|---|---|---|---|
| Q-DB-01 | Summary Value panel placement | Uses the same inline slot as the Daybook (one panel at a time) | FE-DB-003 |
| Q-DB-02 | Narrow screens | Inline at ≥ 1280 px; below that the current overlay is kept | FE-DB-003 |
| Q-DB-03 | Empty state in design 4 hides the filters | Keep filters visible so the user can change them; empty message below | FE-DB-004 |
| Q-DB-04 | Period options | This month (default), Last month, Last 3 months, This year, All time; no custom range | FE-DB-004, requires-sa |
| Q-DB-05 | Grand total on Stock Adjustment / Load to Stock print | Stock Adjustment: no total column (it is a count correction). Load to Stock: total if the document stores one (SA confirms) | FE-DB-006, requires-sa |
| Q-DB-06 | Who can select / print | Only users with the type's PRINT grant see checkboxes and Print report | FE-DB-002/005, requires-sa |
| Q-DB-07 | Totals in the printed report | No totals row (documents can be in different currencies) | FE-DB-006 |
| Q-DB-08 | Revise / Reject reason line (ADR-0050 D6) not shown in the design | Keep it as a third line under the party | FE-DB-004 |
| Q-DB-09 | Status chip labels | Design words: Reject, Awaiting (= Pending approval + Revise), Approve, Draft | FE-DB-004 |
| Q-DB-10 | Selection cap / Select all scope | Select all = loaded rows only; at most 100 documents per report | FE-DB-005, requires-sa |
