# UI specification: daybook-filters (shared Daybook redesign on every document page)

- Feature ID / revision: `daybook-filters` / **1**
- Status: **approved** — approved-revision: 1 · approved-by: owner · approved-at: 2026-12-04 · approval-evidence: owner chat 2026-12-04 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0065, all defaults Q-DB-01…10, Q-DBK-01…03 accepted)
- Owner request (Thai, 2026-12-04): "มีเปลี่ยนการวาง daybook และเพิ่มปุ่ม filter เข้ามา ใน Daybook และ Daybook มีการ select เพื่อเตรียมนำข้อมูลไป Print" — move the Daybook, add filter controls to it, and let the user select documents to print.
- Owner decisions (2026-12-04, chat, relayed by the parent — requirements, **not approval**): (1) scope = **every page with a Daybook**; party label follows the document, documents without a party may hide it; (2) Print report = one table of the selected documents, one row each: Doc No., Doc date, party, status, grand total with currency; browser print like the existing report print views; (3) status counts and toggles come from the **backend**, counts reflect period + party across all matching documents; SA designs the API in parallel; (4) **no Active / Deleted toggle**.
- Source: owner images copied to [source/](source/): `327.png` (Quotation page, 1920 × 1080, desktop), `328.png` (Figma "Results panel" frame export with redlines, 1282 × 605, shows the 40 px rail column), `329.png` (four Daybook states, 3568 × 1354 ≈ 2× export, four panels ≈ 421 × 460 pt each). No Figma URL, so all values are **pixel estimates (±2 px)**; fonts follow the existing app (IBM Plex Sans Thai Looped per the app shell), not proven by the images. Empty-state icon SVG supplied by the owner (48 px, stroke 2).
- Evidence tags: **O** owner text / decision · **D** read from the images · **C** existing code / approved spec / ADR · **A** assumption → [open-questions](open-questions.md).
- Main flow: [diagram/daybook-filters-flow.md](../../../diagram/daybook-filters-flow.md)
- Bundle: this file, [open-questions](open-questions.md), [data-fetching](data-fetching.md), [design-system](design-system.md), [conventions](conventions.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [dependencies](dependencies.md), [testing](testing.md). Central TODO: [`document/task/todo/daybook-filters.md`](../../../task/todo/daybook-filters.md). SA handoff: [coordination/handoffs/daybook-filters-sa.md](../../../coordination/handoffs/daybook-filters-sa.md).
- Inspection evidence (2026-12-04, branch `fix/04-12-26-ui` at 7b4d93e): `frontend/src/features/trade-document/document-api.tsx` (`DocumentDaybook`, `DaybookBody`, `daybookState`, `DAYBOOK_PAGE_SIZE = 50`, `daybookInput()` → `{ limit }` only), `trade-document/flow-status.ts` (`flowDot`, `daybookNote`, `APPROVAL_DOCUMENTS`), `quotation/components/rail/RightRail.tsx` (`RailButtons`, `RailPanelView`, subtitle "Chronological daybook of all system activities."), `quotation/components/ui.tsx` (`SidePanel`), the 16 consumer pages listed below, `components/ui/checkbox.tsx` (`CheckState` incl. `indeterminate`), `stock-card/components/print-view.tsx` (`PrintFrame`, `StockCardPrintView`), `os-payable/components/print-view.tsx`.

## Facts that shape the design (C)

| ID | Fact | Consequence |
|---|---|---|
| F-01 | `DocumentDaybook` is the one shared list body; every page passes a `DaybookState` built from its own infinite `<doc>.list` query (50 a page, cursor, newest first). | One shared component change; 16 call sites change only their query input and party options. |
| F-02 | The Active / Deleted toggle is **already gone** in code (comment in `document-api.tsx`: "owner 2026-11-06 … no Active / Deleted view"); stale "Active / Deleted (FE-SD-001)" comments remain in `RightRail.tsx` and several `api.ts` files. | Owner decision 4 is satisfied by keeping it absent; FE-DB-001 removes the stale comments and adds a regression test. |
| F-03 | The panel is an overlay in 12 places: `absolute top-4 right-16 bottom-4 z-30 w-[440px]` in `QuotationForm.tsx`, `MemoReceiveForm.tsx`, `PurchaseOrderForm.tsx`, `trade-document/document-form.tsx` (Reserve, Memo Return, Memo Out, Memo Out Return, Purchase, Sale), `LoadToStockPage.tsx`, `MergeSplitPage.tsx`, `StockTransferLocationPage.tsx`, `StockAdjustmentPage.tsx`; `fixed top-20 right-6 bottom-6 w-[440px]` in `PayablePage.tsx`, `ReceivablePage.tsx` (opened by a Daybook icon in the lines card header, no rail). | Placement change touches every page; done once through a shared layout part. |
| F-04 | All 15 types use the ADR-0050 status model (`DRAFT`, `PENDING_APPROVAL`, `REVISION_REQUESTED`, `APPROVED`, `REJECTED`; Quotation adds `CANCELLED`, already excluded from its Daybook, Q-QT-06). With approval OFF a Draft shows green (`flowDot`). | Same chip set on every page; chip grouping depends on the approval setting (S-04). |
| F-05 | List rows carry `id, docNo, docDate, status, review` and a party/summary name; no grand total / currency. | Print needs a new bounded backend read (requires-sa). |
| F-06 | `DocumentAccess` has no `print` flag; report pages gate Print by the leaf's PRINT action. | Add `print` to the access helper (FE-DB-002). |

## Pages in scope (O decision 1, C)

| # | Page (file) | Party shown in the list today | Party dropdown | Grand total in print | Current placement |
|---|---|---|---|---|---|
| 1 | Quotation (`quotation/components/QuotationForm.tsx`, `rail/RightRail.tsx`) | customer | **All customers** | yes | overlay |
| 2 | Reserve (`reserve/…ReservePage.tsx` via `document-form.tsx`) | customer | All customers | yes | overlay |
| 3 | Memo Receive (`memo-receive/…MemoReceiveForm.tsx`) | vendor | **All vendors** | yes | overlay |
| 4 | Memo Return (`memo-return/…MemoReturnPage.tsx` via `document-form.tsx`) | vendor | All vendors | yes | overlay |
| 5 | Memo Out (`memo-out/…MemoOutPage.tsx` via `document-form.tsx`) | customer | All customers | yes | overlay |
| 6 | Memo Out Return (`memo-out-return/…MemoOutReturnPage.tsx` via `document-form.tsx`) | customer | All customers | yes | overlay |
| 7 | Purchase Order (`purchase-order/…PurchaseOrderForm.tsx`) | vendor | All vendors | yes | overlay |
| 8 | Purchase (`purchase/…PurchasePage.tsx` via `document-form.tsx`) | vendor | All vendors | yes | overlay |
| 9 | Sale (`sale/…SalePage.tsx` via `document-form.tsx`) | customer | All customers | yes | overlay |
| 10 | Payable (`payable/…PayablePage.tsx`) | vendor | All vendors | yes (company currency) | fixed overlay |
| 11 | Receivable (`receivable/…ReceivablePage.tsx`) | customer | All customers | yes (company currency) | fixed overlay |
| 12 | Load to Stock (`load-to-stock/…LoadToStockPage.tsx`) | vendor | All vendors | yes (requires-sa: confirm the stored total) | overlay |
| 13 | Merge/Split (`merge-split/…MergeSplitPage.tsx`) | none ("Split · 1 → 3") | **hidden** | **no** (column omitted) | overlay |
| 14 | Stock Transfer Location (`stock-transfer-location/…StockTransferLocationPage.tsx`) | none (ref / item count) | **hidden** | **no** | overlay |
| 15 | Stock Adjustment (`stock-adjustment/…StockAdjustmentPage.tsx`) | none (location · rows) | **hidden** | **no** (A, [Q-DB-05](open-questions.md)) | overlay |

For pages 13–15 the second list line keeps today's summary text; the print "Party" column is replaced by that summary text ("Details").

## Placement (O, D `327.png`, `328.png`)

- The Daybook panel moves **inside the Item (lines) card**, to the right of the item content; the item content (photo column + table, or the table) **narrows** to the remaining width. The rail icon column (Daybook, Summary Value) sits at the far right of the card, **40 px wide**, icons stacked from the card's top padding (D 328 "40" redline).
- Card inner order, left → right: item content (flex 1, `min-w-0`) · 16 px gap · Daybook panel (**420 px**, D estimate) · 8 px gap · rail column (40 px).
- Panel height: top aligned with the card content top; stretches to the card's content height, **min 480 px, max `calc(100vh − 160px)`**, `position: sticky; top: 16px` inside the card's scroll context so it stays visible while the page scrolls (A, D shows it running past the table into the Document Note area). The list scrolls inside the panel; the selection footer sticks to the panel bottom.
- Summary Value uses the **same inline slot** (one panel at a time, same as today) (A, [Q-DB-01](open-questions.md)).
- Item editor dock (row editor): unchanged rule — opening a row editor hides the rail and the panel (today `editorIndex === null` / `!panelOpen` gates). Filters and selection survive (state lives above the panel).
- The table already scrolls horizontally inside its wrapper; with the panel open it simply shows less width. No column hides.
- **Breakpoint:** inline at viewport ≥ 1280 px (`xl`). Below 1280 px the panel keeps today's overlay (absolute, `max-w-[calc(100%-5rem)]`) so the table remains usable (A, [Q-DB-02](open-questions.md)).
- Payable / Receivable: replace the Daybook icon in the lines-card header with the same 40 px rail column (Daybook only, no Summary) at the card's right edge; the panel opens inline between the lines/payment area and the rail (C F-03, A).
- Removed: the overlay `fieldset`/`div` wrappers listed in F-03 (≥ xl), and the panel subtitle "Chronological daybook of all system activities." (D: no subtitle).

## Panel anatomy (D `329.png`)

| Region | Content and behaviour |
|---|---|
| Header | "Daybook" (18 px, semibold, `#1C252E`), round close button 32 px (`#F6F7F8` fill, X 16 px) right; padding 20 px; no subtitle; no bottom border (filters follow). Close = `onClose` (rail toggles off), focus returns to the rail Daybook button. |
| Filter row | Three dropdown buttons, 32 px high, 1 px `#E3E6EA` border, radius 8, 14 px text, chevron 16 px, gap 8 px: **Period** (≈ 96 px), **Party** (flex 1), **Sort** (≈ 88 px). Hidden party → period and sort only, left aligned. |
| Status legend | Toggle chips in one row, 13 px text, 8 px dot, gap 16 px: **Reject n** (red `#E5484D`), **Awaiting n** (orange `#F5A524`), **Approve n** (green `#22C55E`), **Draft n** (grey `#A9B1B9`). Count shown only when > 0 (D: "Draft" with no number). Off state: grey dot `#A9B1B9`, text `#A9B1B9` with `line-through` (D state 2). Bottom border 1 px `#E3E6EA`. |
| Select row | Checkbox 16 px + "Select all" (13 px, `#6B7480`) left; "{n} documents" / "1 document" right (13 px, `#6B7480`); n = backend total of the current filtered list. Bottom border 1 px. Hidden without PRINT grant (S-08). |
| List rows | ≈ 49 px: checkbox 16 px · status dot 8 px · two lines (Doc No. 14 px `#1C252E`; party / summary 12 px `#6B7480`, truncate) · date `dd/mm/yy` 12 px `#6B7480` right. Row padding 20 px horizontal. Hover `#F6F7F8`; selected `#E6F1F1`. The ADR-0050 Revise / Reject note stays as a third line in the current colors (C, [Q-DB-08](open-questions.md)). The old "#n" index is removed (D). |
| Load more | Unchanged button at the list end while `hasMore` (C) — see S-06. |
| Selection footer | Appears when ≥ 1 selected: "3 selected" (14 px semibold) left; "X Clear" text button; primary teal button (`#0E5E63`, white, radius 8, 36 px, printer icon 18 px) "Print report". Top border 1 px; sticky to panel bottom. |
| Empty | Centred owner SVG 48 px (`currentColor` = `#1C252E`) + "No results found." (14 px `#6B7480`), 16 px gap. |
| Loading / error | As today ("Loading…", red error text) inside the list region; filters stay visible. |

D state 4 shows the empty panel **without** the filter row; this spec keeps the filters visible whenever they can change the result, because otherwise the user cannot leave the empty state (A, [Q-DB-03](open-questions.md)). With no document of the type at all and default filters, the same empty state shows below the (still visible) filters.

## Behaviour

| ID | Rule |
|---|---|
| S-01 Period | Options: **This month** (default), Last month, Last 3 months (this month + 2 previous), This year, All time. On Doc date, Asia/Bangkok calendar. Frontend sends `docDateFrom`/`docDateTo` (ISO dates, inclusive) or none for All time. No custom range in rev 1 ([Q-DB-04](open-questions.md)). |
| S-02 Party | Single-select combobox with search: "All customers" / "All vendors" (default) + the page's existing customer / vendor options (already loaded by the header field); sends `partyId` or none. Hidden on pages 13–15. |
| S-03 Sort | **Newest** (default: Doc date desc, then doc no. desc) · **Oldest** (asc). Server-side. |
| S-04 Status chips | Chip → statuses: Reject = `REJECTED`; Awaiting = `PENDING_APPROVAL` + `REVISION_REQUESTED`; Approve = `APPROVED`; Draft = `DRAFT`. Counts from the backend `statusCounts` for the current period + party (ignoring the chip toggles). All chips on by default; click toggles; all off allowed (empty state). With the type's approval **OFF**: Draft merges into Approve (matches the green dot), the Draft chip is hidden, Reject / Awaiting show only when their count > 0 (legacy documents). Quotation `CANCELLED` stays excluded. |
| S-05 Filter state | Held per page instance above the panel (survives close/reopen, row-editor open, and opening another document of the same page); reset on reload / new tab. Any change refetches page 1 and **clears the selection**. |
| S-06 Paging | 50 per page, cursor, the existing **Load more** button (no auto infinite scroll). Load more keeps the selection; new rows arrive unselected. |
| S-07 Selection | Per filtered list. Row checkbox toggles one document; clicking the rest of the row still opens the document (link). **Select all** ticks every **loaded** row (not unloaded matches) up to the cap; header checkbox is checked when all loaded rows are selected, indeterminate when some, unchecked when none; clicking it in checked / indeterminate clears. **Cap 100** documents per print: further checkboxes disable with tooltip "Up to 100 documents per report"; Select all over 100 loaded rows ticks the first 100 and shows a toast with the same text. Clear empties the selection. |
| S-08 Print permission | Selection UI (checkboxes, Select all, footer) shows only with the type's **PRINT** grant ([Q-DB-06](open-questions.md)); server re-checks. |
| S-09 Print report | "Print report" fetches the selected ids (≤ 100) through the new print read (requires-sa), then opens the browser print dialog via the Stock Card / O/S Payable `PrintFrame` + print isolation. Button shows a spinner and is disabled while loading. Rows print in the current sort order. |
| S-10 Print layout | Title "{Menu} Daybook" (e.g. "Quotation Daybook"); scope line: period, party, statuses on, "{n} documents"; printed at (dd/mm/yyyy HH:mm). Table columns: # · Doc No. · Doc date (dd/mm/yyyy) · Customer / Vendor (pages 13–15: "Details") · Status (Draft / Pending approval / Revise / Approved / Rejected) · Grand total (right aligned, Decimal Setup price places) + currency code (pages 13–15 omit). No totals row ([Q-DB-07](open-questions.md)). A4 portrait; ~30 rows fit one page, longer reports continue with the header repeated. |
| S-11 Stale selection | If a selected document is gone or no longer readable when printing, it is left out and a toast says "{k} document(s) could not be printed." |
| S-12 Refresh | Existing invalidations of `<doc>.list` also refresh the counts (same query family). Selection of ids no longer in the list is dropped silently. |

## Keyboard and accessibility

- Panel: `<section aria-labelledby>` titled "Daybook"; Esc closes it when focus is inside the panel and no dropdown is open; focus returns to the rail button.
- Dropdowns: existing select/combobox parts (button + listbox, arrow keys, Enter, Esc, type-ahead in Party).
- Status chips: `role="group" aria-label="Status filter"`, each a `button` with `aria-pressed`, accessible name "Awaiting, 7 documents".
- Select all: native checkbox with `indeterminate` (existing `Checkbox` `CheckState`), label "Select all"; the count is `aria-live="polite"`.
- Rows: list of links; row checkbox is a separate focusable control labelled "Select {docNo}" placed before the link in tab order; Space toggles.
- Footer: `aria-live="polite"` "3 selected"; Clear and Print report are buttons.
- Status is never color-only: dot `title`/`aria-label` keeps the status name (existing `mark.label`).

## Out of scope

- Deleted documents in the Daybook (owner decision 4; ADR-0045 read-only deleted view stays reachable by URL).
- Excel export, custom date range, multi-party filter, server-side "select all matches".
- Any change to the document pages themselves beyond the panel slot.
