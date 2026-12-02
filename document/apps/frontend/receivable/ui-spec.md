# UI specification: receivable

- Feature ID / revision: `receivable` / **1**
- Status: **approved** — approved-revision: UI 1 · approved-by: owner (chat) · approved-at: 2026-12-02 · approval-evidence: owner chat 2026-12-02 "อนุมัติ" (UI rev 1 + SA rev 1 / ADR-0062; all Q-RC and SQ-RC defaults accepted); owner: infra (INF-RC-001) and security reviews deferred; INV-20261201-001 not fixed now; commit together with Payable
- Owner request (2026-12-02, Thai, translated by the parent): "Start the Receivable page like Payable; the only differences: Receivable takes **Sale** documents to receive payment, and the account is a **customer**."
- Baseline: everything not listed as a difference mirrors the **approved Payable UI revision 2** ([payable ui-spec](../payable/ui-spec.md), [payable decisions](../payable/open-questions.md), [ADR-0061](../../../adr/0061-payable-document.md)) and the implemented `frontend/src/features/payable/**`. Payable owner decisions 1–10 (2026-12-01) are inherited **by analogy as recommended defaults** (see [open-questions](open-questions.md) Q-RC-01…10); they are not yet owner-approved for Receivable.
- Source: owner design `21.png` (session attachment), copied to [source/21.png](source/21.png); inspected 2026-12-02 with the image viewer. 1920 × 1080, desktop, GMS sidebar + app-shell tabs. **Empty state only.** No dialog, filled, split, saved or error frames were supplied — those states reuse the Payable designs `04`…`20` ([payable source](../payable/source/)) with the Receivable wording below (assumption **A**, to be confirmed in Q-RC-11).
- Evidence tags: **O** owner text / decision; **D** read from `21.png` (pixel estimates, ±2 px); **P** inherited from the approved Payable rev 2 spec / code; **C** existing code / ADR; **A** assumption for review.
- Main flow: [diagram/receivable-flow.md](../../../diagram/receivable-flow.md)
- Bundle: this file, [open-questions](open-questions.md), [conventions](conventions.md), [data-fetching](data-fetching.md), [dependencies](dependencies.md), [design-system](design-system.md), [error-handling](error-handling.md), [form-guidelines](form-guidelines.md), [testing](testing.md), [flow](../../../diagram/receivable-flow.md). Central TODO: [`document/task/todo/receivable.md`](../../../task/todo/receivable.md).
- SA bundle (owned by SA, written in parallel): `document/apps/backend/inventory/receivable/` + a new ADR. This spec references it; it does not define the contract.

## Differences from Payable (the whole delta)

| Topic | Payable rev 2 (P) | Receivable rev 1 |
|---|---|---|
| Source documents | approved **Purchase** (PU) of the vendor | approved **Sale** (SL) of the customer (O) |
| Account (party) | Vendor | **Customer** (O) — header field "Customer *", placeholder "Select customer..." |
| Section / button | "Payable" · "Outstanding Payable" | "Receivable" · "**Outstanding Receivable**" (D) |
| Amount column | PAID * | **RECEIVED *** (Q-RC-12) |
| Number label | "Payable No.:" | "Receivable No.:" (D); number from Document Setup key `receivable` (exists, default code `RC`); `REGMS2609001` is Setup data (Q-RC-16) |
| Bank method field | **Bank** = the company bank that paid | **Bank** = the company bank that **received** the money (O by analogy, Q-RC-08) |
| Service / transport | `backend-api-master`, tRPC `masterTrpc.payable.*` | **`backend-api-inventory`, REST `/api/inventory/v1/receivable*`** via `@/lib/inventory-client` (C, like Sale) — Q-RC-17 |
| Approval platform | master `approvalSetting` / `approval.pending` | **inventory** `/approval-settings`, `/approval/summary`, `/approval/pending` (C `features/inventory/approval.ts`, like Sale) |
| Slip route | `/api/v1/payable/slips` (master) | `/api/inventory/v1/receivable/slips` (proposed, SA) |
| In-use guard | Purchase → `PURCHASE_IN_USE {usedBy}` | Sale → `SALE_IN_USE {usedBy = receivable no.}` (Q-RC-10) |
| Route | `/account/payable` | `/account/receivable` |
| Nav / icon | `BoxClockIcon` | existing `link("receivable", "Receivable", SplitVerticalIcon)` under Account (C) |
| Code | `features/payable/**` | presentational pieces **extracted to `features/settlement/**`** and shared by both (FE-RC-002, Payable behaviour unchanged) |

Everything else — layout, tokens, Paid/Received rules, Grand Total, payment methods (each once, follow/typed, Fill, short/over messages), slip, approval flow, Edit/Delete, view mode, limits — is **identical to Payable rev 2** with the wording substitutions in the "Copy" table.

## Design deviations (copy from the screenshot)

`21.png` is a copy of the Payable empty frame with a few words changed. Recommended corrections (Q-RC-12…16):

| Topic | What `21.png` shows (D) | Recommended Receivable behaviour |
|---|---|---|
| Header party field | "Vendor *", "Select vendor..." | "**Customer** *", "Select customer..." (O "account is a customer") |
| Currency field | "Company Currency * USD" (disabled) while Grand Total unit is THB | "**Currency**", read-only, always the company currency (P Q-PA-04) |
| Table first column | "PURCHASE NO." | "**SALE NO.**" |
| Amount column | "PAID *" | "**RECEIVED** *" (Q-RC-12) |
| Button | "Outstanding Receivable" | kept (D) |
| "From account" select | placeholder "e.g. Select KBank" | "**Bank**" free-text, placeholder "e.g. KBank", 1–100 (P Q-PA-01) |
| Date & Time placeholder | "23/11/2026, 10:00" | default now (Asia/Bangkok) |
| Empty-table text | "Choose an Account above, then Outstanding Receivable lists what is still open." | "Choose a Customer above, then Outstanding Receivable lists what is still open." |
| Locked-methods notice | "…Choose the vendor account, then add Purchase No. lines with O" (cut off) | "Payment Methods open once the Grand Total is more than 0. Choose the customer, then add Sale No. lines with Outstanding Receivable." |
| Header buttons | Create New, Cancel, Save, Edit (disabled), Delete | as Payable: + Send to approve when allowed; no Restore |
| Row checkboxes / select-all | drawn | hidden (P Q-PA-18) |
| Scan icons | beside the number and the button | inert placeholder (P) |
| Print / Excel / Duplicate | icons drawn | Print, Excel, Duplicate disabled; Refresh enabled (P) |

Not supplied: dialog, filled table, split panels, saved view, errors, Approve Center preview. They reuse Payable frames `07`…`20` with the substitutions below (A, Q-RC-11).

## What the page does

A Receivable document records **one receipt run from one customer** (O), always in the **company currency** (P). It lists one or more approved Sale (SL) documents of that customer that still have money outstanding — in any sale currency — the amount received against each (**Received**, partial allowed), and how the money came in (**Payment Methods**, each method at most once). When the receivable becomes **Approved** (on Save when approval is off; on Approve in Approve Center when it is on), each sale's outstanding drops by its Received amount; while Pending Approval or Revision requested the amounts are **held** (A, mirrors Payable SA rev 2; SA confirms). A sale whose outstanding reaches 0 leaves Outstanding Receivable. Storage, conversion, holds and numbering belong to the SA bundle.

## Page structure and layout

Route `/account/receivable` (new) and `/account/receivable/[id]` (saved). Breadcrumb **Home › Account › Receivable** (D). The sidebar already has `link("receivable", "Receivable", SplitVerticalIcon)` under Account and catalog leaf `receivable` (C `features/home/navigation.ts`); it gets `REAL_PAGE_HREFS.receivable` + `activePrefix` (shared file, parent-serialized). App-shell tab "Receivable" / the document number (C, ADR-0037).

```
[ Home › Account › Receivable                                                                     ]
[ "Receivable No.:" REGMS2609001 [scan] [status badge]           Print  Excel  Duplicate  Refresh ]
[                    [+ Create New] [Cancel] [Save] [Send to approve*] [Edit] [Delete]              ]
[ card: Doc Date* | Customer* | Currency* (read-only, company currency) | Ref.                      ]
[ card ┌ left (≈1160 px) ───────────────────────────────────┐ │ right rail (≈376 px) ───────────┐ ]
[      │ Receivable N documents [Outstanding Receivable][scan]│ │ Payment Methods                 │ ]
[      │ table: − # SALE NO | OUTSTANDING | RECEIVED* |       │ │ [ Grand Total     0.00 THB ]    │ ]
[      │        BALANCE | REMARK ; Total row                  │ │ split status / locked notice    │ ]
[      │ Document Note (textarea 0/250)                       │ │ method blocks … [+ Add method]  │ ]
[      └──────────────────────────────────────────────────────┘ │ helper text                     │ ]
```

Measured from `21.png` (D), identical to Payable `04`: content x 260 → 1896; header card y 192–292 with four ≈446 px fields (52 px inputs, radius 8); body card from y 308; table head 56 px at y 380, bg `#EEF0F2`; empty block 284–1444 × 436–636; Document Note label y 669, textarea 100 px, counter "0/250"; right rail divider x ≈1470; Grand Total card 1496–1872 × 392–472 (376 × 80, `#1C252E`); lock notice y 488–552; Bank block (disabled) y 575–700; "+ Add method" y 722–756; helper text y 792–812. Header buttons y 132–168: Create New (ghost), Cancel (outline), Save (`#0E5E63`), Edit (pale primary, disabled), Delete (ghost danger, muted). Region table, component styles and responsiveness: **as [Payable ui-spec](../payable/ui-spec.md#page-structure-and-layout)** (P), with "Vendor" → "Customer" and "Payable" → "Receivable".

## Component inventory

Same IDs and components as Payable (P); only data and labels differ. Shared components come from `features/settlement/**` (FE-RC-002).

| ID | Region / component | Implementation | Receivable specifics | Source |
|---|---|---|---|---|
| H-01…H-03 | Header | `QuotationHeader` + `useDocumentFlow` type `receivable` (C) | label "Receivable No.:"; no Restore on deleted | D 21 |
| I-01 Doc Date* | date input, default today | `FormDateInput` | — | D 21 |
| I-02 Customer* | searchable select "Select customer..." | customer options from `GET /receivable/options` (shape like Sale options `customers`, C `features/sale/types.ts`) | changing it with rows asks to clear rows: "Change customer? The sales in the table will be removed." | D 21 (label corrected) |
| I-03 Currency* | read-only box, company currency | `ReadonlyBox` | — | D 21 (label corrected) |
| I-04 Ref. | text ≤ 100 | `TextInput` | — | D 21 |
| T-03 Outstanding Receivable | dark button | `Button variant="dark"` | disabled with tooltip "Choose a customer first." until a Customer is chosen | D 21 |
| T-04 Table | — | shared `SettlementTable` (from `payable-table.tsx`) | columns below | P 08–11 |
| T-05 Empty | inbox icon, "No data", "Choose a Customer above, then Outstanding Receivable lists what is still open." | as Payable | — | D 21 (copy corrected) |
| P-01 Outstanding Receivable dialog | modal | shared `OutstandingDocumentsDialog` (from `outstanding-payable-dialog.tsx`) on `PickerDialog` | see below | P 07 |
| R-01…R-06 | Payment Methods, Grand Total, split status, method blocks, Add method, Attach Slip | shared `PaymentMethodsPanel`, `SlipAttachment`, `MoneyInput` | wording below | D 21, P 12–20 |
| V-01 Details card | "Receivable Details" | `ViewDetails` (C) | Doc Date, Customer, Currency, Ref. | P 17 |
| Toast | as Payable | `Toast` (C) | texts below | P |

### Receivable table (T-04)

| Column | Content / format | Edit | View |
|---|---|---|---|
| remove | red circle-minus, label "Remove {SL no.}" | removes the row | hidden |
| # | 1-based index | — | — |
| SALE NO. | SL number 14/500; sub-line "dd/mm/yy · due dd/mm/yy" + red "**N d overdue**" when today > due date (Sale has `dueDate`, C) | — | number links to the Sale (`/sale/sale/{id}`, app-shell tab) |
| OUTSTANDING | sale outstanding **in the company currency** before this receivable, 2 dp; secondary "1,200.00 USD @ 34.00" when the sale currency differs | — | — |
| RECEIVED * | money input, company currency; required, > 0, ≤ Outstanding | yes | text |
| BALANCE | Outstanding − Received; sub "left to receive" (> 0) / "settled" (= 0) | — | — |
| REMARK | ≤ 250, placeholder "Remark" | yes | text or "–" |

No row checkboxes. Total row Σ Outstanding / Σ Received / Σ Balance. Max **50** rows. Error row as Payable with "Enter the amount received."

### Outstanding Receivable dialog (P-01)

As Payable P-01 (P) with: title "Outstanding Receivable"; search "Search sale no." (SL number or ref, ≤ 100); Start → Due = sale **Doc Date**, ≤ 366 days; columns ☐ · # · SALE NO. ⇅ · DATE ⇅ · DUE DATE ⇅ · AMOUNT ⇅ · OUTSTANDING ⇅ (company currency, original line when the currency differs); default sort Doc Date descending; rows = **approved Sale of the chosen customer, any currency, outstanding > 0, not deleted**, not already in the table; 50 per page + Load more; OK adds rows with **Received 0.00** and toast "Added N document(s) from Outstanding Receivable"; empty "No outstanding sales for this customer."; filtered "No sale matches."; error "Couldn't load outstanding sales." + Retry; editing adds back this receivable's own amounts (`receivableId`).

### Payment Methods (R-01…R-06)

Identical to Payable (P): Grand Total = Σ Received (company currency, unit = company currency code); locked while 0 with the corrected notice; methods Bank / Mobile Transfer (default), Cash, Credit / Debit Card, Other — **each at most once**; Add method lists unused methods only; one method follows the Grand Total until typed; Fill with ≥ 2 methods; Bank = free text 1–100 (the **company bank that received** the money), Date & Time required (default now), slip optional (one JPEG/PNG ≤ 5 MB) on the Bank method; Card note ≤ 200; Other describe 1–200.

Split status texts (exact Payable `15` / `20` structure; only "Paid" → "Received"):

- **short**: "**{d}** still to split. Received in the table is {d} more than the payment methods." + link "**Add {d} to {method}**" + muted "or lower Received in the table". 2+ methods: "Type the amounts or use Fill on a method."
- **over**: "**{d}** more than the Grand Total. The payment methods add up to {Y}, the Grand Total is {Z}." + link "**Use the Grand Total ({Z})**" + muted "or raise Received in the table".
- Tones amber while editing, red after a failed Save. Toasts "Can't save. Payment methods are {d} short of the Grand Total." / "…{d} over the Grand Total." (unchanged).
- Helper texts unchanged ("One method follows the Grand Total by itself. With two or more, type each amount or use Fill." / "You typed this amount, so it no longer follows the Grand Total. The two must match before you save.").

### Approval and document status (ADR-0050)

As Payable (P), with the inventory platform (C, like Sale):

- Approvable type `receivable` (error prefix `RECEIVABLE`, menu "Receivable") added to `INVENTORY_APPROVAL_TYPES` (C `features/load-to-stock/types.ts`) so `useApprovalSetting` reads `GET /api/inventory/v1/approval-settings` and Approve Center counts/lists come from `GET /api/inventory/v1/approval/summary|pending`.
- Approval on: Save → Draft; Send to approve → Pending Approval (amounts held); Approve / Revise / Reject in Approve Center › Receivable. Edit/Delete only in Draft / Revision requested. Approval off: Save = Approved; Edit/Delete stay available. No extra lock when a sale reaches 0.
- Approve Center menu "Receivable": after Payable, party **customer**, icon `SplitVerticalIcon`, leaf `receivable`, `documentBase` `/account/receivable`, `dueLabel` null, quantity column "N documents"; consequence "Its {N} sale receipt(s) reduce the sales' outstanding, and it can no longer be edited."; search placeholder "Search no., customer, sale no."
- Preview: the payable preview variant generalised to a **settlement preview** (shared): header Customer / Doc Date / Currency; table # · Sale No. · Outstanding · Received · Balance; payment methods; Document Note.
- Approval Setup: "Receivable" row from the registry, switch via the inventory settings endpoint (C, as Sale).
- Notifications: `documentType: "receivable"` from the inventory stream (C `features/notifications/stream.ts`); an approved receivable also invalidates Sale reads.

### Read-only view after save (V-01)

As Payable (P): "Receivable Details" card; table text mode with SL links; methods > 0; "{Bank} · yyyy-mm-dd HH:mm" + slip chip; no helper text. Success toast (approval off): "**{docNo} saved · {GT} {CUR} received from {customer}.**" Deleted: read-only with the deleted banner, **no Restore** (Q-RC-06).

## Interaction and data

As Payable "Interaction and data" (P) with Vendor → Customer, Purchase → Sale, Paid → Received, master tRPC → inventory REST (see [data-fetching](data-fetching.md)).

Permissions: catalog leaf `receivable` VIEW / ADD / EDIT / DELETE / APPROVE (C leaf exists in navigation; SA confirms the auth catalog and how inventory checks it).

### Validation on Save (messages)

| ID | Rule | Message |
|---|---|---|
| S-01 | Doc Date required | "Choose the document date." |
| S-02 | Customer required | "Choose a customer." |
| S-03 | ≥ 1 sale row | "Add at least one sale from Outstanding Receivable." |
| S-04 | Received required and > 0 | "Enter the amount received." |
| S-05 | Received ≤ Outstanding | "Received can't be more than the outstanding {x}." |
| S-06 | Σ methods = Grand Total | short / over toasts as Payable |
| S-07 | Bank method: Bank 1–100, Date & Time | "Enter the bank." / "Enter the date and time." |
| S-08 | Other: Describe 1–200 | "Describe the payment." |
| S-09 | method amounts > 0 (0 dropped on save); each method once | — |

Error-count toasts "Can't save. 1 thing to fix." / "Can't save. N things to fix." (P).

## Dependencies and traceability

- Packages: **none new** ([dependencies](dependencies.md)).
- Backend: SA bundle `document/apps/backend/inventory/receivable/` + new ADR (in progress, parallel).
- TODO: FE-RC-001…013 in [`document/task/todo/receivable.md`](../../../task/todo/receivable.md).
- Related: Payable rev 2 + ADR-0061 (baseline), Sale ([ui-spec](../sale/ui-spec.md), ADR-0054), ADR-0052 (inventory service + approval platform), ADR-0045, ADR-0046/0050, ADR-0048 (file routes).
