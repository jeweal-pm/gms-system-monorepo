# Decisions: payable (UI revision 2)

Status: **approved / all resolved**. Owner approved on 2026-12-01 in chat with "ตามแนะนำ" (accept all recommendations), together with the explicit revision 2 decisions marked **O** below. Nothing is open. Rows marked **SA** are mirrored in the SA bundle ([master/payable](../../backend/master/payable/decisions.md), SA revision 2, [ADR-0061](../../../adr/0061-payable-document.md)).

| ID | Question | Decision (UI revision 2) | Affects |
|---|---|---|---|
| Q-PA-01 | Where does the Bank come from? | **O:** Company Profile bank accounts are **deferred**. "From account" becomes **Bank**, a free-text input (placeholder "e.g. KBank", 1–100, required on the Bank method). No Company Profile change; former FE-PA-013 is withdrawn. **SA** | R-04, FE-PA-009 |
| Q-PA-02 | Are documents other than PU payable (`L2611004`)? | **O:** approved Purchase only; `L2611004` is a design error. **SA** | P-01 |
| Q-PA-03 | Paid prefill? | **O:** the picker brings Outstanding; Paid starts at **0.00**, required, > 0 and ≤ Outstanding. | P-01, T-04, S-04/05 |
| Q-PA-04 | Currency? | **O:** the payable is always in the **company currency** (header "Currency", read-only). Purchases of any currency may be mixed; Outstanding (and the dialog Amount) is converted to the company currency with the purchase's own exchange rate, with the original amount + currency + rate as secondary text (e.g. "1,200.00 USD @ 34.00") when it differs. Paid is typed in the company currency. **SA** (conversion and rounding) | I-03, P-01, T-04, R-02 |
| Q-PA-05 | Approval flow? | **O:** standard ADR-0050 approval like other master documents: Save, Send to approve, status badge, Approve Center menu + preview, Approval Setup row. **SA** | header, flow, FE-PA-007/014 |
| Q-PA-06 | Edit/Delete after save? | **O:** per ADR-0050 — approval on: only Draft / Revision requested; Approved (and Rejected) locked. Approval off: Save = approved; Edit/Delete always available. No extra lock when a purchase reaches 0. Delete is a soft delete; no Restore (accepted default). **SA** | V-01, FE-PA-007 |
| Q-PA-07 | Overpay? | No; Paid ≤ Outstanding, re-checked by the server (accepted default). **SA** | S-05 |
| Q-PA-08 | Doc Date vs Date & Time; which bank fields are required? | **O:** Bank (text) and Date & Time required on the Bank method; slip optional. Doc Date default today; Date & Time default now. | R-04, S-07 |
| Q-PA-09 | Balance "settled" while Paid is 0.00 | Mock error: Balance = Outstanding − Paid. | T-04 |
| Q-PA-10 | Empty payment panel | `04` lock notice until the Grand Total > 0. | R-01 |
| Q-PA-11 | "Fill" | Text button "Fill" beside each amount with ≥ 2 methods. | R-04 |
| Q-PA-12 | Over-split message | **O:** exactly as design `20`: red panel "{d} more than the Grand Total. The payment methods add up to {Y}, the Grand Total is {Z}." + link "Use the Grand Total ({Z})" + "or raise Paid in the table"; toast "Can't save. Payment methods are {d} over the Grand Total." Short case exactly as design `15`. | R-03, S-06 |
| Q-PA-13 | Slip types / size / count | **O:** optional, one JPEG/PNG ≤ 5 MB on the Bank method, with preview. **SA** | R-06 |
| Q-PA-14 | Can a method repeat? | **O:** **no** — each method at most once (max 4); Add method lists only unused methods; another bank needs a new payable. **SA** | R-05 |
| Q-PA-15 | "Create User" | Create New. | H-03 |
| Q-PA-16 | Copy fixes | "Choose a Vendor above, then Outstanding Payable lists what is still open." / "…then add Purchase No. lines with Outstanding Payable." | T-05, R-01 |
| Q-PA-17 | View-mode helper text | Hidden in view mode. | V-01 |
| Q-PA-18 | Row checkboxes / select-all | Not rendered. | T-04 |
| Q-PA-19 | Scan icons | Inert placeholder as other trade documents. | H-01, T-03 |
| Q-PA-20 | Route | `/account/payable`, `/account/payable/[id]`. | FE-PA-001 |
| Q-PA-21 | PU number link | Link in view mode (opens the Purchase in an app-shell tab); plain text while editing. | T-04 |
| Q-PA-22 | Start → Due filter | Purchase Doc Date range ≤ 366 days; default sort Doc Date descending; every column sortable. **SA** | P-01 |
| Q-PA-23 | Print / Excel / Duplicate / Refresh | Print and Excel disabled; Duplicate disabled; Refresh enabled. | H-02 |
| Q-PA-24 | Document number | Document Setup key `payable`; `PAGMS2609001` is Setup data. **SA** | H-01 |
| Q-PA-25 | Do unsaved / non-approved payables hold outstanding? | Per SA revision 2: Draft / Rejected / deleted hold nothing; Pending Approval and Revision requested **hold** (reserve) the amounts; Approved makes them paid. The server re-checks at Save, Send to approve and Approve and returns `PAYABLE_EXCEEDS_OUTSTANDING` naming the line and its outstanding now. **SA** | S-05, FE-PA-006 |
| Q-PA-26 | Purchase with payments edited/deleted? | **O:** a purchase referenced by a live, non-rejected payable line (drafts included, SA revision 2) cannot be edited or deleted (`PURCHASE_IN_USE`, `usedBy` = payable no.); the Purchase page shows its existing in-use message. **SA** | FE-PA-010 |
| Q-PA-27 | Size limits | ≤ 50 purchase rows; ≤ 4 payment methods (one each); dialog 50 per page; Remark ≤ 250; Note/Describe ≤ 200; Bank ≤ 100; Ref. ≤ 100; Document Note ≤ 250. **SA** | T-04, R-04, P-01 |
