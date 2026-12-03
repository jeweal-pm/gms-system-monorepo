# UI specification: aging-stock

- Feature ID / revision: `aging-stock` / **1**
- Status: **pending-review** (draft for owner review; approval fields unset, see the [TODO](../../../task/todo/aging-stock.md))
- Owner request (2026-12-01, Thai, relayed in English by the parent): rename the report menu **Closing Stock** to **Aging Stock**. The page looks like the existing **Stock Card** list page (layout, filters / search, paging, table style). Columns: Stock ID, Load Date (วันที่ Load), Load No., Account, Stone Code, **Aging** (days the stock has been held; **over 365 days shows in red**), then a **Balance** group: Pcs (จำนวน), Weight (น้ำหนัก), Price (ราคา), Amount (มูลค่า). Rule: when the stock's location changes (Stock Transfer Location), the aging count **restarts from that day**.
- Source: two owner images saved in [source/](source/): A1 table design system (original 258, 2800 x 5762) and A2 the current app table look (original 257, 1011 x 574). **No page design and no Figma** for Aging Stock: the page layout is the shipped Stock Card list (C), not a drawing.
- Main flow: [diagram/aging-stock-flow.md](../../../diagram/aging-stock-flow.md)
- Review bundle: this file, [open-questions](open-questions.md) (Q-AG-01…14), [data-fetching](data-fetching.md), [testing](testing.md), the [flow](../../../diagram/aging-stock-flow.md) and the [SA handoff](../../../coordination/handoffs/aging-stock-sa.md). Central TODO: [`document/task/todo/aging-stock.md`](../../../task/todo/aging-stock.md).
- Inspection evidence (2026-12-01, branch `fix/30-11-26-ui`): both images viewed; code read: `frontend/src/features/home/{navigation.ts,home-dashboard.tsx,nav-icons.tsx}`, `frontend/src/features/stock-card/**`, `frontend/src/features/stock-value/**` (file list), `frontend/src/features/trade-document/table-row.ts` (`headCase`, `TABLE_HEAD`), `frontend/src/app/globals.css` (tokens), `backend-api-auth/src/permission/catalog.ts` (group `closing-stock`), `backend-api-auth/src/trpc/auth-trpc.router.ts` (menu list), `backend-api-inventory/prisma/schema.prisma` (`stock`, `stock_transfer`, `stock_transfer_line`, `stock_movement`); docs: stock-card / stock-value UI bundles, [ADR-0056](../../../adr/0056-stock-card-report-in-inventory-service.md), [ADR-0057](../../../adr/0057-stock-value-report-in-inventory-service.md), [ADR-0060 transfer](../../../adr/0060-stock-transfer-location-document.md), [ADR-0060 merge/split](../../../adr/0060-merge-split-own-stock.md).

## Evidence tags

- **DS**: written on the A1 table design system sheet.
- **C**: existing code or approved spec (the reused Stock Card / Stock Value pattern).
- **O**: owner text.
- **A**: assumption or recommended default. A behaviour-changing **A** is a question in [open-questions.md](open-questions.md).

No pixel measurement was taken: there is no Aging Stock drawing, so sizes come from A1 (DS) and the shipped Stock Card list (C).

## Facts that shape the design (C)

| ID | Fact | Consequence |
|---|---|---|
| F-01 | Closing Stock today is **one sidebar link** (`navigation.ts`, slug `closing-stock`, icon `ClosingStockIcon`, shown when the user has `closing-stock-primary` **or** `closing-stock-consignment`) and opens the placeholder `/modules/closing-stock`. The auth catalog has group `closing-stock` with leaves `closing-stock-primary` "Primary Stock" and `closing-stock-consignment` "Consignment Stock"; `auth-trpc.router.ts` lists them as "Closing Stock (Primary Stock)" / "(Consignment Stock)". Home's Report card shows it as its own block (`home-dashboard.tsx` comment, `test/home/home-cards.test.ts`). | Rename needs a frontend menu change **and** an auth catalog / grant change (**requires-sa**, Q-AG-01). |
| F-02 | **Every Stock Transfer Location creates a new Stock ID** (ADR-0060 transfer D3), partial or whole. The new `stock` row copies `ref_doc_date` / `ref_doc_no` / `load_id` / `vendor_*` and records `transferred_from_uuid`; the transfer has `doc_date` and `applied_at`. | "Load Date" can stay the original load date (`ref_doc_date`) while the aging start is the transfer date of the row's own creation. The restart rule is data the server already has (no new column needed if SA agrees). |
| F-03 | **Merge/Split also creates new Stock IDs** and inherits `ref_doc_date` (oldest source for Merge, ADR-0060 merge/split D6); its result rows may have an edited location. | The owner rule names only location change. Merge/Split behaviour is Q-AG-04. |
| F-04 | Stock Card BALANCE = `on_hand + reserved` (ADR-0056, SQ-SC-04); Stock Value price = `stock.sale_price` > 0 ("Price list"), else the Last sale of the stone (ADR-0057). | Balance and Price reuse those rules per Stock ID (Q-AG-05/06). |
| F-05 | ADR-0056 D12 mentions a possible monthly closing-balance table "in the later Closing Stock module". | That module is now Aging Stock; SA should state whether the remark still applies. |
| F-06 | Danger red token `--color-gms-danger: #df1016` (`globals.css` line 39, class `text-gms-danger`, used by Stock Value's negative Profit/Loss). The purple group trio already exists: `--color-gms-group-purple-head #ddceee`, `-sub #ebe1f5`, `-cell #f6f2fb`, `-hover #ddd7e4`, `-active #e6e7f0`. | **No new token.** Aging > 365 uses `text-gms-danger` (#DF1016); `#E5484D` is not a project token and is not used. |

## Page structure and layout

Route (**A**, Q-AG-01): `/report/aging-stock` (Aging Stock is a direct Report link, not under Stock Movement). Opens in an app-shell tab titled "Aging Stock" (C, ADR-0037). Breadcrumb: Home › Report › Aging Stock (**A**; Stock Card uses Home › Stock Movement › Stock Card). Filters live in the URL search parameters (C). **List page only**: no detail page, no row navigation in revision 1 (Q-AG-09).

```
[ Breadcrumb  Home › Report › Aging Stock                                                               ]
[ Aging Stock  (title)                                                                                   ]
[ white card                                                                                             ]
[  [Search stock ID, stone code, load no. or account] [All locations v] [Load date Start -> Due]   [cols][print][xls][refresh]
[  [ ] # Stock ID  Load date  Load no.  Account  Stone code  Aging ^v | Balance (purple): Pcs  Weight  Price  Amount ]
[  rows 56 px ...                                                                                         ]
[  Showing 1-25 out of N items                                          [25 / page v] [<] 1 2 3 ... [>]   ]
```

| Region | Value | Evidence |
|---|---|---|
| Content card, title, toolbar, pager | Exactly the Stock Card list page (white card radius 12 / padding 24, title 24 / 32 medium, search 360 x 36, location select, date range, right-aligned tool icons, pager "Showing a-b out of n items" with 10 / 25 / 50, default 25) | C (`stock-card-list-page.tsx`, `parts.tsx`) |
| Table frame | `overflow-x-auto rounded-gms-md border`, `min-w-[1100px]`, `whitespace-nowrap` (tables never wrap; the table scrolls sideways inside the card) | C (`stock-card-table.tsx`), A2 |
| Header | Two tiers **36 + 32 = 68 px**: non-group columns span both tiers on the neutral head `#E9EDED` (`TABLE_HEAD`); the **Balance** group header uses `gms-group-purple-head` `#DDCEEE` (30 %), its sub-headers `gms-group-purple-sub` `#EBE1F5` (18 %) | DS (A1 §2, §4), C |
| Header text | **Sentence case through `headCase()`**: "Stock ID", "Load date", "Load no.", "Account", "Stone code", "Aging", "Balance", "Pcs", "Weight", "Price", "Amount" (`ID` stays in capitals by `HEAD_KEEP`) | O (owner screenshot A2), C (`table-row.ts`) |
| Body row | **56 px** (`h-14`), padding 8 / 8, line 1 14 px, optional line 2 12 px secondary; grows to 77 px only if a third line appears (none planned) | DS (A1 §4) |
| Balance cells | background `gms-group-purple-cell` `#F6F2FB` (8 %); numbers right-aligned, tabular | DS (A1 §2 "ม่วง · คงเหลือ / ผลลัพธ์ → Balance"), C |

### Column widths (A, at 1920 px; the table fills the card, about 1588 px)

checkbox 56, `#` 32, Stock ID 120, Load date 112, Load no. 140, Account about 260 (takes the rest), Stone code 220, Aging 96, Balance group 4 x about 110 (Pcs 80, Weight 110, Price 140, Amount 150).

## Component inventory

| ID | Component | Existing implementation (reuse) | Notes |
|---|---|---|---|
| C-01 | Page shell, tab, breadcrumbs | `TabPage` in a new route (as `app/(app)/report/stock-movement/stock-card/page.tsx`) | Suspense fallback "Loading…" |
| C-02 | Search box | `SearchBox` of `stock-card/components/parts.tsx` (300 ms debounce, `SEARCH_MAX` 100) | placeholder "Search stock ID, stone code, load no. or account" (Q-AG-08) |
| C-03 | Location select | `LocationSelect` (stock-card parts), options from the report's `options` call | single select, "All locations" |
| C-04 | Date range | `DateRange` + `rangeProblem` (stock-card) | filters on **Load date** (Q-AG-07); label/placeholder "Start" -> "Due" as Stock Card |
| C-05 | Tool icons | `ToolIcons` (stock-card parts): columns, print (PRINT grant), Excel disabled "Excel export isn't available yet", refresh | Q-AG-11 |
| C-06 | Table | New `aging-stock-table.tsx` on the picker table kit (`trade-document/picker-ui.tsx`: `pickerHead`, `pickerCell`, `pickerRowClass`, `pickerCheckbox`, purple tone, `pickerGroupHover.purple`) plus `SortTh` / `PlainTh` of stock-card parts | columns below |
| C-07 | Price cell | `value-cells.tsx` of Stock Value (number + source caption "Price list" / "Last sale"; "—" when none) | per Stock ID, Q-AG-06 |
| C-08 | Aging cell | New small cell: plain integer of days (no unit suffix; the header says "Aging"), accessible name "<n> days" | red when > 365, see below |
| C-09 | Pager, empty, error, skeleton | `Pager`, `EmptyCard`, `ErrorBanner`, `TableSkeleton` (stock-card parts) | texts below |
| C-10 | Print view | Pattern of `stock-card/components/print-view.tsx` | selected rows else current page |
| C-11 | View panel | Pattern of `stock-card/components/view-panel.tsx` (localStorage `gms.aging-stock.view.v1`) | toggles Load no., Account, stone detail line (Q-AG-12) |

Generalising Stock Card parts (texts that say "Stock Card", `aria-label`s) follows the FE-SV-004 precedent: **no behaviour change to Stock Card or Stock Value**, their suites must pass unchanged.

### Table columns

| Column (heading) | Cell | Align | Sort key | Evidence |
|---|---|---|---|---|
| (checkbox) | 20 px `pickerCheckbox`; header checkbox selects the current page | center | — | DS (A1 §1, §4 header has a checkbox) |
| `#` | row number across pages `(page-1) x pageSize + n`, secondary | right | — | C |
| Stock ID | `stockId` (`YY####`), medium weight | left | `stockId` | O |
| Load date | **the aging start date** `agingStartDate`, `dd/MM/yyyy` (Asia/Bangkok; `formatDate`): the original Load date for stock that never moved; after a location change the transfer's document date with a 12 px secondary caption "Location change" under it (owner 2026-12-01, Q-AG-03) | left | `aging` (direction reversed) | O, F-02 |
| Load no. | `ref_doc_no` (the Load to Stock number); **link to the Load document** `/inventory/load-to-stock/[loadId]` (owner 2026-12-01, Q-AG-10); plain text without the Load to Stock VIEW grant | left | `loadNo` | O |
| Account | vendor name of the stock (`vendor_name_snapshot`); "—" if empty | left | `account` | O, A (Q-AG-05) |
| Stone code | line 1 stone code (medium); line 2 12 px secondary spec line `stone · shape size · color · clarity · cutting · quality` (`specLine`, togglable) | left | `stoneCode` | O, C |
| Aging | integer **days since the aging start date** (see rule), thousands separator; **> 365 → `text-gms-danger` (#DF1016) and medium weight**; 365 and below: default text colour. Tooltip / `title`: "Loaded dd/MM/yyyy" (the original Load date, since the Load date column shows the aging start, Q-AG-03) | right | `aging` | O, A (Q-AG-02) |
| Balance › Pcs | integer `formatPcs` | right | `balancePcs` | O |
| Balance › Weight | `formatWeight(value, weightPlaces)` (Decimal Setup), medium weight | right | `balanceWeightCt` | O, C |
| Balance › Price | unit price, `formatMoney(pricePlaces)`, caption line "Price list" / "Last sale" + unit "/ct" or "/pc"; "—" with accessible name "No price" | right | — | O, C (Stock Value) |
| Balance › Amount | `amount` from the server (Balance quantity x price by unit), `formatMoney`; "—" when no price. **The UI does no money arithmetic.** | right | `amount` | O, C |

Default sort (**A**, Q-AG-02): **Aging descending** (oldest first), then Stock ID ascending; server-side.

### Aging rule (UI meaning; SA confirms the data)

- **Aging start date** = the later of the stock's **Load date** and the date of the **last location change** of that stock (the Stock Transfer Location that created this Stock ID, F-02; chains of transfers use the latest one).
- **Aging (days)** = today (Asia/Bangkok calendar date) − aging start date, in whole days; the start day itself is **0** (Q-AG-02). Counted at request time by the server; nothing is stored or cached on the client.
- "Location change" date = the transfer's **document date** (`stock_transfer.doc_date`) (Q-AG-03 alternative: approval / apply date).
- Red threshold: **strictly greater than 365** days (366 and up). 365 is not red.
- Colour is not the only signal: the cell's accessible name reads "<n> days, over one year" when red (WCAG 1.4.1).

### Row and cell states (A1)

| State | Look | Evidence |
|---|---|---|
| Default | white; Balance cells `#F6F2FB` | DS |
| Hover | non-group cells `#F6FAFA`; Balance cells `gms-group-purple-hover` `#DDD7E4` | DS (A1 §1), C |
| Active | not used (no row click target in rev 1, Q-AG-09) | — |
| Checkbox active | row `#E5F3F2`, Balance cells `gms-group-purple-active` `#E6E7F0`, checkbox filled `gms-primary-strong` | DS, C (Stock Value) |
| Focus | `focusRing` on checkbox, sortable headers, tool icons | C |

## Behaviour

| Trigger | Result |
|---|---|
| Sidebar Report › Aging Stock / Home Report card | List loads with URL filters |
| Search (300 ms), location, date range, sort header, page size, page | URL updates, server reloads (page 1 except paging) |
| Tick rows / header checkbox | Checkbox-active look; selected rows are the print scope |
| Print | Browser print of selected rows, else the current page, with a header listing the filters and printed time |
| Excel | disabled with tooltip "Excel export isn't available yet" |
| Refresh | refetch, icon spins |
| Columns icon | view panel (Q-AG-12) |
| Row click | nothing in rev 1 (Q-AG-09) |

## States

| State | Behaviour |
|---|---|
| Access | VIEW on the `aging-stock` leaf (assumed, requires-sa). Without it: "You don't have access to Aging Stock". PRINT hides the print icon. |
| Loading | header visible, 8 skeleton rows |
| Empty | "No stock to show." / with filters "No stock matches these filters." + Clear filters |
| Error | banner "Couldn't load Aging Stock." + Retry (filters kept); 503 busy / timeout map to the Stock Card texts |
| Page out of range | clamp to the last page (`pageToClamp`, C) |
| Permission lost during use | FORBIDDEN → no-access text |

## Design system, conventions, forms, dependencies (template topics)

- **Design system**: no new token (F-06). Purple group trio, hover and active tokens, `text-gms-danger`, `TABLE_HEAD` already exist.
- **Conventions**: feature folder `frontend/src/features/aging-stock/` (`model.ts`, `types.ts`, `api.ts`, `view-prefs.ts`, `components/`), tests in `frontend/test/aging-stock/`, import (do not copy) Stock Card helpers.
- **Forms**: not applicable; the page has only filter controls (same as Stock Card).
- **Dependencies**: **no new package**. No change to `document/adr/tech-stack.md`.
- **Error handling**: mapped in States; codes follow the SA contract.
- **Responsive**: desktop as Stock Card; below about 1100 px the table scrolls sideways (no mobile design).
- **Capacity** (4 GB / 2 vCPU): server-side paging 10 / 25 / 50 (page <= 200), server-side search / sort / filter, no client-side full load, no client cache beyond TanStack Query's default for the current key.

## Traceability

TODO IDs FE-AG-001…011 in [the TODO](../../../task/todo/aging-stock.md); SA requests SA-AG-01…10 in [the SA handoff](../../../coordination/handoffs/aging-stock-sa.md).
