# UI specification: payable

- Feature ID / revision: `payable` / **2**
- Status: **approved** — owner approved in chat on 2026-12-01 with "ตามแนะนำ" (accept all recommendations), plus the owner decisions listed below. Approved revision: UI 2. Approval evidence: [`task/todo/payable.md`](../../../task/todo/payable.md) "Approval and revisions".
- Owner request (2026-12-01, Thai, translated by the parent): the Payable page takes the amounts owed from approved Purchase (PU) documents. **Outstanding Payable** opens a dialog listing that vendor's purchases still owed; several can be picked. The user types in **Paid** how much to pay for each row; the rows sum to the **Grand Total**, which the user then splits across payment methods. Messages say how much the methods are short of / over the Grand Total, as in the screenshots. **Attach Slip is optional.** **Partial payment is allowed.** A purchase leaves the Outstanding Payable dialog only once it is fully paid.
- Owner decisions for revision 2 (2026-12-01): see [open-questions](open-questions.md) — every Q-PA is resolved. In short: Bank is a **free-text** field (Company Profile bank accounts deferred); the payable is always in the **company currency** and purchases of any currency can be mixed (converted with each purchase's own exchange rate); source = approved Purchase only; Paid starts at 0.00; Payable uses the **standard approval flow** (ADR-0050) with Approve Center and Approval Setup entries; Edit/Delete per ADR-0050; a purchase with payable lines cannot be edited/deleted; short/over messages exactly as the design (`15`, `20`); each payment method at most once.
- Source: owner screenshots 4…20 (session attachments), copied to [source/](source/) as `04.png`…`20.png`; inspected 2026-12-01 with the image viewer. `04`–`06`, `08`–`20`: 1920 × 1080; `07` (dialog): 3840 × 2160 (2× export). `05.png` and `06.png` are byte-identical. `20.png` (added in revision 2) is the **over** case. Thai callouts and coloured sticky notes are designer annotations, not UI text. Frames still show "Company Currency" and "From account"; revision 2 replaces them by owner decision ("Currency", "Bank").
- Viewport: desktop 1920 × 1080 with the GMS sidebar (≈236 px) and app-shell tabs. No tablet/mobile frames were supplied; responsive behaviour follows the existing trade-document pages (C).
- Evidence tags: **O** owner text / decision; **D** read from the screenshots (pixel estimates, ±2 px); **C** existing code / approved spec / ADR.
- Main flow: [diagram/payable-flow.md](../../../diagram/payable-flow.md)
- Bundle: this file, [open-questions](open-questions.md) (all resolved), [conventions](conventions.md), [data-fetching](data-fetching.md), [dependencies](dependencies.md), [design-system](design-system.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [testing](testing.md), [flow](../../../diagram/payable-flow.md). Central TODO: [`document/task/todo/payable.md`](../../../task/todo/payable.md).
- SA bundle (owned by SA): `document/apps/backend/master/payable/` (SA revision 2) + [ADR-0061](../../../adr/0061-payable-document.md). This spec references it; it does not define the contract.

## Design deviations decided by the owner

| Topic | What the design shows | Revision 2 behaviour |
|---|---|---|
| Currency field | "Company Currency * USD" (disabled) while amounts are THB | Label **"Currency"**, read-only, always the **company currency** (O). Amounts and the Grand Total unit use it |
| "From account" select | Placeholder "e.g. Select KBank" | **"Bank"** free-text input, placeholder "e.g. KBank", 1–100 characters, required on the Bank method (O) |
| Dialog row `L2611004` | Looks like a Load to Stock number | Design error; only approved Purchase (PU) rows are listed (O) |
| Paid prefill | Callout on `07` says Paid is pre-filled; `08`/`09` show 0.00 | Paid starts at **0.00** and is required (O) |
| Balance with Paid 0.00 | `09`/`10` show Balance 0.00 "settled" | Mock error: Balance = Outstanding − Paid |
| Approval | No status chip, no Send to approve | Standard ADR-0050 approval flow (O) — header status badge, Send to approve, Approve Center, Approval Setup |
| "Create User" | `17`/`18` header button | **Create New** |
| "Fill" | Helper text mentions Fill; no control drawn | Small text button "Fill" beside each method amount when ≥ 2 methods |
| Empty-table text | "Choose an **Account** above…" | "Choose a Vendor above, then Outstanding Payable lists what is still open." |
| Locked-methods notice | `04` text cut off "…with O" | "…then add Purchase No. lines with Outstanding Payable." |
| Empty payment panel | `04` lock notice vs `05` all four methods at 0.00 | `04` lock notice until the Grand Total > 0 |
| View helper text | `17`/`18` show the edit helper | Hidden in view mode |
| Row checkboxes / select-all | Drawn in the table | Hidden (no bulk action) |
| Scan icons | Beside the number and Outstanding Payable | Same inert placeholder as other trade documents (C) |
| Print / Excel / Duplicate | Icons drawn; Duplicate enabled in `18` | Print and Excel disabled (as other documents until a layout exists); **Duplicate disabled**; Refresh enabled |
| Method repeat | Not drawn | Each method **at most once** (O) |

Not supplied: loading states, picker empty/error states, Edit-mode frame of a saved payable, Delete confirm, deleted banner, permission states, print layout. These reuse the existing trade-document behaviour (C).

## What the page does

A Payable document records **one payment run to one vendor** (O), always in the **company currency**. It lists one or more approved Purchase (PU) documents of that vendor that are still owed — in any purchase currency — the amount paid against each (**Paid**, partial allowed), and how the total was paid (**Payment Methods**, each method at most once). When the payable becomes **Approved** (on Save when approval is off; on Approve in the Approve Center when it is on), each purchase's outstanding drops by its Paid amount (while Pending Approval or Revision requested the amounts are **held**, so other payables cannot take them; SA revision 2); a purchase whose outstanding reaches 0 no longer appears in Outstanding Payable (O). Storage, conversion and numbering rules belong to the SA bundle.

## Page structure and layout

Route `/account/payable` (new) and `/account/payable/[id]` (saved). Breadcrumb **Home › Account › Payable** (D). The sidebar already has `link("payable", "Payable", BoxClockIcon)` under Account and the catalog leaf `payable` (C `features/home/navigation.ts`); it gets `REAL_PAGE_HREFS.payable` + `activePrefix` (shared file, parent-serialized). App-shell tab titled "Payable" / the document number (C, ADR-0037).

```
[ Home › Account › Payable                                                                        ]
[ "Payable No.:" PAGMS2609001 [scan] [status badge]                Print  Excel  Duplicate  Refresh ]
[                    [+ Create New] [Cancel] [Save] [Send to approve*] [Edit] [Delete]              ]
[ card: Doc Date* | Vendor* | Currency* (read-only, company currency) | Ref.                        ]
[ card ┌ left (≈1160 px) ───────────────────────────────┐ │ right rail (≈376 px) ───────────────┐ ]
[      │ Payable  N documents [Outstanding Payable][scan]│ │ Payment Methods                     │ ]
[      │ table: − # PURCHASE NO | OUTSTANDING | PAID* |  │ │ [ Grand Total      0.00 THB ]       │ ]
[      │        BALANCE | REMARK ; Total row             │ │ split status / locked notice        │ ]
[      │ Document Note (textarea 0/250)                  │ │ method blocks … [+ Add method]      │ ]
[      └─────────────────────────────────────────────────┘ │ helper text                         │ ]
```
`*` Send to approve only when approval is on and the flow allows it (C `useDocumentFlow`).

| Region | Layout (D) | Existing implementation (C) |
|---|---|---|
| Page | bg `#F9F9F9`; content x = 260 → 1896; cards white, radius ≈8, no shadow | trade-document page shell |
| H-01 Number + status | label "Payable No.:" 12 px secondary; number 24 px / 600 `#1C252E`; scan icon; status badge (Draft / Pending Approval / Revise / Approved / Rejected) | `QuotationHeader` (`noLabel`, `ScanIcon`, `statusLabels` = `FLOW_STATUS_LABELS`, `statusNote`) |
| H-02 Tools | Print, Excel, Duplicate (disabled), Refresh (enabled) | `QuotationHeader` |
| H-03 Actions | Create New, Cancel, Save, Send to approve (when allowed), Edit, Delete | `QuotationHeader` actions + `useDocumentFlow` (`sendButton`, `canEdit`, `canDelete`, `hideEditDelete`) |
| I-01 Header card | 4 equal fields (≈446 px, 16 px gap), labels 12 px / 500, inputs 52 px, radius 8 | `VendorDocumentInfoForm` pattern (Doc Date, Vendor, Currency, Ref.) without Address/Due Date/Exchange Rate |
| T-01 Payable section | title "Payable" 16 px / 500 + "N documents" 12 px secondary; dark button "Outstanding Payable" (`#1C252E`, 36 px, radius 6); scan icon | `DocumentForm` picker buttons (`Button variant="dark"`) |
| T-02 Table | head 56 px bg `#EEF0F2`, caps 13 px / 500; rows ≈56 px; Total row bg `#F4F6F8`, 500 | `ItemTable` styles; a **new payable table** |
| N-01 Document Note | label 14 / 500; textarea 100 px, counter "0/250" | `DocumentNote` (`noteMax` 250) |
| R-01 Right rail | 1 px vertical divider `#E3E6EA` at x ≈1470; title "Payment Methods" 16 / 500 | new `PaymentMethodsPanel` |
| R-02 Grand Total | 376 × 80, radius 8, bg `#1C252E`, white; label 16 / 500, amount 32 / 600 tabular + unit (company currency) 16 / 500 | the Grand Total block of `SummaryValue` (C) plus a currency unit |

Scrolling: the page scrolls as a whole; the dialog table scrolls under a sticky header (C `PickerFrame`). Below 1280 px the right rail stacks under the table (as the existing rail pages).

## Component inventory

| ID | Region / component | Existing implementation | Props / states | Source |
|---|---|---|---|---|
| H-01…H-03 | Header | `QuotationHeader` via `DocumentForm` + `useDocumentFlow` (C) | new: number preview; saved: number + status badge + flow buttons; deleted: read-only with the deleted banner, **no Restore** | 04, 17 |
| I-01 Doc Date* | date input dd/mm/yyyy, default today | `FormDateInput` | required | 04 |
| I-02 Vendor* | searchable select "Select vendor..." | vendor options as `VendorDocumentInfoForm` | required; changing it with rows asks to clear rows (C `confirmVendorChange`) | 04 |
| I-03 Currency* | read-only box | `ReadonlyBox` | always the company currency (O); label "Currency" | 04, 17 |
| I-04 Ref. | text ≤ 100 | `TextInput` | optional | 04 |
| T-03 Outstanding Payable | dark button | `Button variant="dark"` | disabled with tooltip "Choose a vendor first." until a Vendor is chosen; opens P-01 | 04 |
| T-04 Table | — | new `PayableTable` | see "Payable table" | 08–11, 20 |
| T-05 Empty | inbox icon, "No data", "Choose a Vendor above, then Outstanding Payable lists what is still open." | `PickerMessage`-like block | — | 04 |
| P-01 Outstanding Payable dialog | modal | `PickerDialog`, `PickerToolbar` (search + Start → Due), `PickerFrame`, `PickerFooter`, `PickerLoadMore`, `pickerCheckbox` (C `trade-document/picker-ui.tsx`) | see "Outstanding Payable dialog" | 07 |
| R-03 Split status | progress bar + message + link | new (tokens only) | hidden / warning / error; short and over variants | 13–15, 19, 20 |
| R-04 Method blocks | Bank / Mobile Transfer, Cash, Credit / Debit Card, Other | new `PaymentMethodBlock` | amount + unit + remove ×; extra fields per method | 05, 08, 19 |
| R-05 Add method | outline "+ Add method" → menu of the **unused** methods only | `SelectMenu` pattern (C) | hidden when all four methods are used | 05, 08 |
| R-06 Attach Slip | link-button with paperclip; chip (thumb 32 × 32, name, "441 KB • Click to preview", ×) | upload: `document-photos.ts`-style route; preview: the `ItemPhotoBox` larger-view overlay (C) | optional (O); one JPEG/PNG ≤ 5 MB on the Bank method | 12, 16, 17, 20 |
| V-01 Details card | "Payable Details" | `ViewDetails` (C) | read-only after save | 17 |
| Toast | dark success / red error, top-right, × | `Toast` (C) | see "Messages" | 08, 10, 14, 17, 20 |

### Payable table (T-04)

| Column | Width (D) | Content / format | Edit | View |
|---|---|---|---|---|
| remove | 24 | red circle-minus `#E74C50`, label "Remove {PU no.}" | removes the row | hidden |
| # | 40 | 1-based index, muted | — | — |
| PURCHASE NO. | ≈290 | PU number 14 / 500; sub-line 12 px secondary "dd/mm/yy · due dd/mm/yy" + red "**N d overdue**" when today > due date | — | number links to the Purchase (opens an app-shell tab) |
| OUTSTANDING | ≈230, right | outstanding of that PU **in the company currency** before this payable, 2 dp; when the PU currency differs, a 12 px secondary line with the original outstanding and rate, e.g. "1,200.00 USD @ 34.00" | — | — |
| PAID * | ≈180, right | `NumberInput` decimal, company currency, 2 dp; required, > 0, ≤ Outstanding | yes | text |
| BALANCE | ≈160, right | Outstanding − Paid, 500 weight; sub "left to pay" (> 0) / "settled" (= 0) | — | — |
| REMARK | flex | text ≤ 250, placeholder "Remark" | yes | text or "–" |

The row checkbox column and select-all drawn in the design are **not rendered**. Total row: "Total", Σ Outstanding, Σ Paid, Σ Balance (2 dp, company currency). Row order: the order picked. Max **50** rows. Error row: bg `#FDECEC`, Paid border red, message under the input "Enter the amount paid." (D 10).

### Outstanding Payable dialog (P-01)

- Trigger: Outstanding Payable (T-03). Size: existing `PickerDialog` (≤1632 × 1000, 24 px margin). Title "Outstanding Payable" + close ×.
- Toolbar right: search "Search purchase no." (PU number or ref contains, ≤ 100 chars) and **Start → Due** range = the purchase **Doc Date**, ≤ 366 days.
- Columns (D 07): ☐ (select-all of loaded rows) · # · PURCHASE NO. ⇅ · DATE ⇅ (dd/mm/yy) · DUE DATE ⇅ · AMOUNT ⇅ · OUTSTANDING ⇅ (600). AMOUNT and OUTSTANDING are in the **company currency** (converted by the server with the purchase's own exchange rate); when the purchase currency differs each shows a secondary line with the original amount, currency and rate ("1,200.00 USD @ 34.00"). Sorting is server-side, one column at a time; default **Doc Date descending**.
- Rows: **approved** PU of the chosen vendor, **any currency**, outstanding > 0, not deleted, not already in this table. 50 per page with Load more (C `PICKER_PAGE_SIZE`).
- Footer: "N selected", Cancel, OK (disabled until ≥ 1 ticked).
- OK: adds the ticked rows with their Outstanding (company currency) and **Paid 0.00**, closes, toast "Added N document(s) from Outstanding Payable" (D 08), focus returns to T-03.
- Esc / × / backdrop: close without adding; focus returns to T-03.
- States: skeleton rows; empty "No outstanding purchases for this vendor."; filtered empty "No purchase matches."; error "Couldn't load outstanding purchases." + Retry.
- While editing a saved payable, the server adds back this payable's own amounts (`payableId`).

### Payment Methods (R-01…R-06)

- **Grand Total** = Σ Paid of the table, in the company currency; unit = company currency code.
- **Locked** while Grand Total = 0 (D 04): lock notice "Payment Methods open once the Grand Total is more than 0. Choose the vendor, then add Purchase No. lines with Outstanding Payable."; the default Bank block is shown disabled.
- Methods — each **at most once** per payable (max 4 blocks). Another bank transfer needs a new payable (O).

| Method | Amount | Extra fields | Required when the method is present |
|---|---|---|---|
| **Bank / Mobile Transfer** (default, present on a new document) | yes | **Bank** — text input, placeholder "e.g. KBank", 1–100 characters (replaces "From account"); **Date & Time** (dd/mm/yyyy, HH:mm, default now); **Attach Slip** | Bank, Date & Time (O); slip optional |
| Cash | yes | — | — |
| Credit / Debit Card | yes | Note "Card type, last 4 digits, approval code" (≤ 200) | — |
| Other | yes | Describe "e.g. offset with deposit DP2610003" (1–200) | Describe |

- **Add method** opens a menu listing only the methods not yet on the payable; the button is hidden when all four are used. Removing a method makes it available again.
- Amount rule (D 12/13): with **one** method its amount **follows the Grand Total**. Once the user types it, it stops following ("You typed this amount, so it no longer follows the Grand Total. The two must match before you save."). With **two or more** the user types each amount; **Fill** on a method sets it to (its amount + the remaining difference), never below 0. Removing methods back to one makes the remaining one follow again.
- Split status (R-03), shown when Σ methods ≠ Grand Total and Grand Total > 0. **{d}** = |Σ methods − Grand Total|, {Y} = Σ methods, {Z} = Grand Total, all 2 dp with thousands separators:
  - **short** (exact text, D 15): bar (Σ methods / GT) + "**{d}** still to split. Paid in the table is {d} more than the payment methods." + link "**Add {d} to {method}**" (adds d to that method) + muted line "or lower Paid in the table". With 2+ methods the link is replaced by "Type the amounts or use Fill on a method." (D 19).
  - **over** (exact text, D 20): full bar + "**{d}** more than the Grand Total. The payment methods add up to {Y}, the Grand Total is {Z}." + link "**Use the Grand Total ({Z})**" (sets the single method to Z) + muted line "or raise Paid in the table". With 2+ methods the link is replaced by "Type the amounts or use Fill on a method."
  - Tone: amber (border/bar `#F5A524`, bg `#FFF8E6`) while editing; red (border/bar `#DF1016`, bg `#FDECEC`) after a failed Save (D 14/15/20).
- Helper text under the methods: one following method — "One method follows the Grand Total by itself. With two or more, type each amount or use Fill."; after typing — the "You typed this amount…" text (D 15/20).

### Approval and document status (ADR-0050)

- Payable is an approvable document type `payable` (error code prefix `PAYABLE`, menu name "Payable"), wired exactly like Purchase / Memo Receive (C `useDocumentFlow`, `flow-status.ts`, `approval-flow.tsx`).
- **Approval on** (Approval Setup row "Payable" On): Save keeps the payable **Draft**; **Send to approve** (confirm `sendToApproveConfirm`) → **Pending Approval** (read-only, statusNote); the approver Approves / sends back (**Revise**) / Rejects in Approve Center › Payable. Edit and Delete only in **Draft** or **Revision requested**; **Approved** and **Rejected** are locked. A Draft holds nothing; Send to approve holds the amounts (re-checked; a conflict shows the row error); Approve turns them into paid; Reject / Delete release them.
- **Approval off**: Save = **Approved** at once (auto-approved, outstanding drops); Edit and Delete stay available (ADR-0050 `isChangeableStatus` auto-approved rule).
- There is **no extra lock** when a purchase's outstanding reaches 0.
- Header badge and note: `FLOW_STATUS_LABELS` / `statusNote` (C). The Daybook (saved list) shows the same status dots as other documents (C).
- Approve Center: menu "Payable" (after Stock Adjustment, party vendor, icon `BoxClockIcon`, leaf `payable`, visible with `payable:APPROVE`), list of pending payables with the standard columns (no due date: `dueLabel` null, the row's `dueDate` is null; quantity column shows the line count as "N documents" instead of pcs/weight); **Open** shows the read-only preview modal with a payable layout (see "Approve Center preview"). Approve confirm consequence: "Its {N} purchase payment(s) reduce the purchases' outstanding, and it can no longer be edited."
- Approval Setup: a "Payable" row (rows are the Approve Center registry, C `SETUP_ROWS`), switch + status chain + waiting count as the other rows (turning Off is refused while payables wait, `APPROVAL_SETTING_HAS_WAITING`, existing handling).
- Notifications: labels and links for `documentType: "payable"` come from the registry (C); an approved-payable notification also refreshes Purchase reads.

### Approve Center preview (read-only)

The shared `DocumentPreviewModal` today shows stone columns. Payable adds a **payable variant** of the preview (shared file, parent-serialized): header Vendor / Doc Date / Currency (company currency); table # · Purchase No. · Outstanding · Paid · Balance (company currency, original currency line as in T-04); Total row; Payment methods list (method, amount, Bank · Date & Time, slip thumbnail opening the larger view, Card note / Other describe); Document Note. Approve / Revise / Reject buttons are the modal's existing ones.

### Read-only view after save (V-01, D 17/18)

- Header buttons per the flow: Create New; Edit / Delete when the flow allows; Send to approve when allowed; Cancel and Save disabled. Duplicate disabled; Print/Excel disabled; Refresh enabled.
- Header card becomes **Payable Details** (C `ViewDetails`): Doc Date (dd/mm/yy), Vendor (name), Currency, Ref. ("–" when empty).
- Table: no remove icon; Paid and Remark as text; Remark "–" when empty; Document Note text or "–".
- Payment Methods: Grand Total card; methods with amount > 0 (D callout 16); Bank shows "{Bank} · yyyy-mm-dd HH:mm" and the slip chip (click opens the preview); Card note / Other describe as text. No helper text.
- Success toast: "**{docNo} saved · {GT} {CUR} paid to {vendor}.**" (D 17). With approval on the Save toast is the standard Draft save toast and Send to approve shows the standard sent toast (C `sentMessage`).

## Interaction and data

| Action | Result | Data (see [data-fetching](data-fetching.md)) |
|---|---|---|
| Open new | number preview, Doc Date today, Currency = company currency, Vendor empty, table empty, methods locked | options + next number |
| Choose Vendor | Outstanding Payable enabled | vendor options |
| Change Vendor with rows | confirm "Change vendor? The purchases in the table will be removed." → Yes clears rows and method amounts | — |
| Outstanding Payable → OK | rows added (Outstanding in company currency), Paid 0.00, toast | outstanding picker |
| Type Paid | Balance, Total, Grand Total, single following method update live | client math, decimal-safe |
| Remove row | row gone, totals update; no confirm | — |
| Add / remove method, Fill, Add {d} / Use the Grand Total | as R-03 / R-04 / R-05 | — |
| Attach Slip | JPEG/PNG ≤ 5 MB uploads at once; chip; × removes | slip upload |
| Save | client validation → server; success: view mode + toast; route `/account/payable/{id}` | create / update |
| Send to approve | confirm → Pending Approval | submit |
| Edit | edit mode; picker outstanding adds back this payable's own amounts | get |
| Delete | confirm (C `deleteDocumentConfirm`) → soft delete; held or paid amounts return to the purchases; **no Restore** | delete |
| Cancel | discard edits (C `DISCARD_CHANGES_CONFIRM` when dirty) | — |

Permissions: catalog leaf `payable` VIEW / ADD / EDIT / DELETE / APPROVE (C leaf exists; SA confirms). Without VIEW the sidebar hides the link and the route shows the standard no-access page.

### Validation on Save (messages)

| ID | Rule | Message (field) | Source |
|---|---|---|---|
| S-01 | Doc Date required | "Choose the document date." | O (accepted default) |
| S-02 | Vendor required | "Choose a vendor." | O |
| S-03 | at least one purchase row | "Add at least one purchase from Outstanding Payable." | O |
| S-04 | Paid required and > 0 | "Enter the amount paid." | D 10 |
| S-05 | Paid ≤ Outstanding (company currency) | "Paid can't be more than the outstanding {x}." | O |
| S-06 | Σ methods = Grand Total | short toast "Can't save. Payment methods are {d} short of the Grand Total." (D 14/15); over toast "Can't save. Payment methods are {d} over the Grand Total." (D 20); split panel turns red | D |
| S-07 | Bank method: Bank 1–100 and Date & Time | "Enter the bank." / "Enter the date and time." | O |
| S-08 | Other: Describe 1–200 | "Describe the payment." | O |
| S-09 | method amounts > 0; a method left at 0 is dropped on save; each method at most once | — | D 16 callout, O |

Field errors show inline; the toast counts them: "Can't save. 1 thing to fix." / "Can't save. N things to fix." (D 10); S-06 alone uses its own toast. Focus moves to the first invalid field.

## Dependencies and traceability

- Packages: **none new** ([dependencies](dependencies.md)).
- Backend: SA revision 2 ([master/payable](../../backend/master/payable/api-contract.md), [ADR-0061](../../../adr/0061-payable-document.md)). No Company Profile change (deferred by the owner).
- TODO items: FE-PA-001…012 and FE-PA-014 in [`document/task/todo/payable.md`](../../../task/todo/payable.md) (FE-PA-013 withdrawn).
- Related: Purchase ([ui-spec](../purchase/ui-spec.md), ADR-0042/0043), trade-document shell, ADR-0045 soft delete, ADR-0046/0050 approval and Approve Center, approval-setup, ADR-0048 photo routes (slip pattern).
