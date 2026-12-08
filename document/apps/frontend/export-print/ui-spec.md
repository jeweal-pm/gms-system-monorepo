# UI specification: export-print (shared Export / Print preview, PDF and Excel on every page)

- Feature ID / revision: `export-print` / **1**
- Status: **approved** — approved-revision: 1 · approved-by: owner · approved-at: 2026-12-07 · approval-evidence: owner chat 2026-12-07 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0066; all defaults Q-EP-01…20 and Q-EPS-01…11 accepted)
- Owner request (Thai, 2026-12-07): "ทุกอันที่มีการปริ้น ไม่ว่าจะเป็น transaction daybook หรือ outstanding หากมีการปริ้นให้มีกดแล้ว preview แบบนี้ก่อนจะ print และ เสร็จแล้วให้ทำ pdf ให้ด้วยโดยใช้ libs นี้และ excel เอาทุกตัวที่มีใน web ใช้ libs อันนี้: pdfmake@0.3.15, read-excel-file, write-excel-file". Meaning: **every** print action (transaction documents, the Daybook print report, outstanding / report pages) first opens an Export / Print preview modal like the designs, then prints / saves a PDF generated with **pdfmake 0.3.15**; **every** Excel export (and import, if any) uses **write-excel-file** / **read-excel-file**. This is a requirement, **not approval**.
- Source: owner images copied to [source/](source/) (no Figma URL; values are **pixel estimates**, ±2 px CSS / ±1 pt PDF):

| File | Size | Content | Scale |
|---|---|---|---|
| `337.png`, `338.png` | 1071 × 749, 1057 × 660 | Figma frame "Modal-Export-Print-Quotation-Portrait 1" with redlines: 24 px paddings around the Export settings column and preview area; Preview toolbar 12 px padding | Figma canvas (zoomed out) |
| `339.png` = `340.png` (identical) | 3840 × 2160 | Export / Print · Quotation QT2610001, A4 portrait | 2× of 1920 × 1080 |
| `341.png` = `342.png` (identical) | 3840 × 2160 | Export / Print · Purchase Outstanding, A4 portrait | 2× |
| `343.png` | 3840 × 2160 | Purchase Outstanding, A4 landscape | 2× |
| `344.png` | 3840 × 2160 | Export / Print · Daybook Report · Detail (no settings column) | 2× |
| `345.png`–`348.png`, `350.png` | 1190 × 1684 | Quotation PDF A4 portrait: 1 page (346), 2 pages (347 page 1 "Carried forward", 348 page 2 compact header "Brought forward"), Reserve (350) | 2× of 595 × 842 pt |
| `349.png` | 1684 × 1190 | Quotation PDF A4 landscape | 2× |
| `351.png`, `352.png` | 595 × 842 | Purchase Outstanding PDF portrait page 1 (1 of 1 / 1 of 3) | 1× pt |
| `353.png`, `354.png` | 1190 × 1684 | Purchase Outstanding PDF portrait pages 2 and 3 (continuation header) | 2× |
| `355.png` | 842 × 595 | Purchase Outstanding PDF landscape page 1 | 1× |
| `356.png`, `357.png` | 1684 × 1190 | Purchase Outstanding PDF landscape continuation pages | 2× |
| `358.png` | 1684 × 1190 | Purchase Outstanding landscape last page (Grand total) | 2× |
| `359.png` | 1190 × 1684 | Daybook Report · Detail PDF portrait | 2× |
| `360.png` = `361.png` (identical) | 595 × 842 | Daybook Report · Detail PDF portrait | 1× |

- Evidence tags: **O** owner text · **D** read from the images · **C** existing code / approved spec / ADR · **A** assumption → [open-questions](open-questions.md).
- Bundle: this file, [page inventory](inventory.md), [open-questions](open-questions.md) (Q-EP-01…20), [data-fetching](data-fetching.md), [design-system](design-system.md), [conventions](conventions.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [dependencies](dependencies.md), [testing](testing.md), flow [diagram/export-print-flow.md](../../../diagram/export-print-flow.md). Central TODO: [`document/task/todo/export-print.md`](../../../task/todo/export-print.md). SA handoff: [coordination/handoffs/export-print-sa.md](../../../coordination/handoffs/export-print-sa.md) (SA running in parallel, **pending**).
- Inspection evidence (2026-12-07, branch `fix/04-12-26-ui` at 128bf5b): `grep window.print|PrintFrame|beforeprint|Printer|FileSpreadsheet|ExcelIcon|xlsx|csv` over `frontend/src` (results in [inventory](inventory.md)); `frontend/package.json` (no PDF / Excel library installed); `quotation/components/header/QuotationHeader.tsx` (Print enabled only when `onPrint` is passed — Merge/Split; Excel always disabled); `memo-outstanding-vendor/components/filter-bar.tsx` (`PrintExcel`, Excel "isn't available yet"); `stock-card/components/print-view.tsx` (`PrintFrame`, `StockCardPrintView`, `print.module.css` isolation); `trade-document/daybook/daybook-print.tsx`; `company-profile/schema.ts` (name, taxId, phone, email, address…, `bankDetails`, `showBankDetailsOnInvoice`, logo REST); `document-setup` (`declaration` per transaction type); `decimal-setup/number-format-provider.tsx` (`weightPlaces`, `pricePlaces`); `user-permission/api.ts` (`PRINT`, `EXCEL` actions); `app/layout.tsx` (IBM Plex Sans Thai via `next/font/google`); `document/gms-platform-spec.md` §3.5, §5, §8.7, §10 (server-side job rule — see F-07).

## Facts that shape the design (C)

| ID | Fact | Consequence |
|---|---|---|
| F-01 | Print today = `window.print()` of a hidden print view (`PrintFrame` + `print.module.css` isolation) on 10 report pages, 6 setup pages, the Daybook and Merge/Split. 14 of 15 transaction pages show a **disabled** Print icon (`QuotationHeader` without `onPrint`). | One shared modal replaces every `window.print()` path; transaction pages get Print for the first time. |
| F-02 | Every Excel icon is disabled / "Excel export isn't available yet" (transaction headers, report toolbars, partner / setup headers, company profile, user permission). No Excel library and no file import UI exist. | write-excel-file is new for all Excel icons; **read-excel-file has no consumer today** (Q-EP-14). |
| F-03 | `PRINT` and `EXCEL` are existing permission actions; report access types already carry `print` / `excel`; `DocumentAccess` has `print` but not `excel`. | Add `excel` to `DocumentAccess`; gate each button by its own grant. |
| F-04 | Report lists are server-paginated (10/25/50 per page; platform max 200). "All memos that match" in the design needs every matching row. | Needs a bounded "all rows for export" read per report → **requires-sa** (R-EP-4). |
| F-05 | Daybook print (daybook-filters FE-DB-006, approved) prints one table row per document from the loaded list rows; the new design 344 prints **document lines** with subtotals, status, user and time. | Needs a bounded "lines of selected documents" read → **requires-sa** (R-EP-5). Supersedes daybook-filters S-10 layout only (selection, cap 100 and gating unchanged). |
| F-06 | Company data exists in Company Profile (logo, name, address, phone, email, tax ID, bank details + "show on invoice"), the declaration in Document Setup per transaction type. No field exists for branch ("Head office"), payment term, sales person, delivery, terms & conditions, ship-to text on the quotation form. | Read access for print users and missing fields → **requires-sa** (R-EP-2, R-EP-3); Q-EP-06…09. |
| F-07 | `gms-platform-spec.md` §5/§8/§10 says generated files are heavy jobs in the `worker`, "no PDF/Excel generation" in Next.js, XLSX via ExcelJS streaming. The owner now names **client-side** libraries. | Generation runs **in the user's browser** (not the Next server, not an API), bounded by caps. This deviates from the platform spec → **SA ADR required** (R-EP-1) before install. |
| F-08 | The app font is IBM Plex Sans Thai (owner 2026-10-14), loaded by `next/font/google` (WOFF2, build-time). pdfmake needs TTF/OTF files. | Self-host IBM Plex Sans Thai TTF (OFL-1.1) under `frontend/public/fonts/`, fetched only when a PDF is built (DS-EP). |

## Variants (D)

| Variant | Used by | Settings column | Footer summary | Design |
|---|---|---|---|---|
| **V1 Document** | 15 transaction documents (one saved document) | COLUMNS (line columns), INCLUDE (document blocks), PAPER | "{n} items · {c} columns · {p} page(s) · A4 portrait" | 339, 345–350 |
| **V2 Report** | outstanding and stock / account report pages | COLUMNS, ROWS (radio), INCLUDE (report blocks), PAPER | "{memos} memos · {lines} stone lines · {c} columns · {p} pages · A4 portrait" (report-specific nouns) | 341, 343, 351–358 |
| **V3 Fixed** | Daybook Report · Detail; setup record prints (A, Q-EP-15) | **none** | "Prints as shown · A4 portrait · {p} page(s)" | 344, 359–361 |

The per-page mapping is in [inventory.md](inventory.md).

## Modal anatomy (D 337–344; 2× images → CSS px at 1920 × 1080)

| Region | V1 / V2 | V3 |
|---|---|---|
| Overlay | `rgba(28,37,46,0.35)` estimate (grey `#AEB2B4` in the export over white) | same |
| Dialog | width **min(1480 px, 100vw − 64 px)**, height **calc(100vh − 88 px)** (44 px top/bottom at 1080), radius 12, white, no visible shadow in the image (A: existing dialog shadow) | width **min(900 px, 100vw − 64 px)**, same height rule |
| Header | 70 px high, padding 24 px, title "Export / Print · {Document type} {Doc No.}" (V1), "Export / Print · {Report title}" (V2), "Export / Print · Daybook Report · Detail" (V3). Semibold, `text-gms-heading` (D ≈ 18 px; the owner type scale caps dialog headings at 16 px). 1 px bottom border `#E3E6EA`. No close X in the design; Cancel and Esc close (A: add no X, Q-EP-19). | same |
| Settings column | **360 px** fixed, padding 24 (D 337 redline), 1 px right border, scrolls on its own. Sections separated by 24 px: COLUMNS, (ROWS), INCLUDE, PAPER. | absent |
| Preview toolbar | 48 px, padding 12 / 24 (D 338 redline "12"), background `#F8F9FA`, bottom border. Left: "Preview ·" grey + "PDF · A4 portrait" teal `#0E5E63`. Right: "1 sample row · the PDF has **4** rows on **1** page" grey with numbers `#1C252E` (V1/V2); "3 selected documents · 9 lines · 1 page" (V3). | same |
| Preview canvas | background `#F6F7F8`, padding 24 (D 337), page centred with 1 px `#E3E6EA` border; page scaled to fit (portrait fits the height, landscape fits the width; D: A4 portrait ≈ 532 × 751 px, landscape ≈ 1039 × 735 px at 1920 × 1080). Scrolls if the window is short. | same |
| Footer | 72 px, padding 24, top border. Left summary `text-gms-body` `#6B7480`. Right: **Cancel** (outline, 36 px) and primary teal **Print / Save as PDF** (36 px, `#0E5E63`). | Left "Prints as shown · A4 portrait · 1 page" |

### Settings column parts (D 339, 341)

- **COLUMNS** label (12 px, semibold, uppercase, `#1C252E`) + counter "11 of 13" (teal). Box: `#F6F7F8` fill, 1 px `#E3E6EA`, radius 8, padding 12, **two-column grid** of checkboxes (row ≈ 28 px; checkbox 18 px teal when checked; label 14 px). Below the box: text buttons **Select all** · **Reset** (teal, 14 px).
- **ROWS** (V2 only): radio group, each option = title (14 px) + grey description (14 px `#6B7480`): "All {memos} that match" — "{12 memos · 27 stone lines} · current filters"; "This table page only" — "{5 memos · 11 stone lines} on the page you're viewing". Added (A, existing behaviour, Q-EP-04): **"Selected rows only"** — "{k} rows you ticked", shown only when the page has a selection, and then the default.
- **INCLUDE**: checkbox + title (14 px) + grey description; options per variant (below).
- **PAPER**: two segmented controls, each two equal halves, 36 px: **A4 | Letter**, **Portrait | Landscape**. Selected half: `#E6F1F1` fill, semibold `#1C252E`; other: white, `#6B7480`. Container 1 px `#E3E6EA`, radius 8, padding 2.

## Settings model (O/D; defaults A unless marked D)

### V1 Document columns

Line columns per document family. Order = print order. "Unit" checked = separate Unit column and plain price; unchecked = the unit is appended to the price ("45,000.00 /cts", D 339 shows Unit off with "/cts").

| Family | Pages | Columns (default **on** in bold) |
|---|---|---|
| T1 Priced stone lines | Quotation, Reserve, Memo Out, Memo Out Return, Memo Receive, Memo Return, Purchase Order, Purchase, Sale | **No.**, **Lot no.**, **Photo**, **Stone**, **Stone details**, **Certificate**, Stone code, **Pcs.**, **Cts.**, **Price / Unit**, Unit, **Disc.**, **Amount** (D 339: 11 of 13) |
| T2 Cost lines | Load to Stock | **No.**, **Lot no.**, **Photo**, **Stone**, **Stone details**, **Certificate**, Stone code, **Location**, **Pcs.**, **Cts.**, **Cost / Unit**, Unit, **Amount** |
| T3 Stock movement | Stock Adjustment, Stock Transfer Location, Merge/Split | **No.**, **Lot no.**, Photo, **Stone**, **Stone details**, Stone code, **Location** (Transfer: **From**, **To**; Merge/Split: **Side** = Source / Result), **Pcs.**, **Cts.**, Remark |
| T4 Settlement | Payable, Receivable | **No.**, **Doc No.**, **Doc date**, Due date, Ref., **Currency**, Doc amount, **Outstanding**, **Paid**, Rate, **Amount** (company currency) |

Exact field mapping per page is fixed during FE-EP-006 from each page's line type; a column whose data a type lacks is not offered (A, Q-EP-05).

### V1 Document INCLUDE

| Option | Description (grey) | Families | Default |
|---|---|---|---|
| Summary and Grand total | Gross amount, discount, subtotal, VAT and Grand total | T1, T2, T4 | on (D) |
| Amount in words | Under the Grand total | T1, T2, T4 | on (D) |
| Note and terms | Note of this {document} and the terms & conditions | all | on (D) |
| Payment details | Bank and account to pay into | T1 customer documents, T4 Receivable | on (D) when Company Profile "show bank details on invoice" is on and bank details are not empty; otherwise unchecked and disabled with "No bank details in Company Profile" |
| Signature lines | Prepared by, Approved by, Accepted by customer | all | on (D) |

### V2 Report settings

| Report | Columns (all on by default, D 341 "16 of 16" for Purchase Outstanding) | ROWS | INCLUDE |
|---|---|---|---|
| Purchase Outstanding, Memo Outstanding – Vendor, Memo Outstanding – Customer | Memo / Stone, Stone details, Lot and location, Remark, Memo Pcs, Memo Cts, Return Pcs, Return Cts, Purchase Pcs, Purchase Cts, Sale Pcs, Sale Cts, Balance Pcs, Balance Cts, Price, Open value (Customer report uses its own movement names) | All memos that match · This table page only · Selected rows only | Summary cards; Memo subtotals; Grand total; Filters used (D) |
| O/S Payable, O/S Receivable, Stock Card (list, detail), Stock Value (list, detail), Aging Stock | the page's table columns; default = the columns visible in the page's Customize view | All rows that match · This table page only · Selected rows only (list pages) | Summary (when the page shows totals); Group subtotals (when grouped); Grand total; Filters used |

"Memo / Stone" (the group key + stone name) is always printed and cannot be unchecked (A — the table needs an identity column; Q-EP-05). Stone details / Lot and location / Remark are sub-lines of the Memo / Stone cell in the PDF (D 351), not separate columns; their checkboxes show/hide those sub-lines.

### Paper

A4 (595.28 × 841.89 pt) or US Letter (612 × 792 pt); Portrait (default) or Landscape. Default **A4 Portrait** for all (D); Purchase Outstanding with ≥ 14 numeric columns still defaults to portrait (D 341).

### Persistence (proposal, Q-EP-03)

COLUMNS, INCLUDE, PAPER are remembered **per user per print target** (e.g. `quotation`, `purchase-outstanding`, `daybook`) in `localStorage` key `gms.export-print.v1.<userId>.<target>`, read in try/catch; a corrupt / unknown value falls back to defaults; unknown column keys are dropped. ROWS is **not** remembered (each open uses the rule above). **Reset** restores the design defaults for that target; **Select all** ticks every offered column. The Excel export uses the same remembered COLUMNS.

## PDF layout rules (D 345–361)

Common: margins **24 pt** all sides (D 351 at 1×); font IBM Plex Sans Thai (Regular / Medium / SemiBold); body 8 pt `#1C252E`, secondary 7 pt `#6B7480`; numbers right-aligned with Decimal Setup places; dates `dd/mm/yyyy` Asia/Bangkok; printed time `dd/mm/yyyy HH:mm`. Footer on every page: declaration text (7 pt grey, left, from Document Setup — "set in Setup") and **"Page x of y"** (right). Table header fill dark teal `#02474E` (D estimate) white 7.5 pt semibold, repeated on every page; row dividers 0.5 pt `#E3E6EA`; total band `#EEF5F5`.

### Document (V1)

1. **Full header (page 1)**: logo box 68 × 68 pt (logo image contained, else "[Logo]" omitted — A: no box when no logo); company name 11 pt semibold; address line 1; address line 2 · district/city · country; Tel · email; Tax ID · branch (F-06). Right: document title 20 pt semibold ("Quotation", "Reserve", …); "No. {docNo}"; **Code 128 barcode** of the doc no. (≈ 120 × 18 pt, no human text under it); meta pairs (label grey / value right): Date, Valid until (Quotation due date; other types their due date label), Payment term, Sales. 0.5 pt divider.
2. **Party block**: "{PARTY LABEL}" (Quotation: "QUOTATION TO"; other customer documents "CUSTOMER"; vendor documents "VENDOR" — A, Q-EP-08; the Reserve sample 350 still says "QUOTATION TO", treated as a design copy error), name semibold, address, "Attn: contact · phone / email"; "SHIP TO" name + address (types with a ship-to); right pairs Currency, Customer ref. (`ref`), Delivery.
3. **Line table** with the chosen columns. Photo cell 36 × 36 pt rounded image (first photo of the line), "Photo" placeholder when none. Stone cell: stone name (8 pt medium), details line (shape size · colour · quality · clarity), "Cer. {type} {no}" grey (Certificate column on). Discount "5%" or amount; "–" when none.
4. **Total row**: "Total {n} items" · Σ pcs · Σ cts · Σ amount (band `#EEF5F5`).
5. **Lower blocks** (last page only): left — Note (document note), Terms & conditions (Q-EP-07), **Payment details** box (Company Profile bank details); right — summary pairs Gross amount, Discount (negative), Subtotal, Bill discount n%, Service charges / Labor (when present), VAT n%; **Grand total band** `#1C252E` fill, white, 12 pt semibold "{amount} {currency}" (D PDF pages; the modal preview sample 339 shows teal — the PDF images win, Q-EP-20); amount in words under it (7 pt grey, in parentheses).
6. **Signature lines** (three columns on page width, 0.75 pt line, label 8 pt, "Date ____/____/____" grey; third column "Signature & stamp · Date"): T1 customer docs "Prepared by / Approved by / Accepted by customer"; T1/T2 vendor docs "Prepared by / Approved by / Acknowledged by vendor"; T3 "Prepared by / Approved by"; T4 "Prepared by / Approved by / Received by". Placed at the bottom of the last page (D 346 leaves space above them).
7. **Paging**: rows never split across pages. When the table continues, page n ends with **"Carried forward to page n+1"** row (Σ pcs, Σ cts, Σ amount so far) and page n+1 starts with the **compact header** (logo 40 pt, company name + address line 1 inline, address line 2; right "No. {docNo}" + barcode; D 348), repeated table header, then **"Brought forward from page n"** row. The lower blocks and signatures move to a new page when they don't fit after the last row (they are kept together).
8. Landscape (349): same blocks; the table widens (Stone column takes the extra width); the lower right summary aligns to the right margin. The header divider and the footer rule span the full content width (349 shows them short — design defect, A).

### Report (V2)

1. **Page 1 title block**: "{COMPANY NAME} · REPORT" 7 pt caps grey; report title 16 pt semibold; subtitle ("Stone detail · each memo with the stones still on memo"); right pairs As of, Printed "{dd/mm/yyyy HH:mm} · {user name}", Filters (when **Filters used** is on) — D 351.
2. **Summary cards** (when on): 4 cards in one row (D 351): Bills not yet purchased (count, "8 overdue · 27 stone lines"), Weight, Pieces, Open value by currency (teal-tint card, one line per currency). Card source = the page's existing summary (no new numbers).
3. **Table**: two-row header for paired columns (Memo / Return / Purchase / Sale / Balance each "Pcs Cts"); the **Balance** columns carry a lavender band (header `#DED2F0`, body `#F5F2FB`, header text `#1C252E` — 356/357 show white text on lavender, low contrast, A). **Group header row** per memo (`#E9ECEE`): memo no. (9 pt semibold), date, "Due dd/mm/yyyy", status text (red `#D92D20` "20d overdue"; grey "due today", "in 4d"), party (semibold), "{n} stones · {currency}". Stone rows: name + certificate inline, details line, "code · lot · location" grey 6.5 pt, remark with a comment glyph. **Memo subtotal** row (when on): "Subtotal {memo} · {n} stones", sums, open value with currency.
4. **Continuation**: a group never starts in the last 15% of a page without at least one stone row (A); when a memo's stones continue on the next page, the page ends with the right-aligned note **"{memo} continues on page n · subtotal there"** (D 352) and the next page repeats the **group header row with "(continued)"** (D 353). Pages 2+ use a **compact title line**: "{Report title}" + "· stone detail (continued)" + right "As of {date} · {sort}" (D 353), then the repeated table header.
5. **Grand total** row (when on): "Grand total · {12 memos} · {27 stone lines}", all sums, open value **one line per currency** (D 354).
6. Footer: report declaration (Q-EP-09; the sample text says "this quotation" — copy error) and "Page x of y".

### Daybook Report · Detail (V3, D 344, 359)

1. Header: company name caps 8 pt grey; "Daybook Report · Detail" 16 pt; period "01/10/2026 – 31/10/2026" + "· {party filter} · {sort}" grey; right pairs Printed (date), By (user), Page ("1 of 1").
2. Per selected document (in the Daybook sort order): **document band** `#E9ECEE` radius 3: doc no. semibold, doc date, party, status dot + label (ADR-0050 colours; "Awaiting"), "by {user} · HH:mm" (created-by and time, R-EP-5). Line table (header plain grey 7 pt): Stone ("Blue Sapphire · Cushion 7.0 × 7.0 mm · AA"), Lot (grey), Pcs, Cts, Price / Unit ("38,000.00 /ct"), Amount. **Subtotal** row: Σ pcs, Σ cts, Σ amount. Documents without prices (Merge/Split, Stock Transfer, Stock Adjustment) omit Price / Unit and Amount.
3. **Total** row: "Total · {3} documents · {Awaiting 3}" (status breakdown), Σ pcs, Σ ct, Σ amount + currency. With several currencies: one amount line per currency (A, Q-EP-12).
4. **Printed by / Checked by** signature lines at the bottom of the last page.
5. Footer: "Daybook Report · Detail · {3} of {11} documents in {range} · amounts in {currency}" and "Page x of y".
6. Paging: a document's band + table header repeat on the next page with "(continued)"; its subtotal stays on the page with its last line.

## Behaviour

| ID | Rule |
|---|---|
| S-01 Open | Every Print button opens the modal instead of `window.print()`. The page keeps its existing Print label / tooltip ("Print selected rows", "Print current page" become the modal's default ROWS choice). |
| S-02 Lazy load | Opening the modal shows the settings at once; the preview area shows a skeleton "Preparing preview…" while pdfmake, the fonts, the print data (R-EP-2…5) and images load. Libraries load only on first open (dynamic `import()`), never in a page's initial bundle. |
| S-03 Preview | The preview is an **HTML rendering of page 1** built from the same view-model as the PDF, showing **1 sample row** plus "… {n} more items in the file" (D 339, 341) and the blocks that page 1 would show. It updates immediately on every settings change. Paper size / orientation change the preview page box. |
| S-04 Page count | The toolbar and footer show the exact page count from a **debounced (400 ms) pdfmake layout run** of the real document definition with images replaced by same-size placeholders. While it runs, the counts show "…" (`aria-busy`). |
| S-05 Print / Save as PDF | Builds the PDF (pdfmake `getBlob`), loads it into a hidden same-origin iframe through an object URL and calls the iframe's `print()`; the browser print dialog offers the printer and "Save as PDF". The modal stays open until the print dialog returns, then closes and focus returns to the Print button. If iframe printing fails or the browser blocks it, the PDF opens in a new tab; if that is blocked, a toast offers **Download PDF** (`{docNo}.pdf` / `{report}-{yyyymmdd}.pdf`). Object URLs are revoked after use (60 s timer). |
| S-06 Rows (V2) | "Selected rows only" (default when ≥ 1 selected) prints the ticked rows; "This table page only" prints the loaded page; "All … that match" fetches every matching row through R-EP-4 up to the cap (S-10). The descriptions show live counts from the page (selected / page) and from the report total (all). |
| S-07 Validation | Zero columns checked → primary disabled, message under COLUMNS "Choose at least one column". Nothing to print (0 rows) → primary disabled, "Nothing to print". |
| S-08 Permissions | Print button and modal: the leaf's **PRINT** grant (server re-checks on data reads where SA adds them). Excel: **EXCEL** grant. Without the grant the button is hidden (reports, existing rule) or disabled with tooltip (document headers — A, matches today's disabled state). |
| S-09 Document availability | V1 Print is enabled for a **saved** document in view mode (any status; a non-approved status prints its name under the doc no. in grey, e.g. "Draft" — A, Q-EP-10). Disabled while editing ("Save the document before printing"), for an unsaved new document, and for a deleted (read-only soft-deleted) document (as Merge/Split today). |
| S-10 Caps | PDF: at most **1,000 table rows** (lines) and **300 photos** per file; Excel: at most **5,000 rows**. Daybook: ≤ 100 documents (unchanged) and ≤ 2,000 lines. Over a cap: the option is disabled with "Too many rows ({n}). Narrow the filters to {cap} or fewer." (Q-EP-11). |
| S-11 Excel | The Excel icon downloads an `.xlsx` **directly** (no modal) with the remembered COLUMNS of that target and the same row rule as S-06 default (selected rows if any, else all that match up to the Excel cap; documents: the whole document). Button spinner while building; toast "Exported {n} rows" on success (A, Q-EP-02). |
| S-12 Cancel | Cancel / Esc closes the modal; during PDF generation it aborts pending fetches (AbortController) and discards the result. Settings already changed are remembered (S persistence). |
| S-13 Browser Ctrl+P | Not intercepted. After migration the page's own print views are removed, so Ctrl+P prints the screen as the browser renders it (existing `print:hidden` rules stay). |
| S-14 Daybook | The Daybook footer "Print report" opens V3 with the selected documents (≤ 100) in the list's sort; data via R-EP-5. "{3} of {11} documents" uses the list total. |
| S-15 Excel import | No page imports Excel today; read-excel-file is recorded for future imports only (Q-EP-14). |

## Thai text, numbers, barcode, photos, company data

- **Thai**: IBM Plex Sans Thai TTF embedded (subset by pdfmake/pdfkit automatically). Thai has no spaces; before layout every text node goes through `Intl.Segmenter("th", { granularity: "word" })` and gets U+200B at word boundaries so pdfmake can wrap (platform spec §8.7). Tone-mark placement and missing-glyph boxes are checked with fixture tests (testing.md UT-EP-03); if pdfkit shaping misplaces marks, the spike FE-EP-001 records it and the owner chooses a fallback font (Q-EP-13).
- **Numbers**: `useNumberFormat()` — weight places for Cts., price places for money and unit prices, integers for Pcs.; negatives with U+2212 minus as in the design ("−3,308.00"); "–" for empty. Excel cells are **numbers** with a matching number format (`#,##0.00`), never pre-formatted text.
- **Amount in words**: English (D). THB: "{words} baht and {words} satang"; other currencies: "{words} {currency name} and {cents}/100" (A, Q-EP-12).
- **Barcode**: Code 128-B of the doc no., built in-house as SVG (≈ 80 lines, no package — DEP-EP-04) and passed to pdfmake's `svg` node and to the HTML preview.
- **Photos**: first photo per line, fetched same-origin with credentials (4 at a time), drawn to a canvas at **96 × 96 px** and encoded JPEG q 0.8 (≈ 5 kB each) before handing to pdfmake; failed / missing → "Photo" placeholder. Logo: same pipeline at 160 px; WebP/SVG converted via canvas to PNG.
- **Company data** (R-EP-2): name, address lines, phone, email, tax ID (+ branch when a source exists, Q-EP-06), logo, bank details (+ show-on-invoice flag); declaration from Document Setup for the document's type.

## Keyboard and accessibility

- `role="dialog"`, `aria-modal="true"`, `aria-labelledby` = title; focus trap; initial focus on the first settings control (V1/V2) or the primary button (V3); Esc = Cancel (S-12); focus returns to the opener.
- COLUMNS / INCLUDE are `fieldset` + `legend`; the counter "11 of 13" is part of the legend text for screen readers; ROWS is a radio group; PAPER segmented controls are `role="radiogroup"` with arrow-key movement and `aria-checked`.
- Preview is `role="img"` with `aria-label="Preview of page 1 of {p}, {paper}"`; its inner text is `aria-hidden`. The footer summary and page counts are `aria-live="polite"`.
- Primary button has `aria-busy` while building; disabled states carry the reason in `aria-describedby`.
- Colour is never the only signal: overdue / due today words, status label beside the dot.

## Responsive

≥ 1024 px: two columns as designed. < 1024 px: full-screen dialog; the settings column stacks above the preview (preview width = dialog width − 48 px). The app is desktop-first; no phone layout is designed (A).

## States

| State | Behaviour |
|---|---|
| Loading | Preview skeleton + "Preparing preview…"; settings usable; primary disabled until the data and libraries are ready. |
| Counting pages | Counts show "…"; primary enabled (the final build recounts). |
| Building | Primary shows spinner + "Preparing PDF…", disabled; Cancel aborts. |
| Error | Inline in the preview area with **Try again** (see [error-handling](error-handling.md)); the settings stay. |
| Partial | Some photos failed → placeholders + a note in the toolbar "{k} photos couldn't be loaded". Daybook: documents that can no longer be read are left out with "{k} document(s) could not be printed" (restores daybook-filters S-11 with R-EP-5). |
| Over cap | S-10 message; option disabled. |
| Success | Print dialog opened → modal closes. Excel: toast. |

## Known design inconsistencies (D, kept out of the build)

1. 345 says "Page 1 of 2" on a complete 1-page document (346 says "Page 1 of 1").
2. 350 Reserve keeps the "QUOTATION TO" label (Q-EP-08).
3. Report pages (351–358) carry the quotation declaration text "this quotation…" (Q-EP-09); 355 / 351 show "(continued)" on page 1 of 1.
4. Grand total band is teal in the modal sample (339) and dark `#1C252E` in the PDF pages (Q-EP-20).
5. 356 / 357 Balance header text is white on lavender (contrast); spec uses dark text.
6. 349 header divider / footer rule do not span the landscape width.

## Out of scope

- Server-side PDF / Excel jobs, stored document versions, e-mailing PDFs (platform spec §8 storage) — not requested.
- Excel import screens (no consumer, S-15).
- Changing the pages' on-screen tables, filters or selection.
- Custom templates / logo placement editors.
