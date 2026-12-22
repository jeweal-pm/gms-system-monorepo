# User check: Sale From Memo Out (sale rev 2, FE-SL-013…020 / BE-SL-201…210)

Date: 2026-12-19 · Environment: local dev app (headless browser) · Tester role: jewelry ERP customer

## What I tried

1. Memo stock already out at the customer:
   - Opened Memo Outstanding › Customer. Memo Out 4 had 10 pcs still out.
   - Created a new Sale for the same customer and clicked **From Memo Out**. Picked Memo Out 4 and changed the quantity to 2 pcs / 2 ct.
   - Saved, sent to approve and approved it as SL15.
2. Our own stock:
   - Created Memo Out MO-1 with 4 pcs of Ruby LOT4 from the Safe and approved it.
   - Sold 2 pcs from it with **From Memo Out** at a new price of 900/ct and approved it as SL16.
3. Checked the results in these pages:
   - Memo Outstanding › Customer
   - Memo Out Return › Memo Outstanding picker
   - Purchase › Memo Stock picker
   - Stock Card and Stock Value of the Safe LOT4 card
4. Tried to sell more than the amount still out.

## What worked

- **Buttons:** they appear in the order From Reserve, From Memo Out, From Stock.
- **Picker:** looks like the Reserve picker, with the Memo Out no., the out and return-due dates, and the outstanding pcs and weight.
- **Sale row:** shows "from 4" or "from MO-1" under the Stock ID.
  - Only pcs, weight and price (and the discount) can be changed.
  - The price starts at the Memo Out price.
- **Selling too much is stopped:**
  - I entered 11 pcs when only 8 were out.
  - Save was refused with "Row 1: More than the outstanding 8 pcs", and no document was created.
- **Memo Outstanding › Customer:** after SL15, Memo Out 4 shows Sold 12 (was 10) and Outstanding 8 (was 10).
- **Memo Out Return:** it only offers what is still out: MO-1 2 pcs and Memo Out 4 8 pcs.
- **The next From Memo Out picker** also shows the reduced amounts.
- **Purchase:** the sold memo stone (LOT222, from vendor V001) appears in the "Sold to customers · must be purchased" group, so it can be bought in.
- **Stock Card (Safe LOT4):**
  - MO-1 shows OUT 2: 4 were sent and the 2 sold moved to the sale row.
  - SL16 shows OUT 2 and the balance ends at 6.
  - This matches how Reserve works.
- **Stock Value (Safe LOT4):**
  - Memo Out rows stay in the list.
  - The MO-1 row has Balance 8 and Amount 24,400, which is 8 × 3,000 + 2 still out × cost 200. Its P/L did not change.
  - The SL16 row's P/L rises by the real sale amount of 1,800.
  - The older Memo Out 4 row has Amount 16,000, which is 5 × 3,000 + 5 × 200.
- **Stock Value Total row:** now shows the price (3,000.00 Price list) instead of "No price".

## Possible issues

- **Error shown only on Save:** when the quantity is above the amount still out, nothing appears next to the field while typing. The message only shows on Save. This is acceptable, but it would help to see it sooner.
- **Missing stone code:** the Memo Out 4 row shows "—" as the stone code. This comes from the memo receipt, which has no stone code, and is not caused by this change.

## Not checked

- **Editing a Memo Out after part of it is sold:** an approved Memo Out is read-only in the screen, and the block on editing after a sale is covered by automated tests.
- **Approving from a notification:** not tried.
