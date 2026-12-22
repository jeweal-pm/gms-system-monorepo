# User check: Sale From Memo Out follow-up, plus a Stock Card / Stock Value review

Date: 2026-12-19 · Branch: test/19-12-26-manual-test (from dev 96e0e47) · Environment: local dev app, headless browser · Tester role: jewelry ERP customer

## What I tried

1. **Sale draft From Memo Out (SL17, deleted afterwards):**
   - Saved 1 pc from MO-1 as a draft.
   - Edited it to 3 pcs when only 2 were out, then to 2 pcs.
   - Deleted the draft.
2. **One sale from four sources (SL18, approved):**
   - From Reserve: RS-6, 1 pc
   - From Memo Out: Memo Out 4, memo stock, 1 pc
   - From Memo Out: MO-1, our stock, 1 pc at 800/ct
   - From Stock: GRDI-SD, 1 pc
3. **Memo Out Return of the last piece still out on MO-1 (MOR-2, approved):**
   - A second draft, MOR-3, was saved by mistake and deleted.
4. **Lot shared by several Stock IDs:** MO-1 sent LOT4 as one line, covering Stock IDs 5747039 and 5747040. I checked which Stock ID each sale and return used.
5. Reviewed the Stock Card and Stock Value of every card touched.

## What worked

- **Drafts:** a draft holds nothing. Memo Outstanding, the Memo Out Return picker and the Sale picker all kept showing 2 pcs still out.
- **Limits on Save:** saving 3 pcs was stopped. The row and the panel both said "More than the outstanding 2 pcs / 2.000 ct", and no request was sent.
- **Deleting a draft** worked.
- **Four-source sale (SL18):** approved in one go.
  - Memo Out 4 went from 8 to 7 still out, with Sold 13.
  - MO-1 went from 2 to 1 still out.
  - The memo stone's sold count rose to 11, so 6 pcs are waiting to be purchased.
- **Return after a partial sale:** the return picker offered only 1 pc for MO-1. After MOR-2, MO-1 left Memo Outstanding (fully settled). Its P/L stayed the same.
- **Lot over several Stock IDs:** used oldest first.
  - SL16 used 5747039.
  - SL18 used 5747040.
  - MOR-2 returned 5747040.
  - The stock buckets match: 5747039 has 2 sold; 5747040 has 1 sold and 1 back on hand.
- **Stock Value, Safe LOT4:**
  - After SL18, the MO-1 row shows OUT 1 (4 sent − 3 sold).
  - Each row's Amount = balance × price + 1 still out × cost 200.
  - SL18 adds the real sale amount: P/L 800 → 1,600.
  - MOR-2 adds IN 1 and leaves P/L unchanged.
- **Stock Value, Tray C LOT1:** after the 1 pc sold through RS-6, P/L went −600,000 → −594,000 (sale amount 6,000) and Amount = 5 × 2,000,000.

## Problems and possible problems

1. **Wrong label on Memo Out rows (minor):**
   - Start: a sale with a row taken From Memo Out (MO-1).
   - Action: click the row to open its side panel.
   - Expected: a label that says the row came from Memo Out.
   - Actual: the label reads "From stock". The table row correctly shows "from MO-1".
2. **A sold-out card disappears from Stock Value, and so does its profit or loss:**
   - After SL18 sold the last GRDI-SD stone, its card (P/L about −11,200) vanished from the Stock Value list.
   - The list's total P/L changed by that amount, although nothing about that stone's real result changed.
   - This is the open decision P-1.
3. **Reserved goods are shown differently in the two reports:**
   - Tray C LOT1 has 5 pcs still reserved for the customer.
   - Stock Card counts the Reserve as OUT, so the card has balance 0 and is not in the Stock Card list at all.
   - Stock Value counts the same 5 pcs as in hand, at full price (10,000,000).
   - Memo Out goods, by contrast, are OUT in both reports and valued at cost.
   - A user comparing the two reports sees different balances for the same lot.
4. **Past rows change when the price changes:**
   - Stock Value uses one current price for every row of the card.
   - MOR-2 brought back a stone priced 600/ct into a card where the other stones are priced 3,000/ct. Those are AED 300 at the selling rate.
   - The card price became 2,657.14, and every earlier row's Amount changed. For example, the MOR-1 row went from 30,000 to 26,571.43.
   - The column is labelled "Current value", but users may still read it as the value at that date.
5. **Possible data setup issue:** the same lot LOT4 holds stones priced in AED 300/ct (3,000 THB) and THB 600/ct. Tray C ruby has a price list of 2,000,000/ct, but it was reserved and sold at 6,000/ct with a cost of 100,000/ct. These look like test data rather than system faults.

## Not checked

- **Approving from a notification.**
- **Reducing or deleting a Sale after approval:** an approved Sale is read-only in the screen. Releasing the quantity applies only to auto-approved Sales and is covered by automated tests.
- **Two drafts claiming the same Memo Out pieces:** nothing is held at draft, so the second approval is expected to be refused. I did not run this.
