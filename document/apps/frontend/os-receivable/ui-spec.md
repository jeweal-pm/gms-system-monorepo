# UI specification: os-receivable (Account › Account Outstanding › O/S Receivable)

- Feature ID / revision: `os-receivable` / **1**
- Status: **approved** — approved-revision: UI 1 · approved-by: owner (chat) · approved-at: 2026-12-03 · approval-evidence: owner chat 2026-12-03: Q1 "approve แล้วเท่านั้น" (Balance counts approved receivables only) + "ใช้ค่าที่แนะนำทั้งหมด อนุมัติ" (all other Q-OR / SQ-OR defaults)
- Owner request (2026-12-03, Thai, translated by the parent): "Design roughly like this; write the ADR. Document = a **Sale that still has an amount to be received**. When the balance is 0 it is no longer shown. The user can open a row to see the Sale's details — **how many Receivables have been made against it** — like the other outstanding reports."
- Source: owner design `26.png` (session attachment), copied to [source/26.png](source/26.png); inspected 2026-12-03 with the image viewer. **1920 × 1080**, desktop, GMS sidebar + app-shell tabs, list state with 6 rows. No Figma, no expanded-row frame, no empty / loading / error frame. Values are pixel estimates (±2 px), not measurements.
- Evidence tags: **O** owner text · **D** read from `26.png` · **C** existing code / approved spec / ADR · **A** assumption, listed as a question in [open-questions](open-questions.md) (Q-OR-01…22, each with a recommended default).
- Main flow: [diagram/os-receivable-flow.md](../../../diagram/os-receivable-flow.md)
- Bundle: this file, [open-questions](open-questions.md), [data-fetching](data-fetching.md), [design-system](design-system.md), [conventions](conventions.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [dependencies](dependencies.md), [testing](testing.md), [flow](../../../diagram/os-receivable-flow.md). Central TODO: [`document/task/todo/os-receivable.md`](../../../task/todo/os-receivable.md).
- SA bundle (SA-owned, written in parallel): `document/apps/backend/inventory/os-receivable/` + a new ADR. This spec states what the UI needs; it does not define the contract.
- Inspection evidence (2026-12-03, branch `feat/03-12-26-os-receivable` from `origin/dev` 12b82ed): `26.png`; code `frontend/src/features/{memo-outstanding-vendor,purchase-outstanding,aging-stock,stock-card,receivable,settlement}/**`, `frontend/src/features/home/navigation.ts` (slug `os-receivable` → leaf `outstanding-receivable`, placeholder link), `frontend/src/features/trade-document/table-row.ts` (`headCase`), `backend-api-auth/src/permission/catalog.ts` (group `account-outstanding`, leaf `outstanding-receivable` with the default action set), `backend-api-inventory/prisma/schema.prisma` (`sale.received_amount`, `sale.receivable_reserved_amount`, `receivable_line`), `backend-api-inventory/src/modules/receivable/{amounts,read,routes}.ts`; docs memo-outstanding-vendor / -customer, purchase-outstanding, aging-stock, receivable UI bundles, [ADR-0062](../../../adr/0062-receivable-document.md), [ADR-0054](../../../adr/0054-sale-document.md), [ADR-0052](../../../adr/0052-load-to-stock-in-backend-api-inventory.md) D1 (Account Outstanding is an inventory module).

## Facts that shape the design (C)

| ID | Fact | Consequence |
|---|---|---|
| F-01 | Sidebar already has **Account › Account Outstanding › O/S Receivable** (`link("os-receivable", "O/S Receivable")`, no href → `/modules/os-receivable` placeholder). Catalog alias `os-receivable` → leaf **`outstanding-receivable`** "O/S Receivable" (all actions). | Only a `REAL_PAGE_HREFS` entry + route page are needed; **no catalog change**. |
| F-02 | Sale header keeps three money counters in the **sale currency**: `grand_total`, `received_amount` (APPROVED receivables), `receivable_reserved_amount` (PENDING_APPROVAL + REVISION_REQUESTED receivables). Draft / Rejected / deleted receivables hold nothing (ADR-0062 D4, `holdingOf`). | Amount / Received / Pending / Balance come straight from these counters — no new storage for the list (SA confirms). |
| F-03 | Receivable converts a foreign Sale with the **Sale's own rate** (`exchange_rate`, company units per sale unit): `toCompany(doc × rate, 2 dp half-up)`; a foreign Sale without a rate is `rate_missing` (ADR-0062, `amounts.ts`). | The report shows company currency with the same rule; Total row is in the company currency (Q-OR-09). |
| F-04 | `receivable_line` has `sale_id`, `received_amount` (company), `received_amount_doc` (sale currency), `remark`, indexed by `receivable_line_sale_idx` (`sale_id`). | The expanded row ("how many receivables") is one indexed read per page of Sales. |
| F-05 | Sale has `due_date` (always set), `doc_date`, `customer_*_snapshot`, `line_count`; `sale_line` has `stone_code`. Sale numbers come from Document Setup (`SL…`). | "N line(s) · stone code" and Due Date / overdue are available. |
| F-06 | Existing outstanding reports (Memo Outstanding From Vendor / Customer, Purchase Outstanding) **expand a document row to show its sub-rows** (▸/▾ toggle, "Show subtasks", items fetched per page, cached 30 s). The newer list reports (Stock Card, Aging Stock) use the white-card toolbar shown in `26.png` (search, select, Start → Due, column / print / Excel / refresh icons, pager). | O/S Receivable = **Aging Stock list frame + Memo Outstanding row expansion**, the expansion listing the Sale's receivables (O "like the other outstanding reports"). |
| F-07 | Owner QA 2026-11-30 (TC-26): table headings in **sentence case** via `headCase()`. `26.png` draws upper case. | Headings render sentence case ("Document", "Due date"); not a question (C). |

## Design inconsistencies (copied frame) → recommended behaviour

`26.png` is a copy of an O/S Payable frame with some words changed. Each item below is a question with a default.

| Topic | What `26.png` shows (D) | Recommended (default) | Q |
|---|---|---|---|
| Page title | "O/S Payable" (breadcrumb and tab say "O/S Receivable") | **"O/S Receivable"** | Q-OR-01 |
| Party filter | "All vendors" | **"All customers"** multi-select | Q-OR-02 |
| Search placeholder | "Search document, vendor, stone code" | **"Search sale no., customer, stone code"** | Q-OR-03 |
| Document number / caption | "IV2605017" + caption "Invoice", all rows the same number | **Sale number (`SL…`)** + caption **"Sale"**; numbers are sample data | Q-OR-04 |
| Amount / Received / Balance | 5,000.00 / "-" / 2,500.00 (Balance ≠ Amount − Received) | Balance = Amount − Received (approved); pending receivables shown under Received as "+ {x} pending" | Q-OR-05, Q-OR-06 |
| Total row | 277,300.00 / 0.00 / 216,630.00 (not the sum of the 6 rows) | Totals over the **whole filtered set** (server), company currency | Q-OR-10 |
| Pager | "Showing 1-12 out of 12" with pages 1 2 3 … 8 | Standard pager: pages = ceil(total / page size) | — (sample data) |
| Overdue days | rows 1 and 2 both "289 days overdue" with different due dates | Days computed per row (Asia/Bangkok) | — (sample data) |
| "in 4 days" colour | red-ish, like overdue; "in 11 days" grey | **amber `gms-warning-text` within 7 days** (Memo Outstanding convention), red only when overdue | Q-OR-08 |
| Expand control | none drawn | ▸/▾ toggle before `#` (as Memo Outstanding) + row click | Q-OR-12 |

## Purpose

Read-only report. One row per **approved Sale with a Balance above 0** (O). Shows what was sold (Amount), what has been received by approved Receivables (Received), what is still owed (Balance) and when it is due. Expanding a row lists every Receivable made against that Sale (O). A Sale whose Balance reaches 0 leaves the list (O).

## Route, menu and access

- Route **`/account/account-outstanding/receivable`** (A, Q-OR-17; mirrors `/memo/memo-outstanding/customer`). App-shell tab "O/S Receivable" (C, ADR-0037). Breadcrumb **Home › Account Outstanding › O/S Receivable** (D).
- Sidebar: `REAL_PAGE_HREFS["os-receivable"]` (shared `navigation.ts`, parent-serialized) so the existing link opens the page (C F-01). Home Account card follows the same href.
- Access: leaf **`outstanding-receivable`** — VIEW opens the page; PRINT enables Print; EXCEL shows the Excel button (disabled in rev 1, Q-OR-16). No VIEW → "You don't have access to O/S Receivable." (standard no-access card).
- Links inside the page respect their own leaves: the Sale number links to `/sale/sale/{id}` only with `sale` VIEW; a receivable number links to `/account/receivable/{id}` only with `receivable` VIEW; otherwise plain text (C, Aging Stock Q-AG-10 pattern).

## Page structure and layout (D, 1920 × 1080)

```
[ Home › Account Outstanding › O/S Receivable                                                          ]
[ O/S Receivable  (title 24/32 medium, y≈110)                                                          ]
[ white card x 260→1896, y 152→1056, radius 12, padding 24                                             ]
[  [Search sale no., customer, stone code] [Not settled (6) v] [All customers v] [Start -> Due]   [cols][print][xls][refresh] ]
[  [ ] # ▸ Document   Date   Customer               Due date        Amount   Received   Balance  Status ]
[  [ ] 1 ▸ SL2605017  08/01/26 Chanthaburi Ruby House 07/02/26     5,000.00   -        5,000.00 [Overdue] ]
[        Sale                 1 line · RU-RO-1500-011 289 days overdue                                  ]
[  …                                                                                                   ]
[  Total (grey row)                                    277,300.00   0.00   216,630.00                  ]
[  Showing 1-12 out of 12 items                                     [25 / page v] [<] 1 2 3 … 8 [>]   ]
```

| Region | Value (D unless marked) |
|---|---|
| Title | "O/S Receivable" (Q-OR-01), 24 px medium, y ≈ 96–126 |
| Card | x 260 → 1896 (1636 wide), y 152 → 1056, white, radius 12, padding 24 (C Stock Card) |
| Toolbar y 186–222 (36 px) | Search 284–644 (**360 × 36**, magnifier left); Status select 653–802 (≈150); Customer select 811–940 (≈130, grows with label); date range 949–1138 (calendar icon "Start" → arrow → calendar icon "Due"); right icons at x ≈ 1726 (columns), 1774 (print), 1810 (Excel, green), 1858 (refresh), divider between columns and print |
| Table header y 240–294 | ≈ 54–56 px, background `#E9EDED` (`TABLE_HEAD`, C), sort carets ⇅ on Document, Date, Customer, Due date, Amount, Received, Balance, Status |
| Body rows | **56 px** (y 294 → 350 …), two lines: 14 px primary (medium for Document / Customer), 12 px secondary; bottom border 1 px `gms-border` |
| Total row | y ≈ 631–671 (40 px), background grey (`#F4F6F8`-like, A: use the existing Stock Value total-row token), label "Total" in the Document column, bold sums right-aligned under Amount / Received / Balance |
| Footer y ≈ 1007 | "Showing **a-b** out of **n** items" left; right: page size "25 / page" (10 / 25 / 50), ‹ 1 2 3 … n › (C `Pager` from memo-outstanding-vendor) |

### Column widths at 1920 px (D, x positions; the table fills ≈ 1588 px)

checkbox 284–316 (32) · `#` + expand ≈ 40 (A: 24 px chevron added) · Document 356 (≈ 160) · Date 516 (≈ 128) · Customer 644 → ≈ 1100 (flex, takes the rest) · Due date 1112 (≈ 150) · Amount right edge 1416 (≈ 150) · Received right edge 1575 (≈ 150) · Balance right edge 1736 (≈ 150) · Status 1752 (≈ 120). Below 1440 px the table keeps `min-w-[1200px]` and scrolls sideways inside the card; headings and cells never wrap (C Aging Stock).

## Component inventory

| ID | Component | Reuse (C) | Specifics |
|---|---|---|---|
| T-01 | Search box | `stock-card/components/parts.tsx` `SearchBox` | placeholder "Search sale no., customer, stone code"; 300 ms debounce; ≤ 100 chars; matches Sale no., ref, customer name/code, any line stone code (Q-OR-03) |
| T-02 | Status select | `LocationSelect`-style single select (generalise to an options select with no behaviour change, or a local select) | label "{option} ({count})"; options **Not settled** (default, all rows) · **Overdue** · **Open** (not yet due) · **Due in 7 days** — counts from the server summary (Q-OR-07) |
| T-03 | Customer filter | Memo Outstanding `filter-bar.tsx` party multi-select popover (checkbox list, Clear) | label "All customers" / "{name}" / "{n} customers"; options = customers that have outstanding Sales (Q-OR-02) |
| T-04 | Date range | `DateRange` (Start → Due) | filters the Sale **Doc Date**, inclusive, ≤ 366 days apart (Q-OR-11) | **Superseded by revision 2** (below).
| T-05 | Tool icons | `ToolIcons` | Customize view (columns), Print (PRINT), Excel (disabled "Excel export isn't available yet", Q-OR-16), Refresh (reloads summary, list and open expansions) |
| T-06 | Table | new `os-receivable-table.tsx` built from Aging Stock table patterns (`SortTh`, `PlainTh`, `headCase`, `TABLE_HEAD`) | columns below |
| T-07 | Expanded receivables | `receivable-rows.tsx`: child rows in the same table, aligned to the parent columns, Memo Outstanding item-row style (owner 2026-12-03) | see "Expanded row" |
| T-08 | Status badge | existing pill style (Approve Center / Load to Stock `cells.tsx` badge pattern) | **Overdue**: `gms-danger` text on danger-subtle background; **Open**: success green text on success-subtle; 24 px high, radius 6, 12 px medium |
| T-09 | Customize view | Aging Stock `view-panel.tsx` + `view-prefs.ts` (`gms.os-receivable.view.v1`) | toggles: Date, Line summary (second line under Customer), Received, Status; locked: Document, Customer, Due date, Amount, Balance (Q-OR-15) |
| T-10 | Print view | Aging Stock `print-view.tsx` pattern | selected rows, else the current page; title "O/S Receivable", filters, printed time, visible columns, Total row of the printed rows; receivables printed under a Sale only when it is expanded (Q-OR-16) |
| T-11 | Pager | `Pager` (memo-outstanding-vendor `parts.tsx`) | 10 / **25** / 50, page ≤ 200 |
| T-12 | Empty / error / loading | `EmptyCard`, `ErrorBanner`, `TableSkeleton` | texts in [error-handling](error-handling.md) |

### Table columns (Sale row)

| Column | Line 1 | Line 2 (12 px secondary) | Align / format | Sort key |
|---|---|---|---|---|
| ☐ | row checkbox (selection for Print and "selected only"; header box selects the page) — Q-OR-14 | — | — | — |
| ▸ (first column) · `#` | chevron `aria-expanded`, tooltip "View receivables for this sale" (Memo Outstanding placement, owner 2026-12-03); 1-based index across pages | — | — | — |
| Document | Sale no. (bold; link to `/sale/sale/{id}` in an app tab, with `sale` VIEW) | "Sale" (Q-OR-04) | left | `docNo` |
| Date | Sale Doc Date `dd/MM/yy` (D) | — | left | `docDate` |
| Customer | customer name snapshot (medium, ellipsis + tooltip) | "{n} line(s) · {first stone code}" and " +{k}" when the Sale has more distinct stone codes (D "1 line · RU-RO-1500-011") | left | `customerName` |
| Due date | `dd/MM/yy` | red "{n} days overdue" (n ≥ 1; "1 day overdue"); amber "in {n} days" / "Due today" when 0–7 days; grey "in {n} days" beyond 7 — days in Asia/Bangkok (Q-OR-08) | left | `dueDate` |
| Amount | Sale grand total in the company currency, 2 dp | when the Sale currency differs: "{x} {CUR} @ {rate}" (Receivable convention) | right, tabular | `amount` |
| Received | Σ **approved** receivables, company currency; "-" when 0 (D) | "+ {x} pending" in amber when PENDING_APPROVAL / REVISION_REQUESTED receivables hold an amount (Q-OR-06) | right | `received` |
| Balance | Amount − Received, bold (D) | — | right | `balance` |
| Status | badge **Overdue** (due date before today) / **Open** (D) | — | left | `status` (overdue first) |

Default sort: **Due date ascending, then Document** (most overdue first; C Memo Outstanding) — Q-OR-13. Every sort is server-side; clicking a header toggles asc/desc; sort and filters live in the URL search params (C Aging Stock).

Total row (D): "Total" + Σ Amount, Σ Received, Σ Balance over **all rows matching the filters** (not just the page), company currency (Q-OR-10). A row whose company value cannot be computed (foreign Sale without a rate, Q-OR-09) is excluded from the totals and the Total row shows the caption "Excludes {n} sale(s) without an exchange rate".

### Expanded row — receivables of the Sale (O)

**Revised by owner instruction 2026-12-03** ("ปรับ UI ให้หน่อย ให้เหมือน outstanding อันอื่นสิ ตอนนี้ตารางข้างในมันดูแปลกๆ" — make it look like the other outstanding reports; the inner table looks odd). The nested sub-table, its header row and the "{n} receivable(s) · Received · Pending · Balance" line are **removed**. The expansion now follows Memo Outstanding (vendor / customer) `outstanding-table.tsx`:

- The ▸/▾ chevron is the **first column** (before the checkbox and `#`), 28 px button, tooltip "View receivables for this sale"; opened by the chevron or a click on the row background (not on links / checkbox); `aria-expanded` / `aria-controls`. Several rows can be open. Items load once per open (cached 30 s), one batched call for all open Sales on the page.
- Parent row: `border-t` divider; an open row is tinted `gms-primary-subtle`. Document = Sale no. as a teal semibold link (with `sale` VIEW, else plain text) and the 12 px caption "Sale" below.
- Each receivable is a **child row of the same table**, aligned to the parent columns, styled as Memo Outstanding item rows (`border-t gms-border`, `gms-surface-muted` background, 14 px primary / 12 px `gms-text-secondary` caption, `py-2.5`):

| Parent column | Child row content |
|---|---|
| chevron · ☐ · `#` | empty (indent) |
| Document | receivable no. — teal link to `/account/receivable/{id}` with `receivable` VIEW, else plain text — and caption "Receivable" |
| Date | receivable Doc Date `dd/MM/yy` |
| Customer | line remark, or "–" |
| Due date · Amount | empty |
| Received | line `received_amount` (company currency), right-aligned; "{doc} {CUR}" caption when the Sale currency differs |
| Balance | empty |
| Status | badge **Approved** (green) · **Pending approval** (amber) · **Revision requested** (amber outline) |

- Listed receivables: APPROVED, PENDING_APPROVAL, REVISION_REQUESTED, not deleted (Q-OR-18), Doc Date ascending, then doc no.
- One muted child line (indented, 12 px) for: loading "Loading receivables…"; none "No receivables yet for this sale."; error "Couldn't load receivables." + Retry (the row stays open); `truncated` "Showing the first {n} receivables. Open the sale to see all."
- Pending stays on the parent row as the amber "+ {x} pending" line under Received (Q-OR-06). No KPI cards (Q-OR-22).
- Print prints the open Sales' receivables as child rows under their Sale, in the same columns.

## Behaviour and states

- Filters, sort and paging on the server; a filter or search change resets to page 1; Clear filters resets search, status, customers and dates (not sort).
- Refresh refetches summary, list and expansions; after a Receivable is approved elsewhere the notification stream invalidates this report's queries (inventory `documentType: "receivable"`, C) so the row updates or disappears.
- Selection: ticking rows shows the selection count next to the tools and enables "Print selected"; "Show selected rows only" is **not** in rev 1 (Q-OR-14). Selection clears when filters change.
- **Loading**: 5 skeleton rows, toolbar enabled. **Empty** (no filters): inbox icon + "No sales waiting for payment." **Empty with filters**: "No sales match these filters." + Clear filters. **Error**: banner "Couldn't load O/S Receivable. Try again." + Retry. **No access**: standard card. **Partial**: a row without a rate shows Amount / Received / Balance in the sale currency with a red "No exchange rate" caption (Q-OR-09).
- Accessibility: table `aria-label="O/S Receivable"`, row headers on Document, chevrons with `aria-expanded` / `aria-controls`, checkboxes labelled "Select {sale no.}", status conveyed by text not only colour, popovers / panel focus-trapped with Esc returning focus.

## Out of scope (rev 1)

- Excel export (disabled button), aging buckets (0–30 / 31–60 …), statement printing per customer, credit notes / write-offs, editing anything, O/S Payable (its own feature, same frame).

## Dependencies and traceability

- Packages: **none new** ([dependencies](dependencies.md)).
- Backend: **requires-sa** — a read-only Account Outstanding module in `backend-api-inventory` (ADR-0052 D1): summary, list, customer options, receivables-by-sale. See [data-fetching](data-fetching.md) for the assumed shapes and the central TODO "Backend items".
- TODO: FE-OR-001…011 in [`document/task/todo/os-receivable.md`](../../../task/todo/os-receivable.md).
- Related: [receivable ui-spec](../receivable/ui-spec.md) + ADR-0062, [sale](../sale/ui-spec.md) + ADR-0054, [memo-outstanding-vendor](../memo-outstanding-vendor/ui-spec.md) (row expansion), [aging-stock](../aging-stock/ui-spec.md) (list frame).

## Revision 2 delta (approved 2026-12-07; [TODO](../../../task/todo/os-receivable.md) FE-OR-012…017)

- T-04 becomes **Due from → Due to** on the Sale **Due date** (group label "Due date"; halves "Due from" / "Due to"), inclusive, ≤ 366 days, default empty. Applied only when both ends are valid; one end alone shows "Choose both dates." (`role="status"`) and the list loads without a range; a reversed / too-long range shows its problem (`role="alert"`) and nothing is requested. URL keys `dueFrom` / `dueTo`; revision 1 `from` / `to` are ignored.
- Presets beside the control: **This week** (Mon–Sun), **Next 7 days** (today → today + 7), **This month**, **Next month**; "today" is the Asia/Bangkok date; the matching preset is `aria-pressed="true"` (none during server render).
- Status select: default `all` — "Not settled (n)" without a range, "All in range (n)" with one; Overdue / Open / Due in 7 days always; Not settled / Settled only while a range is applied; a range that loses an end resets them to `all`. `status` is in the URL only when not `all`.
- With a range, fully settled Sales due in it are listed: status pill **"Received"** (success variant), Balance "-", no "+ pending" line, no due caption; the expansion lists their documents as usual. Total row = server totals.
- The customer filter's options follow the applied range; selected customers absent from the new list stay listed so they can be cleared.
- Print header line "Due: dd/mm/yy – dd/mm/yy" replaces "Doc date: …" (omitted without a range).
