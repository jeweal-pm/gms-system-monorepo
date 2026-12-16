# INV-20261214-002: From Stock row prices are not converted when the document currency differs or changes

## Tracking

- Ticket revision: 4 (Purchase source rows in any currency, 2026-12-16; SA rev 4 approved 2026-12-16). Revision 3: vendor documents, resolved below.
- Status: resolved. Rev 1–2 (customer documents) 2026-12-15; rev 3 (vendor documents) and rev 4 (Purchase in any currency) 2026-12-16. sec-auditor and security-auditor are clear on each diff. Not committed yet.
- Owner: frontend
  - Shared row builders: `features/trade-document/customer-stock.ts` and `features/sale/form.ts`.
  - Page forms: Quotation, Reserve, Memo Out and Sale.
  - SA is needed only if the owner wants the backend to refuse a mismatched price. See the proposal below.
- Priority: awaiting user review. The tester's view is **high**, because an invoice or quotation can go out many times too high or too low with no warning.
- Auditor / mode / run ID: manual-tester, customer check through the dev app (headless Chrome), 2026-12-14. The owner confirmed the problem on Quotation with screenshots on 2026-12-14.
- Date and audit scope: 2026-12-14. Scope:
  - The row price after From Stock, when the document currency is not the company currency.
  - The row price after the document currency is changed.
- Source commit, dirty paths, and relevant content hashes: branch `feat/14-12-26-user-location-phase2` at `016ca9d`, plus the uncommitted Phase 2 work. That work does not touch the price code.
- Related ticket / root-cause fingerprint:
  - Report: [2026-12-14-sale-rate-profit](../../testing/user-check/2026-12-14-sale-rate-profit.md), finding P-1.
  - Fingerprint: `doc-currency-price-not-converted`.
- Category: hardening. This is a functional money defect found by manual testing, with no security impact.
- Verdict: not-applicable

## Evidence and impact

Lot Sale Prices are kept in the company currency (THB). The document's Exchange Rate cannot be typed into: it comes from Currency setup, for example USD = 33.

| # | Page | Steps | Expected | Actual |
|---|---|---|---|---|
| C-1 | **Sale** | THB → From Stock, lot E2E-L1 (15,000 THB/ct, 3 ct) → change Currency to USD | 454.55 USD/ct, or a warning | **15,000.00 USD/ct**, total 45,000 USD (about 1.48 M THB, 33× too high). Save sends `currency USD, exchangeRate 33.0000, unitPrice 15000.00`. Saved as draft **SL10**. Screenshot: `artifacts/2026-12-14-sale-rate-profit/02-switched-to-usd.png` |
| C-2 | **Sale** (edit) | SL11, saved correctly at 454.55 USD/ct → Edit → change Currency to AED (rate 10) | 1,500.00 AED/ct, or a warning | **454.55 AED/ct**, total 1,363.65 AED (about 13.6 k THB instead of about 45 k THB). Not saved. Screenshot `04-edit-to-aed.png` |
| C-3 | **Quotation** (owner) | Currency USD first → From Stock: LOT4, GRDI-SD, B2-DISDEVVSSQA | Prices converted: 600 ÷ 33, 2,000 ÷ 33, 8,000 ÷ 33 | Sale price **empty** and Amount 0.00 USD on every row, so the user must type every price |
| C-4 | **Quotation** (owner) | THB → From Stock (same 3 lots) → change Currency to USD | Converted prices, or a warning | **600.00 / 2,000.00 / 8,000.00 USD** kept. Total 19,200 USD instead of about 581.82 USD |

There are two pricing paths in the code, and both keep the number when the currency changes:

1. **Sale** uses `ownSalePrice` in `frontend/src/features/sale/form.ts:181-188`.
   - It divides by the rate correctly, but only when a lot is picked (C-1 and C-2 versus the correct case in the report).
2. **Quotation, Reserve and Memo Out** use `lotUnitPrice` in `frontend/src/features/trade-document/customer-stock.ts:91-94`.
   - It never converts. When the lot's `saleCurrency` is not the document currency, it returns `""` (C-3).
   - Users of `lotToStockLine`: `quotation/components/QuotationForm.tsx:300`, `trade-document/customer-stock-config.tsx:95` (Reserve, Memo Out) and `memo-out/api.ts:44`.
3. **Currency change** does not change the prices of existing rows on any of these pages (C-1, C-2, C-4).
   - `sale/components/SalePage.tsx:182-235` only asks about From Reserve rows.
   - The other forms do nothing to the row prices.

Impact: the printed and saved document has the old number under the new currency. Nothing on the screen looks wrong. Rows keyed in by hand have the same issue when the currency is changed afterwards.

Not checked:
- Purchase / Purchase Order with PO lines, when the currency is changed after picking.
- Memo Receive and Memo Return. Their prices come from the vendor document in its own currency.

## Proposed work

- Allowed code scope: frontend only.
  - `features/trade-document/customer-stock.ts`, `features/sale/form.ts`.
  - The header currency handlers of the Quotation, Reserve, Memo Out and Sale forms.
  - Their tests.
- Suggested remediation (owner chooses):
  1. **Convert on pick, every page.** Use one shared helper, the current Sale rule, for Quotation, Reserve, Memo Out and Sale. Company-currency Sale Price ÷ document rate, 2 dp, half-up. A Memo Stock lot is used as is only in its own currency.
  2. **On currency change, ask the user.** For example: "Row prices were set in THB. Recalculate them in USD?"
     - **Recalculate** converts every row priced from stock or typed in: old price × old rate ÷ new rate, 2 dp.
     - **Keep numbers** leaves them as they are.
     - Cancel restores the previous currency and rate. This is the same pattern as the From Reserve confirm.
  3. Optional, needs SA: the backend could record each line's price source and currency. This is not needed for 1 and 2.
- Acceptance criteria:
  - USD first, then From Stock on Quotation, Reserve, Memo Out and Sale gives price = Sale Price ÷ rate. Example: 15,000 THB → 454.55 USD.
  - THB → pick → change to USD: the user is asked. Recalculate gives 454.55 USD/ct, and the saved payload has `unitPrice 454.55` with `exchangeRate 33.0000`.
  - USD → AED on edit, with Recalculate: 454.55 × 33 ÷ 10 = 1,500.02 AED/ct. Keep numbers leaves 454.55. Cancel restores USD and 33.
  - Unit tests cover the shared helper and the currency-change handler on each page. The existing Sale tests still pass.
- Validation gap: after the fix, run a manual check on all four pages.
- Test data to clean up on dev: draft SL10 (wrong price, kept as evidence) and SL11.

## Decision and fix (revision 2, 2026-12-15)

- Owner decision 2026-12-15: "Recalculate (คิดราคาใหม่เป็น ราคาเดิม × rate เดิม ÷ rate ใหม่) ส่วนปุ่ม Cancel ให้คืนสกุลเงินเดิม". The option "Keep numbers" is dropped.
- Shared helper `frontend/src/features/trade-document/document-currency.ts`:
  - `rateOf`: the company currency is 1, the document currency uses its own rate, other currencies use the Selling Rate.
  - `convertMoney`: 2 dp, half up.
  - `lotPriceIn`: the price of a picked lot.
  - `convertDocumentMoney`: converts unit prices, AMOUNT line and document discounts, service charges and the labor rate. Percentages and empty values stay as they are.
  - `recalculateConfirm`: the question text.
  - `afterDialogClose`: waits until the dialog has closed.
  - `use-rate-book.ts` reads the Setup › Currency rates. It uses the same cached query as the header.
- **Picking a lot:**
  - Quotation (`fillFromStock`), Reserve and Memo Out (`customerFromStockProps` / `CustomerFromStockPicker`) now convert the price into the document currency.
  - Sale converts Memo Stock lots too. Own stock was already converted.
- **Currency change:**
  - `QuotationInfoForm recalculatePrices` (Quotation, Reserve, Memo Out) asks **Recalculate / Cancel** only when the document has money in it. Cancel puts the previous currency and rate back.
  - Sale: `createReserveRowGuard` asks once. The question covers removing the From Reserve rows (the server needs them in the sale currency) and recalculating the rest.
  - Memo Out Return is not changed. Its prices come from the Memo Out.
- **Header disappeared after "Keep currency" on Sale** (owner screenshot 2026-12-15):
  - The header was put back while the modal was still open. Chrome then laid out the header grid at zero width.
  - Fix: restore the header after the dialog has closed and painted (`afterDialogClose`).
  - The Cancel label is now "Cancel".
- **Verification:**
  - New `test/trade-document/document-currency.test.ts`.
  - Sale guard and confirm tests are extended, and the Reserve and From Stock config tests are updated.
  - Frontend: 232 files and 2164 tests pass. `tsc` and ESLint are clean.
  - Dev app check (headless Chrome, 2026-12-15):
    - Sale with 2 From Reserve rows → USD → Cancel: back to THB, header visible.
    - LOT4 600 THB/ct + Memo LOT124 500 AFN/ct → USD → Recalculate: 18.18 and 1,515.15 USD, reserve rows removed.
    - Quotation: Cancel kept THB; Recalculate gave the same figures; a lot picked in USD gave 2,000 THB → 60.61 USD.
    - Reserve: picked in USD (18.18 / 1,515.15), then AED → Recalculate gave 59.99 / 5,000.00 AED.
  - Nothing was saved in these checks.
- **Rounding note:** each recalculation rounds to 2 dp. Changing currency several times can move a price by a few satang, for example 600 THB → 18.18 USD → 59.99 AED. This follows the owner's formula.
- **Still not checked:** Purchase and Purchase Order after picking PO lines.

## Revision 3: vendor documents (owner 2026-12-16)

The owner asked for the same behaviour on the vendor side: "ในขา vendor ราคาไม่แปลงตามสกุลเงินช่วยเปลี่ยนให้เหมือนกันด้วย".

**Before the change:** changing the Currency on Purchase Order, Purchase, Memo Receive or Memo Return changed only the Exchange Rate. Every amount kept its number in the new currency, so a price of 3,300 THB became 3,300 USD.

Two documents also kept rows taken from a source in the old currency, and Save then failed with `currency_mismatch` because the backend refuses rows in a currency other than the document's:
- Purchase: rows from Memo Stock and from Purchase Orders.
- Memo Return: rows from Memo Stock.

**Fix:**
- Shared helpers:
  - `trade-document/document-currency.ts` adds `currencyChangePatch` and `currencyChangeConfirm`.
  - `trade-document/use-currency-change.tsx` adds the `useCurrencyChange` hook.
- The hook is used by `VendorDocumentInfoForm` (Purchase Order, Purchase, Memo Return) and by `MemoReceiveInfoForm`.
- When money is already on the document, a currency change asks **Recalculate / Cancel**:
  - Recalculate converts unit prices, amount discounts (line and document), service charges and the labor rate. The formula is old price × old rate ÷ new rate, rounded to 2 dp.
  - Cancel restores the previous currency and exchange rate.
- Rows that are bound to the old currency are removed, and the same question names them first:
  - Purchase uses `PURCHASE_CURRENCY_BOUND`. Rows from Memo Stock and Purchase Orders are removed; keyed rows stay.
  - Memo Return uses `MEMO_RETURN_CURRENCY_BOUND`. All of its rows come from Memo Stock, so they are all removed.
  - If rows are removed but nothing is left to recalculate, the question is "Change the currency?" with the buttons Cancel and Change currency.
- Nothing is asked when nothing would change, or when the rates are not known yet.

**Verification:**
- New tests: `test/trade-document/vendor-currency-change.test.ts` (6 tests).
- Updated `test/memo-return/memo-return.test.ts`.
- Full frontend suite: 2,229 of 2,230 tests passed. The one failure is the existing `toast.test.ts` CRLF failure, which is not related to this change.
- tsc and ESLint are clean.
- Checked in the dev app, nothing saved:
  - New Purchase Order with a labor rate of 3,300 THB, changed to USD, then Recalculate: the rate became 100.00 USD.
  - New Memo Receive with the same steps and Cancel: the currency went back to THB, the rate stayed 3,300, and the header layout was intact.
- Not checked in the dev app: removal of Purchase rows taken from Memo Stock or a Purchase Order. This no longer applies after rev 4, because Purchase keeps those rows and recalculates them.
- sec-auditor and security-auditor: both clear on the same uncommitted diff (2026-12-16). The change is client form state only; the backend still checks currency and rows on save. No ticket.

## Revision 4: Purchase takes source rows in any currency (owner 2026-12-16)

- Owner decision (chat, 2026-12-16): "อนุญาตข้ามสกุลเงิน". A Purchase may take the vendor's Memo Stock lots and approved PO lines in any currency; changing the purchase currency keeps those rows and recalculates their price. This replaces the rev 3 rule that removed them.
- Needs SA: it changes approved purchase design (SA-PU-06/07/09/12/13/14, lot `currency_mismatch`). Bundle: [purchase SA revision 4](../../apps/backend/master/purchase/decisions.md#sa-revision-4-approved-2026-12-16-source-rows-in-any-currency) (SA-PU-28…31), status **approved 2026-12-16**, no migration.
- Summary: pickers vendor-only (`currency` optional, PO rows gain `currency`); save/approve keep the vendor check and drop the currency check; the line price stays in the purchase currency; starting Price = source price × source rate ÷ purchase rate, 2 dp half-up, rates from Setup › Currency Selling Rate (purchase currency: its own rate); payable, Load to Stock cost, Memo Stock buckets and PO outstanding unchanged. Memo Return stays strict.
- Work: [purchase TODO › SA revision 4](../todo/purchase.md#sa-revision-4-source-rows-in-any-currency-approved-2026-12-16) BE-PU-009/010, then FE-PU-015/016. Corrective ledger: this is a new owner-requested scope, not a retry of pass 1.

### Revision 4 implementation (2026-12-16)

- **Backend (BE-PU-009/010):**
  - The Purchase pickers take `currency` optionally. PO rows now carry `currency`.
  - Save and Approve check only the vendor. The currency comparisons in `completeSourceLines`, `expandLotTakes` and `takeForPurchase` are removed.
  - Memo Return is unchanged and stays strict.
- **Frontend (FE-PU-015/016):**
  - The pickers no longer send `currency`, and each row shows its own currency.
  - The starting Price of an added row is converted to the purchase currency using the Setup › Currency rates (`PurchasePriceContext`).
  - `PURCHASE_CURRENCY_BOUND` is removed, so a currency change keeps the picked rows and recalculates them.
- **Verification:**
  - backend-api-master purchase, trade-document, memo-return and purchase-order suites pass on a disposable PG (127.0.0.1:55442, removed afterwards), including the new IT-PU-B12/B13 and UT-PU-B08 cases.
  - The full master suite had 3 failures: migration tests that look for `partner._prisma_migrations`. They come from how the test DB was migrated and are not related to this change.
  - Frontend: 2,230 of 2,231 tests pass. The one failure is the existing toast CRLF test.
  - tsc and ESLint are clean.
- **Dev app check (nothing saved):** new Purchase for vendor V001 in THB.
  - The Memo Stock picker lists AED and AFN lots.
  - LOT124 (500 AFN/ct) was added at 50,000.00 THB/ct.
  - Changing to USD and choosing Recalculate gave 1,515.15 USD/ct, and the row was kept.
- sec-auditor and security-auditor: both clear on the rev 4 backend and purchase diff (2026-12-16). Vendor scoping is kept, SQL fragments are bound parameters, and the lock order and approve checks are unchanged. No ticket.

### Decision: no backend price check (owner 2026-12-16)

Proposal 3 is **not done**. It would have had the backend record or check each line's price source and currency. The owner said "เห็นด้วย บันทึกว่าไม่ทำ".

- Prices are editable by design, so the server cannot tell a forgotten conversion from a negotiated price.
- The UI now converts prices on pick and asks Recalculate / Cancel on every document, and tests cover both the UI and the backend.
- If a price-audit report is wanted later, it starts as a new SA request.

### Dev app Save and Approve check, TC-PU-16 (2026-12-16, owner-authorized)

**Steps:** new Purchase for vendor V001 in THB. From Memo Stock, added lot LOT124, which is in AFN at 500 AFN/ct. The price came in as 50,000.00 THB/ct. Set the quantity to 1 pc / 1 ct, then Save.

**Result:**
- Saved as draft **PU-5**.
- Send to approve set it to Pending Approval.
- Approve in Approve › Purchase set it to **Approved**.
- Memo Stock LOT124 went from 10 pcs / 10 ct to **9 pcs / 9.00 ct**. The other lots did not change.

**Dev data left:** PU-5, approved, 1 ct of LOT124.

**Not checked in the dev app:** a cross-currency Purchase Order line through Approve. The integration test IT-PU-B13 covers it.
