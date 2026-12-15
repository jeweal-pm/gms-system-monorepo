# Customer check: Sale price when the currency changes, and Stock Value Profit/Loss (2026-12-14)

- Request: owner, 2026-12-14: "อยาก manual testing ว่าคำนวนเงินว่าส่งค่าผิดไหมตอนเปลี่ยน exchange rate ราคา ตอนคำนวน profit สูตรคำนวน make sense ไหม". The owner wanted to know two things: whether the right money values are saved when the exchange rate changes, and whether the Profit formula makes sense.
- Tester: `manual-tester`. I tested as a customer who has used jewelry ERP systems for 20 years.
- Pages used:
  - Setup › Currency (read only)
  - Sale
  - Report › Stock Movement › Stock Value
- Build: branch `feat/14-12-26-user-location-phase2`. Local dev stack at `http://localhost:8080`.
- Browser: headless Chrome driven by a script, 1920 × 1080. I signed in as the local demo admin. No passwords are written here.
- Data:
  - Customer: the fake test buyer **MTE2E1**.
  - Stock: the test lot **MT-2026-12-04-E2E-L1** (Ruby, 6 pcs, 3.00 ct, Sale Price 15,000 THB/ct). It was bought at 100 AFN/ct with a rate of 100.
  - Rates in Currency setup: USD 33, AED 10, AFN 100. THB is the base currency.
- To check the numbers, I also read the stock cost and purchase prices from the local database, read-only. I changed nothing there.
- Screenshots: [artifacts/2026-12-14-sale-rate-profit/](artifacts/2026-12-14-sale-rate-profit/)

## How the exchange rate works on Sale (what a user sees)

- The Exchange Rate box cannot be typed into. It fills itself from Currency setup when you pick the currency, for example "THB per 1 USD = 33.0000".
- So the only way to "change the rate" on a Sale is to change the currency.

## What worked normally

| # | What I did | Result |
|---|---|---|
| 1 | New Sale in THB, From Stock, picked lot E2E-L1 | Price 15,000.00 THB per ct, Amount 45,000.00 THB. Correct. |
| 2 | New Sale, picked **USD first**, then picked the same lot | Price 454.55 USD per ct (15,000 ÷ 33), Amount 1,363.65 USD. Correct. |
| 3 | Saved the Sale from step 2 (SL11) | The saved document has currency USD, rate 33.0000, 6 pcs, 3.000 ct and price 454.55. These match the screen. |
| 4 | Stock Value list | All 11 rows add up. I checked each Profit/Loss against the purchase cost and Sale Price. Each one matches the formula below. |
| 5 | Purchase cost in a foreign currency | It is converted at the Purchase's own rate. Example: 100 AFN/ct × 100 = 10,000 THB/ct. Lot L1 shows a cost of 30,000 for 3 ct, so Profit is 45,000 − 30,000 = 15,000. Correct. |

## Problems found

### P-1 (serious): changing the currency after adding items keeps the old number but puts the new currency on it

1. Starting point: a new Sale for customer MTE2E1 in **THB**.
2. Click From Stock, tick lot MT-2026-12-04-E2E-L1, OK. The row shows 15,000.00 THB per ct, Amount 45,000.00 THB.
3. Change Currency to **USD**. The Exchange Rate becomes 33.0000.
4. Expected: the price is converted to 454.55 USD (the same value as 15,000 THB). If the system cannot convert, it should at least warn me.
5. What happened:
   - The row now says **15,000.00 USD** per ct, and the Amount says **45,000.00 USD**.
   - The Grand Total says 45,000.00 USD, which is about 1,485,000 THB. That is 33 times the real price.
   - No message appeared.
6. I clicked Save. It saved without any warning as **SL10**: currency USD, rate 33.0000, unit price 15000.00. Screenshot: `02-switched-to-usd.png`.
7. The same happens the other way, which loses money:
   - I opened SL11 (454.55 USD per ct, correct) and clicked Edit.
   - I changed the Currency to **AED** (rate 10).
   - The row now says 454.55 **AED**, total 1,363.65 AED. That is about 13,637 THB instead of about 45,000 THB, roughly 70 % too cheap.
   - I did not save this edit. Screenshot: `04-edit-to-aed.png`.

Why it matters: a salesperson often adds the stones first and picks the currency later, or fixes a wrong currency at the end. The invoice then goes out many times too high or too low, and nothing on the screen looks wrong.

I suggest one of the following:
- Convert the row prices again when the currency changes.
- Or ask, as you already do for From Reserve rows: "Prices were set in THB. Recalculate them in USD?"

### P-2 (small): a few satang of rounding when converting

- 15,000 THB ÷ 33 is rounded to 454.55 USD per ct.
- 454.55 × 33 = 15,000.15 THB per ct.
- For 3 ct, the THB value is about 45,000.45 instead of 45,000.00.
- This is normal rounding at 2 decimal places. I am only noting it in case accounting compares the THB value of the invoice with the price list.

## Is the Profit/Loss formula sensible? (Stock Value)

The page computes, for each stone, location and lot:

> **Profit/Loss = (Sale Price list × remaining balance) − (average purchase cost × remaining balance)**

All in THB.
- The cost is the Purchase line price after the line discount, converted at that Purchase's rate.
- If the lot has no Sale Price, the price of the last approved Sale of the same stone is used instead. That price is converted at the Sale's rate.

The figures follow this formula exactly. For example, lot L in Safe:
- Sale price average 27,500 × 10 ct = 275,000.
- Cost 20,000 × 10 ct = 200,000.
- Profit/Loss = 75,000.

As a customer, the formula makes sense as **"expected margin if I sell what is left at my list price"**. Some points the owner should be aware of:

1. **It is not real profit from sales.**
   - It is profit on paper for stock still in the safe.
   - Real profit (Sale price − cost of what was sold) is not shown here.
   - The column name "Profit/Loss" could make a manager think it is real profit. A clearer name would be "Expected margin" or "Unrealised P/L".
   - The design records this formula as still waiting for owner confirmation (SQ-SV-06).
2. **Cost does not include whole-document costs.**
   - The cost leaves out the Purchase's whole-document discount, service charges and labor.
   - If you pay labor or shipping on the whole Purchase, the real cost is higher and Profit looks better than it is.
3. **"Last sale" price is before discount.**
   - When a lot has no Sale Price, the value uses the last invoice price before any line or document discount.
   - If you usually give 5–10 % discount, the stock looks more valuable than it is.
4. **Possibly wrong data: a large loss on GRDI-SD.**
   - Row GRDI-SD (Safe) shows −11,200.
   - Its cost is 30,000 THB/ct: it was bought at 300 AFN/ct with a rate of 100.
   - Its Sale Price is only 2,000 THB/ct.
   - The formula works correctly. The Sale Price was probably typed wrong at Load to Stock, or typed in the wrong currency. Please check this lot.
5. **Some older stock still shows AED as its currency.**
   - Lots LOT1, LOT4, MT-PO-LOT-1 and the per-piece B2 diamonds show AED.
   - Their costs look like THB values. For example, LOT1 cost is 100,000, which is 1,000 AFN × 100.
   - It looks like the company currency was changed in the dev data at some point. This only matters if real data ever changes company currency. I did not investigate it further.

## Not run

- **Changing a rate in Currency setup while a draft Sale is open.** I did not change shared Currency setup data. From what the screen shows, a saved draft keeps the rate it was saved with.
- **Approving a foreign-currency Sale, then checking Stock Value "Last sale".** All test lots already have a Sale Price, so the "Last sale" path would not show.
- **Quotation, Reserve and Memo Out.** These use the same price filling and may have the same P-1 behaviour, but I did not test them. Update 2026-12-14: the owner confirmed the problem on Quotation. Tracked in [INV-20261214-002](../../task/investigation/INV-20261214-002-doc-currency-price-not-converted.md).

## Test data left behind (dev only)

- **SL10**, Draft, customer MTE2E1: saved with the wrong 15,000 USD per ct, as evidence for P-1. Delete it when it is no longer needed.
- **SL11**, Draft, customer MTE2E1: 454.55 USD per ct, correct.
