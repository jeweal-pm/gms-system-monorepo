# UI specification: os-payable (Account › Account Outstanding › O/S Payable)

- Feature ID / revision: `os-payable` / **1**
- Status: **approved** — approved-revision: UI 1 · approved-by: owner (chat) · approved-at: 2026-12-03 · approval-evidence: owner request 2026-12-01 (Thai, translated by the parent): "O/S Payable — uxui write the UI spec and SA write the ADR. The O/S Payable page looks the same as O/S Receivable, only the documents change from Sale to PU (Purchase). Frontend and backend start right after the spec and ADR are written." The owner thereby approved this mirror revision in advance; every O/S Receivable decision applies as answered there (Q-OR-05 "approve แล้วเท่านั้น" → Balance counts **approved payables only**; "ใช้ค่าที่แนะนำทั้งหมด" → all other defaults), mapped to Purchase / Payable. New Q-OP-23/24 take their defaults ([open-questions](open-questions.md)).
- Owner request (2026-12-01, see above): same page as [O/S Receivable](../os-receivable/ui-spec.md); the document is a **Purchase (PU) that still has an amount to be paid**; a row opens to the **Payables made against that Purchase**; Balance 0 is not shown (inherited from O/S Receivable).
- Source: owner design `26.png`, copied to [source/26.png](source/26.png) (same file as [os-receivable/source](../os-receivable/source/26.png)). It is the **O/S Payable frame** the O/S Receivable design was copied from: its title "O/S Payable", "All vendors" filter and "Search document, vendor, stone code" placeholder are native here. **1920 × 1080**, desktop, list state with 6 rows; no Figma, no expanded / empty / error frame; values are pixel estimates (±2 px). Layout, measurements and states are identical to the shipped O/S Receivable page, which is the reference implementation (C).
- Evidence tags: **O** owner text · **D** read from `26.png` · **C** existing code / approved spec / ADR · **M** mirrored O/S Receivable decision (Q-OR-xx, approved) · **A** assumption → [open-questions](open-questions.md).
- Main flow: [diagram/os-payable-flow.md](../../../diagram/os-payable-flow.md)
- Bundle: this file, [open-questions](open-questions.md), [data-fetching](data-fetching.md), [design-system](design-system.md), [conventions](conventions.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [dependencies](dependencies.md), [testing](testing.md), [flow](../../../diagram/os-payable-flow.md). Central TODO: [`document/task/todo/os-payable.md`](../../../task/todo/os-payable.md).
- SA bundle (SA-owned, written in parallel): `document/apps/backend/inventory/os-payable/` + ADR-0064. This spec states what the UI needs; SA confirms the contract.
- Inspection evidence (2026-12-03, branch `feat/03-12-26-os-payable` at 373186d): `26.png`; shipped code `frontend/src/features/os-receivable/**` and route `frontend/src/app/(app)/account/account-outstanding/receivable/page.tsx`; `frontend/src/features/home/navigation.ts` (slug `os-payable` → leaf `outstanding-payable`, placeholder link; `REAL_PAGE_HREFS.purchase` `/purchase-order/purchase`, `.payable` `/account/payable`); `frontend/src/features/notifications/api.ts` (`invalidateForNotification`); `backend-api-auth/src/permission/catalog.ts` (leaf `outstanding-payable` "O/S Payable"); `backend-api-master/prisma/schema.prisma` (`partner.purchase`: `due_date`, `exchange_rate`, `grand_total`, `paid_amount`, `payable_reserved_amount`, `line_count`, vendor snapshots; `purchase_line.stone_code_snapshot`; `payable_line` with `purchase_id`, `paid_amount`, `paid_amount_doc`, `remark`, index `payable_line_purchase_idx`); docs os-receivable bundle + TODO + flow, [ADR-0061 payable](../../../adr/0061-payable-document.md), [ADR-0063](../../../adr/0063-os-receivable-report.md), [ADR-0042](../../../adr/0042-purchase-document-and-stock-deduction.md), [ADR-0052](../../../adr/0052-load-to-stock-in-backend-api-inventory.md) D1.

## Mapping from O/S Receivable (M)

| O/S Receivable | O/S Payable |
|---|---|
| Sale (`SL…`), caption "Sale", link `/sale/sale/{id}` with `sale` VIEW | **Purchase (`PU…`)**, caption **"Purchase"**, link `/purchase-order/purchase/{id}` with `purchase` VIEW |
| Customer (filter "All customers", column Customer, code in tooltip) | **Vendor** ("All vendors", column Vendor) |
| Receivable (expansion rows, link `/account/receivable/{id}` with `receivable` VIEW) | **Payable** (link `/account/payable/{id}` with `payable` VIEW) |
| Received (approved receivables) / "+ x pending" | **Paid** (approved payables) / "+ x pending" |
| Sale counters `received_amount` / `receivable_reserved_amount` (ADR-0062 D4) | Purchase counters `paid_amount` / `payable_reserved_amount` (ADR-0061 D4), purchase currency |
| Sale `exchange_rate` | Purchase `exchange_rate` (company units per purchase unit, ADR-0061 D3) |
| Leaf `outstanding-receivable`, route `/account/account-outstanding/receivable` | Leaf **`outstanding-payable`**, route **`/account/account-outstanding/payable`** |
| Approved, not deleted, **not provisional** Sale | Approved, not deleted Purchase (Purchase has no provisional state) |
| Sale and Receivable both in `backend-api-inventory` | Purchase and Payable live in **`backend-api-master`** (`partner` schema) — data path is SA's ([Q-OP-23](open-questions.md)); notification refresh needs wiring ([Q-OP-24](open-questions.md)) |

## Facts that shape the design (C)

| ID | Fact | Consequence |
|---|---|---|
| F-01 | Sidebar already has **Account › Account Outstanding › O/S Payable** (`link("os-payable", "O/S Payable")`, no href → `/modules/os-payable`). Alias `os-payable` → leaf **`outstanding-payable`** (catalog, all actions). | Only `REAL_PAGE_HREFS["os-payable"]` + route page; **no catalog change**. |
| F-02 | Purchase keeps, in the purchase currency, `grand_total`, `paid_amount` (APPROVED payables) and `payable_reserved_amount` (PENDING_APPROVAL + REVISION_REQUESTED payables); Draft / Rejected / deleted payables hold nothing (ADR-0061 D4). | Amount / Paid / Pending / Balance come from these counters (SA confirms). |
| F-03 | Payable converts with the **Purchase's own rate**: `company = doc × rate`, 2 dp half-up; NULL rate = company currency (ADR-0061 D3). | Company-currency report with the same rule; a foreign Purchase without a usable rate shows doc values + "No exchange rate" (M Q-OR-09). |
| F-04 | `payable_line` has `purchase_id`, `paid_amount` (company), `paid_amount_doc` (purchase currency), `remark`, index `payable_line_purchase_idx`. | Expansion = one indexed read per page of Purchases. |
| F-05 | Purchase has `due_date` (always set, ≥ doc date), `doc_date`, `ref`, `vendor_code_snapshot`, `vendor_name_snapshot`, `line_count`; `purchase_line.stone_code_snapshot`. Purchase numbers from Document Setup (`PU…`). | "N line(s) · stone code", Due date / overdue available. |
| F-06 | O/S Receivable shipped the Aging Stock list frame + Memo Outstanding child-row expansion (owner 2026-12-03 "ให้เหมือน outstanding อันอื่น"). | O/S Payable reuses the same frame and expansion style. |
| F-07 | Owner QA TC-26: headings sentence case via `headCase()`. | "Document", "Due date". |
| F-08 | Purchase / Payable notifications refresh master tRPC keys (`[["purchase"]]`, `[["payable"]]`), not `INVENTORY_QUERY_KEY` (`notifications/api.ts`). | If the report keys sit under the inventory root, `payable` / `purchase` events must also invalidate `["inventory","os-payable"]` (Q-OP-24, FE-OP-010). |

## Design reading of `26.png`

| Topic | `26.png` (D) | Behaviour | Ref |
|---|---|---|---|
| Page title | "O/S Payable" | **"O/S Payable"** (native; tab / breadcrumb O/S Payable) | Q-OP-01 |
| Party filter | "All vendors" | **"All vendors"** multi-select | Q-OP-02 |
| Search placeholder | "Search document, vendor, stone code" | **"Search purchase no., vendor, stone code"** | Q-OP-03 |
| Document / caption | "IV2605017" + "Invoice" (sample) | **Purchase no. (`PU…`)** + caption **"Purchase"** | Q-OP-04 |
| Amount / Received / Balance | 5,000.00 / "-" / 2,500.00 (inconsistent) | Column **Paid**; Balance = Amount − Paid (approved); pending as "+ {x} pending" | Q-OP-05/06 |
| Total row | not the sum of the rows | Totals over the whole filtered set (server) | Q-OP-10 |
| Pager, overdue days | sample data | standard pager; days per row (Asia/Bangkok) | — |
| "in 4 days" colour | red-ish | amber within 7 days, red only when overdue | Q-OP-08 |
| Expand control | none drawn | ▸/▾ first column + row click (as shipped O/S Receivable) | Q-OP-12 |

## Purpose

Read-only report. One row per **approved Purchase with a Balance above 0** (O, M). Amount (what was bought), Paid (approved Payables), Balance (still owed to the vendor) and the due date. Expanding a row lists every Payable made against that Purchase. A Purchase whose Balance reaches 0 leaves the list.

## Route, menu and access

- Route **`/account/account-outstanding/payable`** (Q-OP-17); app-shell tab "O/S Payable" (C ADR-0037); breadcrumb **Home › Account Outstanding › O/S Payable** (D).
- Sidebar: `REAL_PAGE_HREFS["os-payable"]` (shared `navigation.ts`, parent-serialized) so the existing link opens the page; Home Account card follows the same href.
- Access: leaf **`outstanding-payable`** — VIEW opens; PRINT enables Print; EXCEL shows the disabled Excel button. No VIEW → "You don't have access to O/S Payable."
- Links: Purchase no. → `/purchase-order/purchase/{id}` only with `purchase` VIEW; payable no. → `/account/payable/{id}` only with `payable` VIEW; otherwise plain text.

## Page structure and layout (D, 1920 × 1080)

Identical to [O/S Receivable "Page structure and layout"](../os-receivable/ui-spec.md#page-structure-and-layout-d-1920--1080) and its column widths; only texts change:

```
[ Home › Account Outstanding › O/S Payable                                                             ]
[ O/S Payable  (title 24/32 medium)                                                                    ]
[ white card x 260→1896, y 152→1056, radius 12, padding 24                                             ]
[  [Search purchase no., vendor, stone code] [Not settled (6) v] [All vendors v] [Start -> Due]  [cols][print][xls][refresh] ]
[  ▸ [ ] #  Document   Date     Vendor                 Due date        Amount    Paid     Balance  Status ]
[  ▸ [ ] 1  PU2605017  08/01/26 Chanthaburi Ruby House 07/02/26      5,000.00   -       5,000.00 [Overdue] ]
[           Purchase            1 line · RU-RO-1500-011 289 days overdue                                ]
[  Total (grey row)                                      277,300.00   0.00   216,630.00                ]
[  Showing 1-12 out of 12 items                                      [25 / page v] [<] 1 2 3 … 8 [>]  ]
```

Region values (card, toolbar 36 px, header `#E9EDED` 54–56 px, body rows 56 px, Total row 40 px, footer) and column widths: as O/S Receivable (Vendor takes the flex width of Customer). Below 1440 px the table keeps `min-w-[1200px]` and scrolls inside the card.

## Component inventory

| ID | Component | Reuse (C) | Specifics |
|---|---|---|---|
| T-01 | Search box | `SearchBox` | "Search purchase no., vendor, stone code"; 300 ms debounce; ≤ 100 chars; matches Purchase no., ref, vendor name / code, any line stone code |
| T-02 | Status select | as O/S Receivable `filters.tsx` | "{option} ({count})": **Not settled** (default) · **Overdue** · **Open** · **Due in 7 days**; counts from `rows.summary` |
| T-03 | Vendor filter | O/S Receivable party popover (Memo Outstanding pattern) | "All vendors" / "{name}" / "{n} vendors"; options = vendors with outstanding Purchases; ≤ 50 selected |
| T-04 | Date range | `DateRange` | Purchase **Doc Date**, inclusive, ≤ 366 days | **Superseded by revision 2** (below).
| T-05 | Tool icons | `ToolIcons` | Customize view, Print (PRINT), Excel disabled "Excel export isn't available yet", Refresh |
| T-06 | Table | new `os-payable-table.tsx` from the O/S Receivable table | columns below |
| T-07 | Expanded payables | `payable-rows.tsx`, child rows of the same table (Memo Outstanding item-row style) | see "Expanded row" |
| T-08 | Status badge | O/S Receivable `cells.tsx` | **Overdue** danger; **Open** success |
| T-09 | Customize view | `view-panel.tsx` + `view-prefs.ts` (`gms.os-payable.view.v1`) | toggles Date, Line summary, **Paid**, Status; locked Document, Vendor, Due date, Amount, Balance |
| T-10 | Print view | O/S Receivable `print-view.tsx` | selected rows else page; title "O/S Payable"; filters, printed time, visible columns, Total of printed rows; open expansions printed as child rows |
| T-11 | Pager | `Pager` | 10 / **25** / 50, page ≤ 200 |
| T-12 | Empty / error / loading | `EmptyCard`, `ErrorBanner`, `TableSkeleton` | texts in [error-handling](error-handling.md) |

Generalising an O/S Receivable component into a shared part is allowed only with no behaviour change and its tests passing (FE-OP-002); otherwise copy-and-map within `features/os-payable/`.

### Table columns (Purchase row)

| Column | Line 1 | Line 2 (12 px secondary) | Align | Sort key |
|---|---|---|---|---|
| ▸ | chevron, `aria-expanded`, tooltip "View payables for this purchase" | — | — | — |
| ☐ | "Select {purchase no.}"; header box selects the page | — | — | — |
| `#` | 1-based index across pages | — | — | — |
| Document | Purchase no. (teal semibold link with `purchase` VIEW) | "Purchase" | left | `docNo` |
| Date | Purchase Doc Date `dd/MM/yy` | — | left | `docDate` |
| Vendor | vendor name snapshot (ellipsis + tooltip with vendor code) | "{n} line(s) · {first stone code}" + " +{k}" | left | `vendor` |
| Due date | `dd/MM/yy` | red "{n} days overdue" / "1 day overdue"; amber "Due today" / "in {n} days" (0–7); grey beyond 7 | left | `dueDate` |
| Amount | grand total in company currency | "{x} {CUR} @ {rate}" when foreign | right, tabular | `amount` |
| Paid | Σ **approved** payables, company currency; "-" when 0 | amber "+ {x} pending" when pending / revision-requested payables hold money | right | `paid` |
| Balance | Amount − Paid, bold | — | right | `balance` |
| Status | badge **Overdue** / **Open** | — | left | not sortable (as shipped O/S Receivable; Due date ascending lists overdue first) |

Default sort **Due date ascending, then Document**; sort, filters and page in the URL. Total row: "Total" + Σ Amount, Σ Paid, Σ Balance over all rows matching the filters, company currency; caption "Excludes {n} purchase(s) without an exchange rate" when `excludedNoRate > 0`.

### Expanded row — payables of the Purchase (O)

As shipped O/S Receivable (owner 2026-12-03 restyle): child rows in the same table, `gms-surface-muted`, `py-2.5`, parent row tinted `gms-primary-subtle` while open; several rows can be open; one batched call for open Purchases (≤ 25 ids), cached 30 s.

| Parent column | Child row content |
|---|---|
| ▸ · ☐ · `#` | empty (indent) |
| Document | payable no. — teal link to `/account/payable/{id}` with `payable` VIEW, else plain text — caption "Payable" |
| Date | payable Doc Date `dd/MM/yy` |
| Vendor | line remark, or "–" |
| Due date · Amount | empty |
| Paid | line `paid_amount` (company); "{doc} {CUR}" caption when the Purchase currency differs |
| Balance | empty |
| Status | **Approved** (green) · **Pending approval** (amber) · **Revision requested** (amber outline) |

- Listed payables: APPROVED, PENDING_APPROVAL, REVISION_REQUESTED, not deleted; Doc Date ascending, then doc no.
- Muted child line: "Loading payables…"; "No payables yet for this purchase."; "Couldn't load payables." + Retry; `truncated` "Showing the first {n} payables. Open the purchase to see all."

## Behaviour and states

- Server-side filters, sort, paging; a filter / search change resets to page 1; Clear filters resets search, status, vendors, dates (not sort). Selection clears when filters change.
- Refresh invalidates the whole report (rows, summary, options, open expansions). A Payable sent to approve / approved / rejected / revised / deleted elsewhere, or a Purchase change, refreshes the report through the notification stream (Q-OP-24) so the row updates or disappears.
- **Loading** 5 skeleton rows; **Empty** "No purchases waiting for payment."; **Empty with filters** "No purchases match these filters." + Clear filters; **Error** "Couldn't load O/S Payable. Try again." + Retry; **No access** card; **Partial** foreign Purchase without a rate → purchase-currency values + red "No exchange rate", excluded from totals.
- Accessibility: table `aria-label="O/S Payable"`, row headers on Document, chevrons `aria-expanded` / `aria-controls`, status as text, popovers / panel with Esc returning focus.

## Out of scope (rev 1)

Excel export (disabled), aging buckets, vendor statements, debit notes / write-offs, editing, KPI cards, and any change to O/S Receivable behaviour.

## Dependencies and traceability

- Packages: **none new** ([dependencies](dependencies.md)).
- Backend: **requires-sa** — read-only O/S Payable report (SA bundle `inventory/os-payable` + ADR-0064; data path Q-OP-23). Assumed shapes in [data-fetching](data-fetching.md).
- TODO: FE-OP-001…012 in [`document/task/todo/os-payable.md`](../../../task/todo/os-payable.md).
- Related: [os-receivable](../os-receivable/ui-spec.md) + [ADR-0063](../../../adr/0063-os-receivable-report.md) (mirror source), [payable](../payable/ui-spec.md) + [ADR-0061](../../../adr/0061-payable-document.md), [purchase](../purchase/ui-spec.md) + [ADR-0042](../../../adr/0042-purchase-document-and-stock-deduction.md).

## Revision 2 delta (approved 2026-12-07; [TODO](../../../task/todo/os-payable.md) FE-OP-013…018)

- T-04 becomes **Due from → Due to** on the Purchase **Due date** (group label "Due date"; halves "Due from" / "Due to"), inclusive, ≤ 366 days, default empty. Applied only when both ends are valid; one end alone shows "Choose both dates." (`role="status"`) and the list loads without a range; a reversed / too-long range shows its problem (`role="alert"`) and nothing is requested. URL keys `dueFrom` / `dueTo`; revision 1 `from` / `to` are ignored.
- Presets beside the control: **This week** (Mon–Sun), **Next 7 days** (today → today + 7), **This month**, **Next month**; "today" is the Asia/Bangkok date; the matching preset is `aria-pressed="true"` (none during server render).
- Status select: default `all` — "Not settled (n)" without a range, "All in range (n)" with one; Overdue / Open / Due in 7 days always; Not settled / Settled only while a range is applied; a range that loses an end resets them to `all`. `status` is in the URL only when not `all`.
- With a range, fully settled Purchases due in it are listed: status pill **"Paid"** (success variant), Balance "-", no "+ pending" line, no due caption; the expansion lists their documents as usual. Total row = server totals.
- The vendor filter's options follow the applied range; selected vendors absent from the new list stay listed so they can be cleared.
- Print header line "Due: dd/mm/yy – dd/mm/yy" replaces "Doc date: …" (omitted without a range).
