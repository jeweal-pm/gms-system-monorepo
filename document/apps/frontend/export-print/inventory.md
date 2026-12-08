# Page inventory: export-print (UI revision 1)

Status: **pending-review**. Code evidence: `grep window.print|PrintFrame|beforeprint|Printer|FileSpreadsheet|ExcelIcon|xlsx|csv|EXCEL_UNAVAILABLE` over `frontend/src` on 2026-12-07 (branch `fix/04-12-26-ui`, 128bf5b). No Excel / CSV export and **no Excel import** exist anywhere; `package.json` has no PDF or spreadsheet library.

Variants: **V1** Document · **V2** Report · **V3** Fixed (see [ui-spec](ui-spec.md#variants-d)). Phase = TODO item that wires the page.

## Transaction documents (V1) — header `quotation/components/header/QuotationHeader.tsx`

Today: Print icon **disabled** on 14 pages (no `onPrint`), enabled on Merge/Split (`window.print()` of the read-only view); "Export Excel" **disabled** on all 15.

| # | Page (route) | Component | Family | Party label | Today Print / Excel | Data gap | TODO |
|---|---|---|---|---|---|---|---|
| 1 | Quotation (`/pre-sale/quotation/[id]`) | `quotation/components/QuotationForm.tsx` | T1 | QUOTATION TO + SHIP TO | disabled / disabled | R-EP-2, R-EP-3 | FE-EP-006, FE-EP-010 |
| 2 | Reserve (`/pre-sale/reserve/[id]`) | `trade-document/document-form.tsx` | T1 | CUSTOMER | disabled / disabled | R-EP-2/3 | same |
| 3 | Memo Out (`/memo/memo-out/[id]`) | `document-form.tsx` | T1 | CUSTOMER | disabled / disabled | R-EP-2/3 | same |
| 4 | Memo Out Return (`/memo/memo-out-return/[id]`) | `document-form.tsx` | T1 | CUSTOMER | disabled / disabled | R-EP-2/3 | same |
| 5 | Memo Receive (`/memo/memo-receive/[id]`) | `memo-receive/components/MemoReceiveForm.tsx` | T1 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 6 | Memo Return (`/memo/memo-return/[id]`) | `document-form.tsx` | T1 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 7 | Purchase Order (`/purchase/purchase-order/[id]`) | `purchase-order/components/PurchaseOrderForm.tsx` | T1 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 8 | Purchase (`/purchase-order/purchase/[id]`) | `document-form.tsx` | T1 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 9 | Sale (`/sale/sale/[id]`) | `document-form.tsx` | T1 | CUSTOMER | disabled / disabled | R-EP-2/3 | same |
| 10 | Payable (`/account/payable/[id]`) | `payable/components/PayablePage.tsx` | T4 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 11 | Receivable (`/account/receivable/[id]`) | `receivable/components/ReceivablePage.tsx` | T4 | CUSTOMER | disabled / disabled | R-EP-2/3 | same |
| 12 | Load to Stock (`/inventory/load-to-stock/[id]`) | `load-to-stock/components/LoadToStockPage.tsx` | T2 | VENDOR | disabled / disabled | R-EP-2/3 | same |
| 13 | Merge/Split (`/inventory/merge-split/[id]`) | `merge-split/components/MergeSplitPage.tsx` | T3 | — | **`window.print()`** / disabled | R-EP-2 | same (+ remove its print CSS) |
| 14 | Stock Adjustment (`/inventory/stock-adjustment/[id]`) | `stock-adjustment/components/StockAdjustmentPage.tsx` | T3 | — | disabled / disabled | R-EP-2/3 | same |
| 15 | Stock Transfer Location (`/inventory/stock-transfer-location/[id]`) | `stock-transfer-location/components/StockTransferLocationPage.tsx` | T3 | — | disabled / disabled | R-EP-2/3 | same |

## Daybook (V3) — `trade-document/daybook/daybook-panel.tsx`, `daybook-print.tsx`

| Entry | Today | New | Data gap | TODO |
|---|---|---|---|---|
| Daybook footer "Print report" on all 15 pages above | `window.print()` of `DaybookPrintContent` via `PrintFrame` (one row per document, daybook-filters S-10) | V3 modal, Daybook Report · Detail (lines, subtotals, status, user / time, total) | **R-EP-5** lines of ≤ 100 selected documents | FE-EP-009 |

## Report pages (V2)

| # | Page (route) | Component | Print today | Excel today | Rows options | Data gap | TODO |
|---|---|---|---|---|---|---|---|
| R1 | Purchase Outstanding (`/purchase-order/purchase-outstanding`) | `purchase-outstanding/page.tsx` → `MemoOutstandingPage` | `window.print()`: current page / selected items (`PrintExcel`) | disabled (`EXCEL_UNAVAILABLE`) | all / page / selected | R-EP-4 | FE-EP-008, FE-EP-010 |
| R2 | Memo Outstanding – Vendor (`/memo/memo-outstanding/vendor`) | `memo-outstanding-vendor/components/memo-outstanding-vendor-page.tsx`, `print-view.tsx` | same | disabled | all / page / selected | R-EP-4 | same |
| R3 | Memo Outstanding – Customer (`/memo/memo-outstanding/customer`) | `memo-outstanding-customer/page.tsx` → `MemoOutstandingPage` | same | disabled | all / page / selected | R-EP-4 | same |
| R4 | O/S Payable (`/account/account-outstanding/payable`) | `os-payable/components/os-payable-list-page.tsx`, `print-view.tsx` | `window.print()` selected rows / current page | disabled | all / page / selected | R-EP-4 | same |
| R5 | O/S Receivable (`/account/account-outstanding/receivable`) | `os-receivable/components/os-receivable-list-page.tsx`, `print-view.tsx` | same | disabled | all / page / selected | R-EP-4 | same |
| R6 | Stock Card list (`/report/stock-movement/stock-card`) | `stock-card/components/stock-card-list-page.tsx`, `print-view.tsx` (`PrintFrame`) | same | disabled | all / page / selected | R-EP-4 | same |
| R7 | Stock Card detail (`/report/stock-movement/stock-card/[cardKey]`) | `stock-card-detail-page.tsx` | `window.print()` current page | disabled | all / page | R-EP-4 | same |
| R8 | Stock Value list (`/report/stock-movement/stock-value`) | `stock-value/components/stock-value-list-page.tsx`, `print-view.tsx` | selected / current page | disabled | all / page / selected | R-EP-4 | same |
| R9 | Stock Value detail (`/report/stock-movement/stock-value/[cardKey]`) | `stock-value-detail-page.tsx` | current page | disabled | all / page | R-EP-4 | same |
| R10 | Aging Stock (`/report/aging-stock`) | `aging-stock/components/aging-stock-list-page.tsx`, `print-view.tsx` | selected / current page | disabled | all / page / selected | R-EP-4 | same |

Only R1 has a design (341–358); R2/R3 reuse it exactly (same component). R4–R10 follow the V2 pattern with their own table columns (A, Q-EP-16).

## Setup / record pages (V3 record print — A, Q-EP-15)

Header `partner/components/partner-page-header.tsx` (Print saved record + Excel disabled) unless noted.

| # | Page | Print today | Excel today | Proposed | TODO |
|---|---|---|---|---|---|
| S1 | Customer (`/setup/customer`) | `window.print()` saved record (`partner-print-view.tsx`) | disabled | V3 record PDF; Excel = customer list | FE-EP-011 |
| S2 | Vendor (`/setup/vendor`) | same | disabled | same | FE-EP-011 |
| S3 | Currency (`/setup/currency`) | `window.print()` saved record | disabled | same | FE-EP-011 |
| S4 | Location Master (`/setup/location-master`) | same | disabled | same | FE-EP-011 |
| S5 | Stone Master (`/setup/stone-master/[page]`) | `window.print()` (`stone-print-view.tsx`) | disabled | same | FE-EP-011 |
| S6 | User & Permission (`/setup/user-permission`) | `window.print()` saved user (`components/page-header.tsx`) | disabled | same | FE-EP-011 |
| S7 | Company Profile (`/setup/company-profile`) | **unavailable** ("Printing isn't available yet") | unavailable | V3 record PDF; Excel = profile as one sheet | FE-EP-011 |

Pages with no Print / Excel control (no change): Approve Center, Approval Setup, Decimal Setup, Document Setup, Home, Settings / profile, list routes without `[id]` (they open a new document).

## Totals

- Print entry points to migrate: **15 document headers + 1 Daybook (×15 pages) + 10 report pages + 7 setup pages = 33 surfaces**; `window.print()` call sites removed: 17.
- Excel icons to implement: **15 document headers + 10 report toolbars + 7 setup headers = 32**.
- Excel import: **0** (read-excel-file not used in rev 1).
