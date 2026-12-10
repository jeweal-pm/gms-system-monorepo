# Open questions: company-bank-accounts

- UI revision: 1 (2026-12-08, pending-review). None blocks the review: each question has a default that the spec and TODO already use. An answer that changes the flow, data, contract or placement creates UI revision 2.
- **Settled decision (not a question):** owner decision 2026-12-08, relayed by the coordinator — the Company Bank Details textarea and its "Need to show on invoice" checkbox stay as they are; PDF Payment details keep `printContext.bankDetails` (ADR-0066); the new list feeds **only** the Payable / Receivable Bank dropdown ([ui-spec D-06](ui-spec.md#decisions-in-this-revision)).
- "SA" marks a question the parallel SA bundle (pending) confirms.

| ID | Question | Default used in revision 1 | Affects |
|---|---|---|---|
| Q-CBA-01 | The written request says "after Company Currency"; screenshot 365 shows the section after Company Bank Details. Which? | **After Company Currency**, before Company Bank Details (DV-01) | FE-CBA-002 |
| Q-CBA-02 | With D-06 the per-account **"Show on invoice"** checkbox and "On invoice" pill have no print effect. Keep them (stored only, for a later invoice/PDF revision) or remove them now? | **Keep** as drawn, stored only; tooltip-free; no PDF change. A later revision can print flagged accounts | FE-CBA-001/003, SA |
| Q-CBA-03 | Where do the Bank choices come from? No bank master exists in the code. | A **fixed server-defined list** returned with the Company Profile options (code + name), no master page this revision; initial list = the prototype's 7: Bangkok Bank, Kasikornbank, Siam Commercial Bank, Krungthai Bank, Krungsri (Bank of Ayudhya), TMBThanachart Bank, UOB Thailand. Extending it (e.g. GSB, CIMB Thai, Kiatnakin Phatra, LH Bank, TISCO, ICBC (Thai), foreign banks) is a data change by SA/owner. **SA** | FE-CBA-002/003, SA |
| Q-CBA-04 | Is Account details required, and how long? | **Optional** (no asterisk in the design); plain text, LF line breaks, at most **1,000** characters after trimming trailing whitespace; counter "n / 1,000". **SA** | FE-CBA-002, SA |
| Q-CBA-05 | Maximum number of accounts? | **20**; the Add button hides at 20 | FE-CBA-001, SA |
| Q-CBA-06 | Duplicates? | Same bank twice is allowed (different accounts); an **identical** bank + details pair is refused: "This bank account is already listed." **SA** | FE-CBA-002, SA |
| Q-CBA-07 | Removing an account: confirm first? What happens to documents that used it? | No confirm (removal is pending until Save; Cancel restores). Documents keep their stored text snapshot; the server keeps the removed account (soft) so references stay valid; it disappears from the dropdowns. **SA** | FE-CBA-001, SA |
| Q-CBA-08 | Can the order be changed? | No reordering this revision; order of adding = numbering = dropdown order | FE-CBA-001 |
| Q-CBA-09 | Dropdown label and preselection in Payable / Receivable | Label `{Bank} · {summary}`; a new Bank method preselects the only account when exactly one exists; otherwise no preselection (no default account) | FE-CBA-004 |
| Q-CBA-10 | Editing an existing draft whose Bank was typed as free text (or whose account was removed) | Shown as "Previously entered: {text}"; the user must choose an account before Save. Read-only, approved and deleted documents, previews and PDFs show the stored text unchanged | FE-CBA-004…006, SA |
| Q-CBA-11 | No accounts in Company Profile | Select disabled "No bank accounts" + hint "Add bank accounts in Company Profile." (link opens a new tab for users with `company-profile:VIEW`); the Bank method cannot be saved, Cash / Card / Other still can | FE-CBA-004 |
| Q-CBA-12 | Filter accounts by currency? | No (accounts have no currency in this revision) | — |
| Q-CBA-13 | Initial expand state of the cards | All collapsed on load; a new card opens; invalid cards open on Save; not remembered | FE-CBA-001 |
| Q-CBA-14 | Payable / Receivable users may lack `company-profile:VIEW`. How do they read the list? | Through the existing `payable.options` (master) and `GET /receivable/options` (inventory) reads, gated by those pages' VIEW, returning `{id, bankName, summary}` of active accounts only. Receivable needs a master → inventory internal read. **SA** | FE-CBA-005/006, SA |
| Q-CBA-15 | 365 shows "Terms and Conditions" under the section | Out of scope (removed in company-profile rev 3) (DV-04) | — |
| Q-CBA-16 | Card width: wider than the textarea (365) or the 860 px field column? | 860 px column, 64 px number column (DV-02) | FE-CBA-001 |
| Q-CBA-17 | Which text is stored as the payment snapshot (`bankName`, today VarChar(100))? | Server writes `{Bank} · {summary}` at save, capped to the column length (SA may widen it); the UI only sends `bankAccountId`. **SA** | FE-CBA-005/006, SA |
