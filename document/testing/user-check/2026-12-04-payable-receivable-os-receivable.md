# Customer check: Payable, Receivable and O/S Receivable (2026-12-04)

- Request: owner, 2026-12-04, "ทำ manual test ให้หน่อย".
- Tester: `manual-tester`. I tested as a customer who has used jewelry ERP systems for 20 years.
- Features and revisions checked:
  - `payable` UI rev 2 ([ui-spec](../../apps/frontend/payable/ui-spec.md), [testing](../../apps/frontend/payable/testing.md) UA-PA-01…11).
  - `receivable` UI rev 1 ([ui-spec](../../apps/frontend/receivable/ui-spec.md), [testing](../../apps/frontend/receivable/testing.md) UA-RC-01…08).
  - `os-receivable` UI rev 1 ([ui-spec](../../apps/frontend/os-receivable/ui-spec.md), [testing](../../apps/frontend/os-receivable/testing.md)).
- Build: branch `fix/04-12-26-inv`, same code as origin/dev `d7c6759`. Local dev stack at `http://localhost:8080`.
- Browser: headless Chrome driven by a script, desktop 1920 × 1080. I signed in as the local demo admin. No passwords are written here.
- Approval settings were left as I found them:
  - Payable: approval **On**.
  - Receivable: approval **Off**.
  - Purchase and Sale: approval **On**.
- Screenshots: [artifacts/2026-12-04-payable-receivable-os-receivable/](artifacts/2026-12-04-payable-receivable-os-receivable/). Receivable and O/S Receivable screenshots are not included because they show the name of the dev customer.

## Test data I created (all labelled MT-2026-12-04)

- **Payables** for vendor V001:
  - **Payable 4**: Approved. Paid all of purchase 7 (MT-PU-RACE-B) and part of purchase 5 (MT-PU-001). Uses Bank + Cash + Other, with a slip.
  - **Payable 5**: Rejected. I sent it back once, then rejected it.
  - **Payable 6**: Deleted while Draft.
  - **Payable 7**: Approved. Paid the rest of purchase 5.
- **Sale 3** for customer CM01, ref MT-2026-12-04: one diamond, 800.00 THB, due 08/12/26. I approved it in the Approve Center.
- **Receivables** for customer CM01:
  - **Receivable 3**: Approved, then edited. It received all of sale 3 (800.00) and 1,000.00 of sale 2.
  - **Receivable 4**: Approved, then deleted.
- Purchases 5 and 7 were earlier manual-test data (MT-PU-…). Sales 1 and 2 already existed in the dev database.

## Summary

The three pages do their main job well:

- I picked several open documents, typed partial amounts and split the money across payment methods.
- The short and over messages match the design wording. The Approve Center flow (send, send back, reject, approve) worked from start to finish.
- A fully paid purchase or sale left the picker, as it should.
- Deleting or rejecting gave the amounts back to the purchase.
- O/S Receivable showed the right sales, the right receivables under each sale, and correct totals.

The problems I found are about safe typing and clear feedback:

| Area | Result | Problems |
|---|---|---|
| 1. Payable: empty page, vendor, Outstanding Payable dialog, Paid, split messages, methods, slip, Save, Draft → Send → Revise → Reject / Approve, Delete, purchase leaving the dialog | **Pass with problems** | P-1, P-2, P-3, P-5, P-6, P-7, P-8, P-9 |
| 2. Receivable: same flow for customers and approved Sales (approval Off) | **Pass with problems** | P-1, P-2, P-3, P-4 (known limitation), P-6, P-8 |
| 3. O/S Receivable: filters, search, status counts, expand, Total, sort, page size, view, print | **Pass** | P-8 (date box) |

## What I did and what worked

### 1. Payable (`/account/payable`)

- **New page (UA-PA-01)**:
  - Empty table text: "Choose a Vendor above, then Outstanding Payable lists what is still open."
  - Payment Methods were locked with the correct notice.
  - Currency showed THB and could not be changed.
  - Outstanding Payable could not be clicked before a vendor was chosen (see P-7).
  - See 02-payable-new.png.
- **Outstanding Payable dialog**:
  - Vendor V001 showed four approved purchases. Each showed THB amounts plus the original "… AFN @ 100.00" line (06-dialog-V001.png). Vendor V002 showed "No outstanding purchases for this vendor."
  - Searching "MT-PU" left the two MT purchases. A search with no match showed "No purchase matches."
  - Sorting by Outstanding worked.
  - Ticking two rows showed "2 selected". OK added both rows with Paid 0.00 and the toast "Added 2 documents from Outstanding Payable" (09-rows-added.png).
  - Escape closed the dialog and returned focus to the button.
- **Overdue text**: each row showed "dd/mm/yy · due dd/mm/yy · N d overdue" in red.
- **Save with nothing typed (UA-PA-03)**: both rows turned red with "Enter the amount paid." and the toast said "Can't save. 2 things to fix." The cursor moved to the first Paid box.
- **Paid more than outstanding**: the message read "Paid can't be more than the outstanding 100,000.00." (11-paid-over-outstanding.png). See P-5.
- **Paid 100,000.00 + 50,000.50 (UA-PA-04)**:
  - Balance, Total and Grand Total (150,000.50 THB) updated at once.
  - The Bank amount followed the Grand Total.
  - The two decimals were kept.
- **Short case (UA-PA-05)**:
  - Bank typed as 100,000 gave the exact design text: "50,000.50 still to split. Paid in the table is 50,000.50 more than the payment methods." There was also the link "Add 50,000.50 to Bank / Mobile Transfer" and the line "or lower Paid in the table".
  - The helper text changed to "You typed this amount…".
  - On Save, the panel turned red (15-short-save-red.png). With only this problem left, the toast read "Can't save. Payment methods are 30,000.50 short of the Grand Total."
- **Over case (UA-PA-06)**:
  - Bank 200,000 gave: "49,999.50 more than the Grand Total. The payment methods add up to 200,000.00, the Grand Total is 150,000.50." The link "Use the Grand Total (150,000.50)" set the amount back.
  - With only this problem left, the toast read "Can't save. Payment methods are 10,000.00 over the Grand Total." (17-over-save-red.png).
- **Two or more methods (UA-PA-07)**:
  - Add method offered only the unused methods (Cash, Credit / Debit Card, Other). After I added Cash, it offered only Credit / Debit Card and Other.
  - With two methods the message changed to "Type the amounts or use Fill on a method." Fill on Cash set it to exactly the remaining 50,000.50.
  - When all four methods were used, the Add method button was hidden.
- **Bank field**: it would not take more than 100 characters.
- **Other method**: an Other amount without a description was refused with "Describe the payment." An Other method left at 0.00 was quietly dropped on Save, as the spec says.
- **Slip**:
  - A PDF and a 6 MB PNG were refused with "Use a JPEG or PNG up to 5 MB."
  - A 400 KB PNG uploaded and showed its size and "Click to preview" (24-slip-400kb.png). The preview opened larger and closed with Escape.
- **Save (approval On)**:
  - The payable saved as **Draft**. The page became read-only "Payable Details", showing the methods with amounts, "Bank · date time" and the slip chip (27-after-save.png).
  - Edit and Delete worked. Changing the vendor during Edit asked "Change vendor? The purchases in the table will be removed." with "Keep vendor" / "Change vendor".
  - Cancel with unsaved changes asked "Discard unsaved changes?".
- **Draft holds nothing**: while Payable 4 was Draft, another new payable still offered the full outstanding of both purchases.
- **Send to approve (UA-PA-09)**:
  - The confirm worked and the status became **Pending Approval**, read-only, with no Edit or Delete (33-pending.png).
  - While pending, another new payable no longer offered purchase 7, and purchase 5 showed the reduced amount, so the money was held.
- **Approve Center › Payable**:
  - The list showed "2 documents" and the value. Clicking the number opened a clear read-only preview with lines, methods, bank and note (41-preview-try.png).
  - Approve asked "Its 2 purchase payments reduce the purchases' outstanding, and it can no longer be edited." After approval, the payable was **Approved · Read-only** with no Edit or Delete.
- **Revise / Reject**:
  - Payable 5 was sent back with a reason. The page showed "Revise: {reason}" and could be edited again.
  - In Edit, the picker gave back this payable's own amount. After I changed Paid to 1,000.00, it was sent again and the Approve Center showed "Sent again after Revise".
  - Reject needs a reason. It left the payable **Rejected · Read-only**, and the purchase amount came back (44-rejected.png).
- **Delete**:
  - Payable 6 (Draft) asked "Delete 6? … can't be undone." Afterwards the page moved to a fresh new payable.
  - Opening the deleted payable's link showed "Deleted by … · Read-only", with no Restore.
- **Fully paid leaves the dialog (UA-PA-10)**:
  - After Payable 4 was approved, purchase 7 was gone from Outstanding Payable.
  - After Payable 7 was approved, purchase 5 was gone too (47-dialog-after-full.png).
  - The partly paid PU-1 and purchase 1 stayed.

### 2. Receivable (`/account/receivable`)

- **New page (UA-RC-01)**:
  - The wording was correct: Customer, Currency THB (read-only), Sale No., Received *, "Choose a Customer above, then Outstanding Receivable lists what is still open.", and the notice "…Choose the customer, then add Sale No. lines with Outstanding Receivable."
  - Outstanding Receivable could not be clicked until I chose a customer.
- **Outstanding Receivable dialog**:
  - It listed the three approved sales of CM01 that still had money due. Searching "MT-2026" found only my sale 3.
  - Select-all ticked all three ("3 selected") and added them with the toast "Added 3 documents from Outstanding Receivable".
  - Removing a row with the red minus worked.
- **Received and split**:
  - Received 300 + 1,000 with Bank 800 + Cash 500 saved.
  - The short and over messages used "Received in the table…" (UA-RC-03/04). The toasts were "Can't save. Payment methods are 500.00 short of the Grand Total." and "…700.00 over the Grand Total."
- **Save with approval Off (UA-RC-05)**:
  - The receivable became **Approved** at once, with Edit and Delete still available.
  - After an edit, the toast read "3 saved · 1,800.00 THB received from {customer}."
- **Fully received leaves the dialog**:
  - I edited Receivable 3 to receive all of sale 3. Sale 3 no longer appeared in Outstanding Receivable, and it also left O/S Receivable.
  - Sale 2 showed its lower remaining amount (9,000.00).
- **Delete**: deleting Receivable 4 (Approved, 500.00 on sale 2) gave the 500.00 back. Sale 2 showed 9,000.00 again.
- **Slip**:
  - A 122 KB PNG uploaded and previewed.
  - A 400 KB PNG was refused. This is the known limitation the owner deferred; see P-4.

### 3. O/S Receivable (`/account/account-outstanding/receivable`)

- **List**:
  - The list showed the two sales of CM01 that still had money due:
    - Sale 1: 540,000.00 / 290,000.00 / 250,000.00, red "3 days overdue", **Overdue**.
    - Sale 2: 25,909.50 / 16,909.50 / 9,000.00, amber "Due today", **Open**.
  - Sale 3, which I had fully received, was correctly gone.
  - The Total row gave 565,909.50 / 306,909.50 / 259,000.00.
- **Status counts**: Not settled (2), Overdue (1), Open (1), Due in 7 days (1). Each filter showed the right sale.
- **Search**: "GRUB" found sale 1 by stone code. A search with no match showed "No sales match these filters." with Clear filters, and Clear filters emptied the search.
- **Customer filter**: the popover had Clear and the customer list. Picking the customer changed the button label and kept both rows.
- **Date range**:
  - 1–4 Dec gave no rows and 29–30 Nov gave both sales.
  - A range over 366 days showed "Choose a range of 366 days or less."
  - Start after Due showed "Start must be on or before Due."
- **Sort and page size**:
  - Sorting by Balance toggled ascending and descending.
  - The page size offered 10 / 25 / 50.
  - Sort, filters and page size stayed after a page reload.
- **Expand**:
  - Both the chevron and a click on the row opened the receivables as child rows under the sale, each with number, date, amount and an Approved badge.
  - The amounts add up to the sale's Received (40,000 + 250,000 for sale 1; 5,909.50 + 10,000 + 1,000 for sale 2).
  - The deleted Receivable 4 did not appear.
- **Links**: the receivable number opened the receivable and the sale number opened the sale.
- **Customize view**:
  - Locked columns were shown as always on. Hiding Received removed the column, and that choice stayed after a reload.
  - Esc closed the panel.
- **Excel**: disabled, with the tooltip "Excel export isn't available yet".
- **Print**:
  - With no rows ticked, Print printed the current page with the open sale's receivables underneath.
  - With one row ticked, the button became "Print selected rows" and printed only that sale, with its own total and "Printed 4 Dec 2026, 10:05".
- **Refresh**: reloaded the list.
- **Pagination**: with only 2 rows I could not see more than one page.

## Problems and possible problems

### P-1. Clicking into a Paid / Received box and typing gives 10 times the amount (high)

- **Start**: a new Payable with one purchase added. Paid shows 0.00.
- **Steps**:
  1. Click once in the middle of the Paid box.
  2. Type `100`.
  3. Press Tab.
- **Expected**: Paid is 100.00. A customer who clicks the box expects to replace 0.00.
- **Actual**: the cursor lands **before** "0.00". The box reads "1000.00", and after Tab it shows **1,000.00**. The Grand Total and the following Bank amount jump to match.
- The same happens with Received on the Receivable page; I noticed it there first, when a typed 100 became 1,000.00. Clicking at the right end of the box puts the cursor after "0.00" instead.
- It is visible on screen, but in a payment screen a busy cashier can easily save ten times the real payment, especially when there are several rows.

### P-2. "Enter the bank." does not show when the split is also wrong (medium)

- **Start**: a Payable or Receivable with one row, Paid / Received above 0, and the Bank name empty.
- **Steps**:
  1. Type a Bank / Mobile Transfer amount smaller than the Grand Total (for example 50 against 1,000).
  2. Press Save.
- **Expected**: both problems are shown. The toast "Can't save. 2 things to fix." should point to two places.
- **Actual**: the toast says 2 things, and the cursor jumps to the Bank name box, but the Bank name box shows **no** message. Only the red split panel is visible, and pressing Save again changes nothing.
- When the split is correct, "Enter the bank." does appear. So the user is told there are 2 problems but can only see one (15-short-save-red.png).

### P-3. The "Add method" menu does not close with Escape or a click elsewhere (low)

- **Start**: Payable or Receivable with Grand Total above 0.
- **Steps**:
  1. Press "+ Add method".
  2. Press Escape, or click somewhere else on the page (for example on "Grand Total" or the Document Note).
- **Expected**: the menu closes.
- **Actual**: the menu stays open over the page (24-slip-400kb.png, bottom right). It only closes when I press "+ Add method" again or pick a method.

### P-4. Receivable slips over about 256 KB are refused with a misleading message (known limitation, low)

- **Start**: a Receivable with a Bank / Mobile Transfer method.
- **Steps**: Attach Slip, then choose a 400 KB PNG.
- **Actual**: the slip is not attached, and the message says "Use a JPEG or PNG up to 5 MB." The same file attaches fine on Payable. A 122 KB PNG attaches on Receivable.
- The owner deferred this, so it is a known limitation, not a new bug. My only remark is the wording: a customer whose 400 KB phone screenshot is refused with "up to 5 MB" will not understand why. Until the limit is lifted, the message could state the real limit.

### P-5. An overpaid row shows a negative Balance labelled "settled" (low)

- **Start**: a Payable with purchase 7 (outstanding 100,000.00).
- **Steps**: type Paid 150000 and press Tab.
- **Expected**: the row warns at once, or the Balance makes the overpayment obvious.
- **Actual**: Balance shows **-50,000.00** with "settled" underneath. Only Save shows "Paid can't be more than the outstanding 100,000.00." (11-paid-over-outstanding.png). Save does block it, so no wrong data is stored, but "settled" next to a minus amount is confusing.

### P-6. The slip file name is replaced by "slip.png" after saving (low)

- **Steps**:
  1. Attach `slip-400kb.png` on Payable, or `slip-small.png` on Receivable.
  2. Save.
- **Expected**: the saved document shows the file name I chose.
- **Actual**: before Save the chip shows the real name; after Save it shows "slip.png". With several payments it becomes harder to tell which bank slip was attached (27-after-save.png).

### P-7. The disabled Outstanding Payable button looks active and gives no hint (low)

- **Start**: a new Payable with no vendor chosen.
- **Steps**: look at Outstanding Payable, hover over it, then click it.
- **Expected**: per the spec, it looks disabled and shows "Choose a vendor first."
- **Actual**: it looks the same as when it is active (solid dark). Clicking does nothing, and no tooltip appears on hover (02-payable-new.png). A new user may think the button is broken. I saw the same on Outstanding Receivable.

### P-8. Date boxes cut off the year (low)

- **Where**:
  - The Date & Time date box in Bank / Mobile Transfer on Payable and Receivable.
  - Both date boxes of the O/S Receivable range.
- **Actual**: a filled date reads "04/12/202" or "01/01/202". The last digit of the year is hidden (24-slip-400kb.png; the O/S Receivable range after typing 01/01/2025). A customer has to click in to check the year, which matters when recording a payment date.

### P-9. Partial payment on a foreign-currency purchase can move the remaining amount by a rounding step (for verification, low)

- **Start**: purchase 5 (MT-PU-001) in AFN at rate 100.00. Outstanding was 459,500.00 THB.
- **Steps**:
  1. Pay 50,000.50 THB against it.
  2. Send to approve.
- **Observed**: the remaining outstanding became **409,499.00** THB, not 409,499.50. Paying that remainder then fully settled the purchase.
  - In total, 459,499.50 THB was paid for a 459,500.00 THB purchase.
- I understand this follows the approved rule: amounts are kept in the purchase currency at 2 decimals, with no FX gain or loss (ADR-0061 D3). With this test rate, one cent of AFN is 1 THB, so the effect looks big.
- It is noted here so the owner can confirm that a customer seeing "Paid 50,000.50, outstanding dropped 50,001.00" is acceptable. I am not reporting it as a bug.

### Noticed outside the requested scope

- When I approved my Sale 3 (1 item) in Approve Center › Sale, the confirm said "Its **0 items** are recorded as sold to the customer…". It should say 1 item. I did not test this further.

## Checks not run and why

- **Payable with approval Off** (UA-PA-08: Save goes straight to Approved, Edit/Delete stay available): not run. Payable approval was On, and I did not change the shared setting. The same "approval Off" behaviour was seen on Receivable.
- **Receivable with approval On** (UA-RC-06: Draft → Send → Approve Center › Receivable): not run. Receivable approval was Off and I left it unchanged.
- **Purchase / Sale in-use message** (UA-PA-11, UA-RC-07): not run. The purchases and sales that have payable or receivable lines are Approved and read-only, because Purchase and Sale approval are On. Edit and Delete are not offered, so the in-use message cannot be reached without changing shared settings.
- **A purchase in a real foreign currency such as USD @ 34**: not run. Only AFN @ 100 test purchases existed, and they did show the converted line.
- **Outstanding Payable / Receivable date range (Start → Due) and Load more**: not run. There were fewer than 50 rows, and I did not try the range in the pickers.
- **O/S Receivable**:
  - Not run: "+ x pending" (needs Receivable approval On), "No exchange rate", more than one page (only 2 rows), the loading and error states, and the no-access view for a user without rights.
- **Phone or tablet layout**: not run. I tested on desktop only.

No passwords or real customer data are written in this report. I referred to the dev customer only by its code, CM01.

## Re-test 2026-12-04

- Request: the owner asked on 2026-12-04 "manual-tester ลองให้อีกรอบ", for the fixes recorded in [INV-20261204-001](../../task/investigation/INV-20261204-001-settlement-manual-test-findings.md).
- Setup: same browser, account and screen size as the first run. Test data ref: MT-2026-12-04-R2.

### Round 1: the app still showed the old screens (P-4 only)

The first re-test found that the frontend still showed the old screens, because the dev frontend had not recompiled with the changed files.

Only **P-4** could be confirmed in that round:

- Receivable accepted PNG slips of 400 KB, 2.1 MB and 4.1 MB.
- A 6 MB PNG and a PDF were still refused with "Use a JPEG or PNG up to 5 MB."

The parent then restarted the frontend dev container. Volumes were not touched.

### Round 2: fresh code, fresh browser

- I used a brand-new browser profile, so no old page code could come from the browser cache.
- I checked Payable and Receivable for each item. For Receivable I did **not** save, because saving would change a real Sale's balance.
- The money boxes and payment methods were tested against purchase PU-1 / purchase 1 (vendor V001) and sale 2 (customer CM01).

### Results

| Item | Result | What I saw |
|---|---|---|
| P-1 money box typing | **Pass** | Clicking the middle of a Paid / Received box showing 0.00 emptied it. Typing 100 gave "100", and after Tab it showed 100.00. The Bank amount followed with 100.00. On a newly added Cash method, typing 40 gave 40.00. Clicking into 0.00 and leaving without typing kept 0.00. Clicking into Bank 100.00 and leaving kept 100.00. Same results on Payable and Receivable. |
| P-2 "Enter the bank." with a split problem | **Pass** | Bank was empty and Bank 100 + Cash 40 was 40.00 over a 100.00 Grand Total. On Save, the toast said "Can't save. 2 things to fix.", and both problems were visible: the over panel and "Enter the bank." under the Bank field. Same on both pages (R3-payable-p2.png). |
| P-3 Add method menu closes | **Pass** | Escape closed the menu. When I opened it again and clicked "Grand Total" elsewhere on the page, it closed. Same on both pages. |
| P-4 Receivable slip size | **Pass** (round 1, not repeated) | See round 1 above. |
| P-5 Overpaid row | **Pass** | On a fresh Payable, before any Save, I typed Paid 25000 against an outstanding of 20,000.00. The red message "Paid can't be more than the outstanding 20,000.00." appeared at once, and the Balance read "-5,000.00 More than outstanding". The word "settled" did not appear. Receivable showed "Received can't be more than the outstanding 9,000.00." and "More than outstanding" (R3-payable-p5-fresh.png). |
| P-6 Slip file name | **Pass with the known limit** | I attached `slip-4mb.png` on Payable and saved. In the same tab the chip read "slip-4mb.png" after Save and also after a reload. In a **new browser tab** the same payable showed "slip.png", as the fix record says (the original name is only remembered in the tab that uploaded it). Other users will still see "slip.png". |
| P-7 Disabled Outstanding button | **Pass** (with a note) | Before a vendor or customer was chosen, the button was light grey with grey text (R3-payable-p7.png) and turned dark once one was chosen. Hovering gives the hint "Choose a vendor first." / "Choose a customer first.". This hint is the browser's own small pop-up label, which my headless browser cannot show in a screenshot, so I confirmed the text but did not see it drawn. |
| P-8 Full 4-digit year | **Pass** | Payable and Receivable Bank Date & Time showed "04/12/2026" in full. The O/S Receivable Start / Due boxes showed "29/11/2026" / "30/11/2026" in full. |
| Regression: Payable main save | **Pass** | I chose V001, added purchase 1, set Paid to 10.00, entered the Bank name, attached a 4.1 MB slip, set Ref MT-2026-12-04-R2, then pressed Save. It saved as **Draft "Payable 9"** with the toast "Saved 9 as Draft". The read-only view showed the Bank, date and time and the slip. I then deleted it. |
| Regression: Receivable without saving | **Pass** | The customer picker, Outstanding Receivable dialog, Received typing, split messages, Add method and validation all worked as described above. I did not save. |

### Test data from the re-test

- **Payable 8** (round 1) and **Payable 9** (round 2): both MT-2026-12-04-R2, Draft, and both deleted. Neither held any money.
- **Receivable**: I made no saves. Round 1 uploaded four test slips to a Receivable that was never saved, so those files may remain in storage without a document.

### Still open

- **P-6**: the original slip name only lasts in the tab that uploaded it. A lasting fix needs the server to keep the name, which is an owner / SA decision recorded in INV-20261204-001.
- **Payable with approval Off** and **Receivable with approval On**: still not run, as in the first round.
