# Customer check: Merge/Split Stock and Stock Transfer Location, end to end (2026-12-17)

- Pages: Inventory › Merge/Split, Inventory › Stock Transfer Location, Approve › Merge/Split Stock, Approve › Transfer Location, Report › Stock Value, Report › Stock Card.
- Branch / build: `test/17-12-26-manual-test` (from `dev` 51285d4) on the local dev stack, desktop screen 1920 × 1080.
- Feature references:
  - Merge/Split: `document/apps/frontend/merge-split/ui-spec.md` (Q-MS-01…14, S-01…S-06, C-01…C-03).
  - Transfer: `document/apps/backend/inventory/stock-transfer-location/api-contract.md` (SA rev 1, ADR-0060).
  - The Approve Center version check from INV-20261120-001.
- Approval setting: **On** for both documents.
- Signed in as the admin. No real customer data was used.

## Summary

I was able to:
- split one stock into two;
- merge two stocks into one;
- move part of a stock to another location;
- send all three to approval and approve them.

After approval, the stock list, Stock Value and Stock Card all show the right quantities and the right cost. Nothing was lost or double counted. When the same stock was in two waiting documents, the second approval was refused, so no stock could be moved twice.

The problems are about what people see:
- the merged row hides its piece count;
- the approver sees a value of 0.00 THB;
- a refused approval only says "Try again";
- a Split leaves no line in the Stock Card.

## What I did and what worked

### Merge/Split: Split (MS-1, Ref. MT-2026-12-17-MS)
1. I opened Merge/Split, pressed **From Stock** and picked our own stock 5747032: Ruby 1.1, LOT4, Safe, 4 pcs / 4.00 ct at 200 THB per ct.
   - The list shows one row per Stock ID with cost and sale price, which is clear.
2. The "How should these stocks be converted?" window explained Split and Merge well.
   - With one stock picked, Merge was greyed out with the note "Pick at least 2 stocks to merge".
3. **Create 2 rows** split the stock evenly into 2 pcs / 2.000 ct + 2 pcs / 2.000 ct, at 400.00 + 400.00 THB, with a green **Balanced** tag.
4. I changed one row to 1 pc. The page responded in three ways:
   - An orange banner said "Result does not match the source: Pcs 4 vs 3, Weight 4.000 vs 4.000".
   - The group showed "Left 1 pcs · 0.000 ct".
   - **Save** was disabled.
5. I put it back to 2 pcs and pressed Save. The result was **MS-1, Draft**.
6. I pressed **Send to approve**. The confirm "Send MS-1 to approve?" explained the document locks, and the status became **Pending Approval**.
7. While MS-1 was waiting, stock 5747032 no longer appeared in Merge/Split's From Stock list, which is right.

### Merge/Split: Merge (MS-2)
1. I picked 260026 (Safe3, 2 pcs / 0.67 ct) and 260027 (Safe, 2 pcs / 0.40 ct), both 7,650 THB per pc.
2. The Merge option summary was correct: "2 stocks → 1 new stock · 4 pcs · 1.07 ct · average 7,650.00 THB per pcs". It also said the details come from the most expensive stock per piece.
3. I pressed Save without choosing a location. Four things told me it was required:
   - the message "Row 1: Location is required";
   - a red Location box;
   - the row panel opened at the Location field;
   - no save happened.
4. I chose **Safe** and saved. The result was **MS-2, Draft**, total 30,600.00. I then sent it to approval.

### Stock Transfer Location (ST-2, Ref. MT-2026-12-17-ST)
1. I picked 260025: LOT4, Safe B shelf 2, 2 pcs / 2.00 ct.
2. I pressed Save with no destination. It was refused with "Row 1: Select a new location".
3. I chose **Safe**, 1 pc / 1.000 ct, and saved. The result was **ST-2, Draft**. I then sent it to approval with the same clear confirm window.

### Approving
1. The Approve side menu showed counts on Merge/Split Stock (2) and Transfer Location (2).
2. I approved MS-1. The confirm said "Its source stocks are converted into new stocks with new Stock IDs…".
   - The approval used the version I was looking at, as INV-20261120-001 requires.
   - The new stocks were 5747039 and 5747040.
3. I approved ST-2. The moved part became a new stock, 5747041, at Safe.
4. I approved MS-2. The new stock is 5747042.

### Results after approval
Merge/Split's From Stock list showed exactly what I expected:

| Before | After |
|---|---|
| 5747032 (4 pcs, Safe, 800 THB) | 5747039 + 5747040, each 2 pcs / 2.00 ct / 400 THB, Safe |
| 260026 + 260027 (Safe3 + Safe, 30,600 THB) | 5747042, 4 pcs / 1.07 ct / 30,600 THB, Safe, 7,650 per pc |
| 260025 (2 pcs, Safe B shelf 2) | 260025 1 pc at Safe B shelf 2, plus 5747041 1 pc at Safe |

- **Stock Value** grouped these correctly:
  - Safe / RUB1.1 LOT4: 5 pcs / 5.00 ct.
  - Safe B shelf 2: 1 pc.
  - Safe / B2: 4 pcs / 1.07 ct.
- **Stock Card**:
  - Safe / LOT4 shows ST-2 coming in from "Safe B shelf 2", 1 pc / 1.00, and a balance of 5 / 5.00.
  - Safe / B2 shows MS-2 and a balance of 4 / 1.07.

## Problems and possible problems

### P-1. A saved Merge shows no piece count on the new stock (medium) — [INV-20261217-001](../../task/investigation/INV-20261217-001-merge-result-pcs-hidden.md)
- Starting point: MS-2 saved; opened from its tab.
- Steps: open MS-2 and look at the Result row.
- Expected: Pcs shows **4** next to Weight 1.070.
- Actual: the Pcs box is empty. Weight 1.070 is shown.
  - The saved document really has 4 pcs; the box is too narrow to show the number.
  - The Price column next to it is also cut off ("7,650.00 TH…", "average of 2 stocks · per p…").
  - A user checking the merge before sending it would think the pieces were lost.

### P-2. The approver sees "0.00 THB" and no detail for Merge/Split and Transfer (medium) — [INV-20261217-002](../../task/investigation/INV-20261217-002-approve-value-zero-merge-transfer.md)
- Starting point: MS-1, MS-2, ST-2 and ST-3 waiting for approval.
- Steps: Approve › Merge/Split Stock, then Approve › Transfer Location.
- Expected: Value shows what is being converted or moved (800.00, 30,600.00, …), and Detail says what it is (Split / Merge, stone).
- Actual:
  - Every row shows **0.00 THB**.
  - Merge/Split rows show "—" in Detail.
  - Transfer rows show the Ref. and "1 line", which is fine.
  - An approver could think these documents have no value and approve without opening them.

### P-3. A transfer whose stock was already used fails with only "Try again" (medium) — [INV-20261217-003](../../task/investigation/INV-20261217-003-approve-transfer-on-hand-short-message.md)
- Starting point:
  - MS-1, which splits all 4 pcs of 5747032, is waiting.
  - I made ST-3 (Ref. MT-2026-12-17-ST-HELD), which moves 1 pc of the same 5747032. It saved and was sent without any warning.
- Steps: approve MS-1, then approve ST-3.
- Expected: approval refused with a reason such as "5747032 no longer has enough stock (0 pcs left)".
- Actual:
  - The refusal itself is right: nothing moved.
  - The approver only sees "Couldn't approve ST-3. Try again." in the corner and under the buttons.
  - Trying again can never succeed, and nothing says to Reject it or which stock is the problem.
  - I rejected ST-3 to clean up.

### P-4. Transfer's From Stock list offers stock that is already in a waiting Merge/Split, and shows no Stock ID (low, possible)
- Starting point: MS-1 (5747032) and MS-2 (260026, 260027) waiting.
- Steps: Stock Transfer Location › From Stock.
- Expected: same as Merge/Split's list, which hides stocks held by a waiting document. At least the Stock ID should show, so I can tell rows apart.
- Actual:
  - All three held stocks are listed and can be picked, which is how ST-3 in P-3 was made.
  - The list shows Lot and Stone code but no Stock ID. Rows 3 and 7 both read "LOT4 · RUB1.1-SDGVVSSQ" and differ only by location and date.
  - Whether a Draft should be allowed to pick held stock is for the owner to decide. The result today is a document that can never be approved.

### P-5. A Split inside one location leaves no line in the Stock Card (low, possible)
- Starting point: MS-1 approved (5747032 → 5747039 + 5747040, all at Safe).
- Steps: Stock Card › RUB1.1-SDGVVSSQ / Safe / LOT4.
- Expected: an MS-1 line showing 5747032 out and the two new Stock IDs in, so I can trace where 5747032 went.
- Actual:
  - There is no MS-1 line. The balance is still correct, 5.
  - The last line about this stone is LS-5, which loaded 5747032.
  - The Merge (MS-2) does show, but only as one net line "260027 +1, in 2 pcs / 0.67" on the Safe card.
  - If the card is meant to show net change per location only, the owner may accept this; for an audit it is hard to follow.

### P-6. Locked controls look clickable (low, visual)
- **Merge/Split:** in a saved Draft before Edit, and while Pending, the black **From Stock** button and the white Pcs / Weight boxes look active. They do nothing; they are locked.
- **Transfer Location:** a saved ST-2 with one line shows four extra numbered rows (2–5) with remove icons in view mode.

### Seen outside this check (for verification) — [INV-20261217-004](../../task/investigation/INV-20261217-004-stock-value-sale-price-currency.md)
- Stock Value, B2 row: the price list is 8,000 per pc, but this stock's sale price is in **AED**. The Amount is 32,000.00, and the Profit/Loss of 1,400.00 is worked out against the THB cost of 30,600.
- It looks as if the AED price is counted as THB. Please verify against the Stock Value rules; I did not dig further.

## Checks not run, and why
- Revise, Delete / Restore, Edit after approval ("in use" lock): not tried today.
- A second user with only some rights, or locations limited by user (ADR-0068): not tried. All steps used the admin.
- Photos on Merge/Split rows: not tried.
- Phone / tablet layout: not tried.
- Midway through the session my test browser stopped passing mouse clicks to the page. Later steps used direct button presses of the same buttons. The confirm windows and results were the same as by mouse, so I do not count it as an app problem.

## Test data created (all dated 17/12/2026)
- **MS-1** (Split, Ref. MT-2026-12-17-MS): Approved → 5747039, 5747040.
- **MS-2** (Merge): Approved → 5747042. Ref. left empty.
- **ST-2** (Ref. MT-2026-12-17-ST): Approved → 5747041 at Safe; 260025 keeps 1 pc.
- **ST-3** (Ref. MT-2026-12-17-ST-HELD): Rejected with the note "Stock was split by MS-1 (manual test)".
