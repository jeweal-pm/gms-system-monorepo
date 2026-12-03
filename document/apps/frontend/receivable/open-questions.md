# Open questions: receivable (UI revision 1, approved 2026-12-02)

Status: **all resolved** — the owner approved every recommended default on 2026-12-02 ("อนุมัติ"); the Recommended default column is the decision.

| ID | Question | Recommended default | Affects |
|---|---|---|---|
| Q-RC-01 | Where does the Bank come from? | Free-text **Bank** (placeholder "e.g. KBank", 1–100, required on the Bank method) = the **company bank that received** the money. No Company Profile bank list (deferred, as Payable). **SA** | R-04, S-07 |
| Q-RC-02 | Which documents can be received? | **Approved Sale (SL)** of the chosen customer only, any currency, outstanding > 0, not deleted. **SA** | P-01 |
| Q-RC-03 | Received prefill? | Starts at **0.00**; required, > 0 and ≤ Outstanding. | P-01, T-04, S-04/05 |
| Q-RC-04 | Currency? | Always the **company currency** (header "Currency", read-only). Sales of any currency may be mixed; Outstanding / Amount converted with the **Sale's own exchange rate** by the server, original shown as "1,200.00 USD @ 34.00". Received typed in the company currency. Sale `exchangeRate` is nullable (C): SA defines the rule when it is null (recommended: same-currency sales only need no rate; a foreign sale without a rate is not listed). **SA** | I-03, P-01, T-04 |
| Q-RC-05 | Approval flow? | Standard ADR-0050 on the **inventory approval platform** (like Sale): Save, Send to approve, badge, Approve Center menu + preview, Approval Setup row. **SA** | header, FE-RC-009 |
| Q-RC-06 | Edit/Delete after save? | ADR-0050: approval on → only Draft / Revision requested; Approved / Rejected locked. Approval off → Save = Approved, Edit/Delete available. No lock at outstanding 0. Delete is soft, **no Restore** (as Payable, unlike Sale). **SA** | V-01, FE-RC-007 |
| Q-RC-07 | Over-receipt? | Not allowed; Received ≤ Outstanding, re-checked by the server (`RECEIVABLE_EXCEEDS_OUTSTANDING`). **SA** | S-05 |
| Q-RC-08 | Required bank fields, dates | Bank (text) and Date & Time required on the Bank method; slip optional. Doc Date default today; Date & Time default now. | R-04, S-07 |
| Q-RC-09 | Short/over messages, method repeat, slip | Exactly Payable designs `15` / `20` with "Paid" → "Received"; each method **at most once**; slip optional, one JPEG/PNG ≤ 5 MB. **SA** (slip route) | R-03, R-05, R-06 |
| Q-RC-10 | Sale referenced by a receivable edited/deleted? | Refused: a Sale referenced by a live, non-rejected receivable line (drafts included) → `SALE_IN_USE` with `usedBy` = receivable no.; the Sale page shows its existing in-use message / status note. **SA** | FE-RC-010 |
| Q-RC-11 | Only the empty frame was supplied | All other states (dialog, filled table, split panels, saved view, errors, Approve Center preview) reuse the approved Payable frames `07`…`20` with the wording of the ui-spec "Copy" substitutions. | whole page |
| Q-RC-12 | Column "PAID *" in `21.png` | Rename to **"RECEIVED *"** (and "Received" in messages, split texts, preview). Alternative: keep "PAID" for both pages. | T-04, R-03, S-04/05 |
| Q-RC-13 | Header "Vendor *" / "Select vendor..." in `21.png` | Design copy error → **"Customer *" / "Select customer..."** (owner: the account is a customer). | I-02 |
| Q-RC-14 | Table "PURCHASE NO." and notice "…vendor account… Purchase No. …" in `21.png` | → **"SALE NO."**; notice "Payment Methods open once the Grand Total is more than 0. Choose the customer, then add Sale No. lines with Outstanding Receivable."; empty text "Choose a Customer above, then Outstanding Receivable lists what is still open." | T-04, T-05, R-01 |
| Q-RC-15 | "From account" select / "Company Currency" label in `21.png` | As Payable: **"Bank"** free text; header label **"Currency"**. | R-04, I-03 |
| Q-RC-16 | Document number `REGMS2609001` | Document Setup key **`receivable`** (already listed, default code `RC`, C `document-setup.transactions.ts`); the `RE` + `GMS` + `2609001` shape is Setup data. Inventory resolves it through master numbering like Sale (`master.numbering(…, "receivable")`). **SA** (master `NumberedDocument` / inventory counter) | H-01 |
| Q-RC-17 | Which service? | `backend-api-inventory` (Sale lives there, ADR-0054); REST `/api/inventory/v1/receivable*`; frontend uses `@/lib/inventory-client` and TanStack Query, not `masterTrpc`. **SA** (ADR) | FE-RC-003 |
| Q-RC-18 | Button text | Keep **"Outstanding Receivable"** (D). | T-03 |
| Q-RC-19 | Navigation | Existing `receivable` link under Account (icon `SplitVerticalIcon`) gets `REAL_PAGE_HREFS.receivable = "/account/receivable"`; Approve Center uses the same icon, menu after Payable. | FE-RC-001, FE-RC-009 |
| Q-RC-20 | Success / approve texts | "{docNo} saved · {GT} {CUR} received from {customer}."; approve consequence "Its {N} sale receipt(s) reduce the sales' outstanding, and it can no longer be edited."; Balance sub "left to receive" / "settled". | V-01, FE-RC-009 |
| Q-RC-21 | Hold rules | As Payable SA rev 2: Draft / Rejected / deleted hold nothing; Pending Approval / Revision requested hold; Approved = received. **SA** | flow |
| Q-RC-22 | Limits | ≤ 50 sale rows; ≤ 4 methods; dialog 50 per page; Remark ≤ 250; Note/Describe ≤ 200; Bank ≤ 100; Ref. ≤ 100; Document Note ≤ 250; Start → Due ≤ 366 days. **SA** | all |
| Q-RC-23 | Shared code | Extract the Payable presentational pieces into `features/settlement/**` (labels + data adapter), Payable behaviour and tests unchanged (FE-RC-002). Alternative: copy into `features/receivable/` (rejected: duplicate logic). | FE-RC-002 |
| Q-RC-24 | Print / Excel / Duplicate / Refresh, scan icons, row checkboxes | As Payable: Print, Excel, Duplicate disabled; Refresh enabled; scan icons inert; row checkboxes hidden. | H-02, T-04 |
