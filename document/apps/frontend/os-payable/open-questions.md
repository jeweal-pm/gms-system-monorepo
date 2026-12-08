# Open questions: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1; owner request 2026-12-01 "หน้าตาเหมือน O/S Receivable เปลี่ยนเอกสารจาก Sale เป็น PU … frontend backend เริ่มทำเลย", relayed by the parent). Q-OP-01…22 are **not new questions**: each mirrors the approved O/S Receivable answer ([Q-OR-01…22](../os-receivable/open-questions.md): Q-OR-05 owner "approve แล้วเท่านั้น", all others the recommended default) mapped Sale → Purchase, Customer → Vendor, Receivable → Payable, received → paid. Q-OP-23/24 are new because a Receivable decision does not map one-to-one; each has a default that is **adopted**. Rows marked **requires-sa** are confirmed in the SA bundle (`document/apps/backend/inventory/os-payable/` + ADR-0064).

| ID | Topic | Decision (adopted) | Mirrors | Affects |
|---|---|---|---|---|
| Q-OP-01 | Title | **"O/S Payable"** (native in `26.png`) | Q-OR-01 | FE-OP-005 |
| Q-OP-02 | Party filter | **"All vendors"** multi-select popover; options = vendors with at least one outstanding Purchase | Q-OR-02 | FE-OP-003, requires-sa |
| Q-OP-03 | Search | **"Search purchase no., vendor, stone code"**: Purchase no., ref, vendor name / code, any line stone code; ≤ 100 chars, 300 ms | Q-OR-03 | FE-OP-003, requires-sa |
| Q-OP-04 | Document | Purchase no. (`PU…`, Document Setup) + caption **"Purchase"**; "IV… / Invoice" is sample data | Q-OR-04 | FE-OP-006 |
| Q-OP-05 | Balance | **Balance = Amount − Paid (approved payables only)**; a Purchase leaves the list when approved payments settle it | Q-OR-05 (owner) | FE-OP-006, requires-sa |
| Q-OP-06 | Pending payables | No extra column; amber **"+ {x} pending"** under Paid; expansion lists them with status | Q-OR-06 | FE-OP-006/007, requires-sa |
| Q-OP-07 | Status / filter | Badges **Overdue** (due before today, Asia/Bangkok) / **Open**; partly paid stays Open / Overdue; filter **Not settled** (default) · Overdue · Open · Due in 7 days with server counts; settled never listed | Q-OR-07 | FE-OP-003/006, requires-sa |
| Q-OP-08 | Due captions | red "N days overdue"; amber "Due today" / "in N days" within 0–7; grey beyond | Q-OR-08 | FE-OP-006 |
| Q-OP-09 | Currency | Company currency = purchase-currency value × Purchase `exchange_rate` (2 dp half-up, ADR-0061 D3); "{x} {CUR} @ {rate}" under Amount when foreign; a foreign Purchase without a rate shows doc values + "No exchange rate" and is excluded from totals | Q-OR-09 | FE-OP-006, requires-sa |
| Q-OP-10 | Total row | Server totals over all rows matching the filters | Q-OR-10 | FE-OP-006, requires-sa |
| Q-OP-11 | Start → Due | Purchase **Doc Date**, inclusive, ≤ 366 days | Q-OR-11 | FE-OP-003, requires-sa |
| Q-OP-12 | Row details | Inline expansion (chevron first column + row click), child rows as shipped O/S Receivable; Purchase via the Document link | Q-OR-12 (+ owner restyle 2026-12-03) | FE-OP-007, requires-sa |
| Q-OP-13 | Default sort | Due date ascending, then Document; server-side; Status not sortable | Q-OR-13 | FE-OP-006, requires-sa |
| Q-OP-14 | Checkboxes | Selection for Print selected (else page) + count; no bulk action | Q-OR-14 | FE-OP-006/008 |
| Q-OP-15 | Column picker | `gms.os-payable.view.v1`: optional Date, Line summary, Paid, Status; locked Document, Vendor, Due date, Amount, Balance | Q-OR-15 | FE-OP-009 |
| Q-OP-16 | Print / Excel | Print with PRINT; Excel disabled "Excel export isn't available yet" | Q-OR-16 | FE-OP-008 |
| Q-OP-17 | Route | **`/account/account-outstanding/payable`** (named in Q-OR-17) | Q-OR-17 | FE-OP-001/011 |
| Q-OP-18 | Payables in expansion | APPROVED, PENDING_APPROVAL, REVISION_REQUESTED, not deleted; Doc Date ascending | Q-OR-18 | FE-OP-007, requires-sa |
| Q-OP-19 | Purchases listed | **APPROVED** (incl. auto-approved), not deleted, Balance > 0. Draft / Pending / Revision-requested / Rejected Purchases not listed. (Sale's "not provisional" has no Purchase equivalent and is dropped.) | Q-OR-19 | requires-sa |
| Q-OP-20 | Permission | Leaf **`outstanding-payable`** (VIEW / PRINT / EXCEL); links need `purchase` VIEW / `payable` VIEW, else plain text; no catalog change | Q-OR-20 | FE-OP-001/004, requires-sa |
| Q-OP-21 | Line summary | `line_count` + first line's `stone_code_snapshot`, "+{k}" for more distinct codes | Q-OR-21 | FE-OP-006, requires-sa |
| Q-OP-22 | KPI cards | None | Q-OR-22 | FE-OP-005 |

## New questions (mapping breaks) — defaults adopted

| ID | Question | Adopted default | Alternatives | Affects |
|---|---|---|---|---|
| Q-OP-23 | **Data path.** Sale / Receivable live in `backend-api-inventory`, so O/S Receivable reads its own schema (ADR-0063 D1). Purchase / Payable live in `backend-api-master` (`partner` schema, ADR-0042 / ADR-0061), while ADR-0052 D1 places Account Outstanding in `backend-api-inventory`. | Follow the parent's SA scope: the report is served by **`backend-api-inventory` at `/api/inventory/v1/os-payable`** with the same three GETs and shapes as O/S Receivable (field names mapped), called through `@/lib/inventory-client`; **how inventory obtains Purchase / Payable data is SA's decision** (ADR-0064). If SA instead places it in `backend-api-master` (tRPC), the frontend follows that contract with the same row / summary / history field names and no UI change. | Report in `backend-api-master` next to Purchase / Payable (master tRPC client, like Purchase Outstanding). | FE-OP-004, FE-OP-010, requires-sa |
| Q-OP-24 | **Live refresh.** O/S Receivable needs no wiring because `sale` / `receivable` notifications invalidate `INVENTORY_QUERY_KEY`. `payable` / `purchase` notifications invalidate only master tRPC keys (`notifications/api.ts`). | `invalidateForNotification` also invalidates the O/S Payable root key on **any** `payable` notification and on `purchase` notifications (approve / reject / revise / delete change what is outstanding). Manual Refresh stays. | Refresh button only (stale until refreshed). | FE-OP-010 |

## Owner answers

Approved by the owner request of 2026-12-01 (mirror of O/S Receivable, start immediately); no separate answers. Q-OP-23 / Q-OP-24 defaults adopted under that instruction.

- Q-OP-11 (Start → Due on Doc date) is **superseded** by revision 2 (2026-12-07): Due-date range with presets and settled Purchases in range — see [TODO revision 2](../../../task/todo/os-payable.md) and [ui-spec Revision 2 delta](ui-spec.md#revision-2-delta-approved-2026-12-07-todo-fe-op-013018).
