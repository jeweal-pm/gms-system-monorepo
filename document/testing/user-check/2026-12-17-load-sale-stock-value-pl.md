# Customer check: Load to Stock → Sale → Stock Value profit and loss

- Date: 2026-12-17
- Feature / revision: stock-value SA revision 3 (cumulative Profit & Loss, TODO BE-SV-301…305, FE-SV-301) and the Load to Stock Pcs box fix
- Tried as: a jewelry company user who receives stones from a purchase, sells them, and then checks whether the lot made money
- Screen: desktop 1920 × 1080, dev system, test data only

## What I did

1. **Load to Stock.**
   - Opened a new Load to Stock and picked vendor V001 · Org.
   - Clicked **From Purchase** and picked the one open line: PU-1, GDI-SDAA DIAMOND, 10 pcs, 10.00 ct, 1,000.00 AFN per ct (100,000.00 THB per ct).
   - Chose load mode **None**, set location **Safe**, Stock Price 100,000 and Sale Price 120,000 THB per ct.
   - Saved it as **LS-10** (Draft), sent it to approve, then approved it in Approve › Load to Stock. It became Stock ID 5747043.
2. **Stock Value, before the sale.**
   - Opened Report › Stock Movement › Stock Value › GDI-SDAA (Safe, LOT123).
3. **Sale.**
   - Opened a new Sale (SL13) and picked a test customer; both addresses filled in by themselves.
   - Clicked **From Stock**, searched "GDI-SDAA" and picked the stone: 10 pcs, 10.00 ct at 120,000.00 THB per ct = 1,200,000.00.
   - Saved, sent to approve, and approved it in Approve › Sale.
4. **Stock Value, after the sale.**
   - Opened the same card again, then the Stock Value list.

## What worked

- Every step gave a clear result:
  - "Saved LS-10 as Draft" and "Saved SL13 as Draft".
  - A confirm box before sending each document to approve.
  - A confirm box on Approve that says what will happen.
  - "Nothing waiting" once each document was approved.
- **Before the sale**, the card shows one row:

  | Row | Balance | Amount | Profit & Loss |
  |---|---|---|---|
  | LS-10 Load to Stock | 10 pcs · 10.00 ct | 1,200,000.00 | **-1,000,000.00**, in red: the cost of the stones I received |

- **After the sale**, the card shows the money coming back:

  | Row | Balance | Amount | Profit & Loss |
  |---|---|---|---|
  | LS-10 Load to Stock | 10 · 10.00 | 1,200,000.00 | -1,000,000.00 (red) |
  | SL13 Sale | 0 · 0.00 | 0.00 | **200,000.00**, in green |
  | Total | 0 · 0.00 | 0.00 | **200,000.00** (green) |

  - This is what I expected. I paid 1,000,000 and sold for 1,200,000, so the lot made 200,000.
  - The figure moves from a loss to a profit as soon as the sale is approved.
- Hovering over the Profit & Loss heading explains the figure: "Cumulative sales minus cost of goods received (0 = break-even)".
- On the Load to Stock page, the Pcs boxes of saved documents now show their numbers. LS-3 shows 3, 5, 2, 6 and 4.

## Possible issues for review

### P-1: A lot that is fully sold disappears from the Stock Value list, together with its profit

- **Situation:** GDI-SDAA (Safe, LOT123) was fully sold by SL13 and shows +200,000.00 on its own page.
- **Steps:** open Report › Stock Movement › Stock Value, with the default view.
- **Expected:** to see the lot and its 200,000.00 profit in the list, or at least in the list total, since the list column is called Profit/Loss.
- **Actual:**
  - The lot is not in the list, because the list shows only stones still in stock.
  - The Total Profit/Loss stayed at -889,850.00, the same as before the sale.
  - Profit from lots that are sold out can only be seen by opening each lot's page.
- **Owner decision needed:** should sold-out lots stay in the list, at least when they have a Profit/Loss? Should the total include them?

### P-2: The load mode window says "per pc" for a stone priced per ct

- **Situation:** new Load to Stock, PU-1 line priced 1,000.00 AFN per ct.
- **Steps:** From Purchase → tick the PU-1 line → OK.
- **Expected:** "1,000.00 AFN per ct · 100,000.00 THB per ct".
- **Actual:**
  - The window "How should these PU lines go into stock?" shows "PU-1 · 1,000.00 AFN per ct · 100,000.00 THB per **pc**".
  - The Merge option in the same window correctly says "average 100,000.00 THB per ct".
- **Impact:** text only. The saved load used per ct correctly.

## Not checked

- Two partial sales, which would show the figure passing 0 (break-even) step by step. One full sale was used instead.
- A sale in another currency.
- Discounts or tax on the sale. By the current rule (Q-SV-29) they are not part of the sales amount.
- The Stock Value list with a date range.

## Test data left in the dev system

- **LS-10** (approved): Stock 5747043, GDI-SDAA, Safe, LOT123, 10 pcs / 10.00 ct. It is now fully sold.
- **SL13** (approved): sale of 5747043 to the test customer MTE2E1, 1,200,000.00 THB.
- PU-1 has no open quantity left to load.
