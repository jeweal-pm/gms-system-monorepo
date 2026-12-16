# INV-20261214-002: From Stock row prices are not converted when the document currency differs or changes

## Tracking

- Ticket revision: 2
- Status: resolved 2026-12-15 (pass 1 of 3); sec-auditor and security-auditor both clear on the same uncommitted diff (no ticket)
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
