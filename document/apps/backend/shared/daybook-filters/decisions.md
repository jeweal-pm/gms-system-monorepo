# SA decisions: Daybook filters, status counts and sort, SA revision 1

- Feature ID / SA revision / source UI: `daybook-filters` / **1** / UI revision 1 ([ui-spec](../../../frontend/daybook-filters/ui-spec.md), [data-fetching](../../../frontend/daybook-filters/data-fetching.md) R-1…R-3; **pending-review**, written in parallel; source images `327.png`, `328.png`, `329.png`)
- Status: **approved** (SA revision 1, owner 2026-12-04)
- Approval evidence: owner chat 2026-12-04 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0065, all defaults Q-DB-01…10, Q-DBK-01…03 accepted). The owner decisions of 2026-12-04 (relayed by the parent) define the requirement only and do not approve this bundle.
- ADR: [ADR-0065](../../../../adr/0065-daybook-filters-counts-and-sort.md) (Proposed)
- Services: `backend-api-master` (9 documents) and `backend-api-inventory` (6 documents). The bundle is shared because one rule set applies to both. Each service keeps its own schema, helper and routes; see [architecture](architecture.md).
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: `document/diagram/daybook-filters-flow.md` (ui-spec, pending). TODO: [task/todo/daybook-filters.md](../../../../task/todo/daybook-filters.md).
- Inspected (2026-12-04): `frontend/src/features/trade-document/document-api.tsx` (`DocumentDaybook`, `daybookInput`, `daybookState`) and every `use*Daybook` / `*.list.useInfiniteQuery` hook; `backend-api-master/src/{trade-document/document-engine.ts, quotation/quotation.{schemas,service}.ts, payable/payable.{schemas,service}.ts, purchase/purchase.schemas.ts, purchase-order/purchase-order.schemas.ts, trade-document/memo-schemas.ts, common/cursor.ts, master/router.ts}`; `backend-api-inventory/src/{app.ts, platform/{db,http}.ts, modules/{sale,receivable,load-to-stock,merge-split,stock-adjustment,stock-transfer-location}/{schemas,read,routes}.ts}`; both `prisma/schema.prisma` (list, party and status indexes). ADR-0045, ADR-0050, `tech-stack.md`, `infra/capacity.md`.

## Owner requirement (2026-12-04, via the parent)

1. Every document page with a Daybook gets the new Daybook.
2. Filters: period (This month default; presets by ui-spec; sent as `from`/`to`), party, sort (Newest default / Oldest by doc date then doc no), multi-select status chips (Reject, Awaiting = pending/revise, Approve, Draft).
3. Chip counts from the backend for the period and party, all matching documents, cancelled excluded; one grouped bounded COUNT preferred.
4. Print: one-page table of the selected documents (Doc No., date, party, status, grand total + currency); minimal backend change.
5. Active/Deleted toggle removed from the Daybook (frontend only).

## Scope

The documents were enumerated from `DocumentDaybook` usages, 15 in total. This is more than the owner's "at least" list: Stock Adjustment and Stock Transfer Location also render the Daybook.

| # | Document | Service / router or path | Menu (VIEW) | List today: period / party / status / sort | Party filter (name) | Print fields today |
|---|---|---|---|---|---|---|
| 1 | Quotation | master `quotation.list` | `quotation` | from/to ✓, `customerId` ✓, `status` single, desc | `customerId` | all ✓ (`customerName`) |
| 2 | Reserve | master `reserve.list` (engine) | `reserve` | from/to ✓, `partyId` ✓, `status`, desc | `partyId` (customer) | all ✓ |
| 3 | Memo Out | master `memoOut.list` (engine) | `memo-out` | same as 2 | `partyId` (customer) | all ✓ |
| 4 | Memo Out Return | master `memoOutReturn.list` (engine) | `memo-out-return` | same as 2 | `partyId` (customer) | all ✓ |
| 5 | Memo Receive | master `memoReceive.list` (engine) | `memo-receive` | same as 2 | `partyId` (vendor) | all ✓ (`vendorName`) |
| 6 | Memo Return | master `memoReturn.list` (engine) | `memo-return` | same as 2 | `partyId` (vendor) | all ✓ |
| 7 | Purchase Order | master `purchaseOrder.list` (engine) | `purchase-order` | same as 2 | `partyId` (vendor) | all ✓ |
| 8 | Purchase | master `purchase.list` (engine) | `purchase` | same as 2, range ≤ 366 d ✓ | `partyId` (vendor) | all ✓ |
| 9 | Payable | master `payable.list` | `payable` | from/to ✓ (≤ 366 d), `vendorId` ✓, **no status**, desc | `vendorId` | all ✓ |
| 10 | Sale | inventory `GET /sale` | `sale` | **no period**, **no party**, `status`, desc | `customerId` (new) | all ✓ |
| 11 | Receivable | inventory `GET /receivable` | `receivable` | from/to ✓ (≤ 366 d), `customerId` ✓, `status`, desc | `customerId` | all ✓ |
| 12 | Load to Stock | inventory `GET /load-to-stock` (in `app.ts`) | `load-to-stock` | **no period**, **no party**, `status`, desc | `vendorId` (new) | **no amount / currency** → added |
| 13 | Merge / Split | inventory `GET /merge-split` | `merge-split` | **no period**, `status`, `mode`, desc | none (no party) | no party / amount (by design) |
| 14 | Stock Adjustment | inventory `GET /stock-adjustment` | `stock-adjustment` | **no period**, `status`, desc on `(doc_date, id)` | none (location document) | no party / amount (by design) |
| 15 | Stock Transfer Location | inventory `GET /stock-transfer-location` | `stock-transfer-location` | **no period**, `status`, desc | none | no party / amount (by design) |

All 15 use the statuses `DRAFT`, `PENDING_APPROVAL`, `REVISION_REQUESTED`, `APPROVED`, `REJECTED`. Quotation also has `CANCELLED`, which the Daybook never shows.

## Decisions

| ID | Decision |
|---|---|
| SA-DBK-01 | **Reuse, do not replace.** Each document keeps its `list` procedure/route, output shape, default order and `limit` (≤ 50). The Daybook inputs are optional additions; current callers are unaffected. |
| SA-DBK-02 | **Shared helper per service:** master `backend-api-master/src/common/daybook.ts`, inventory `backend-api-inventory/src/platform/daybook.ts`. Each holds the input fields, range check, direction-aware cursor, ORDER BY / keyset fragment and grouped count. The engine, quotation, payable and the six inventory read modules call it, with no per-router copies. |
| SA-DBK-03 | **`statuses`** = multi-select of the document's own status enum (1…5 unique values; quotation may also send `CANCELLED`, accepted for completeness but never sent by the Daybook). Master: JSON array. Inventory: comma list in one query parameter (`queryObject` rejects repeated keys). Absent = all statuses. The existing single `status` stays. Sending both is `VALIDATION_ERROR {path:"statuses", code:"conflict"}`. With no chip on, the frontend omits `statuses` (all); "chips all off = empty list" is ui-spec's call and needs no backend value. |
| SA-DBK-04 | **`sort`** = `newest` (default, today's order) or `oldest`. Keyset `(doc_date, created_at, id)` in both directions; Stock Adjustment `(doc_date, id)`. The existing DESC B-tree indexes serve ASC by backward scan, so no index is added. |
| SA-DBK-05 | **Cursor carries its direction.** Master: the existing `{d,c,i,v:1}` plus optional `o:"a"` for oldest (absent = newest, so today's cursors stay valid). Inventory: the existing `{d,c,i}` (adjustment `{d,i}`) plus optional `o:"a"`. A cursor whose direction differs from `sort` is `VALIDATION_ERROR {path:"cursor", code:"invalid"}`. |
| SA-DBK-06 | **"then doc no" = creation order within a date.** Numbers are issued at create (max + 1 under the numbering lock) in the same transaction that sets `created_at`. Within one `doc_date` the existing tie-break `created_at` therefore follows the number. Exception: a document whose date is edited after save keeps its number (Q-DBK-01). |
| SA-DBK-07 | **`from` / `to` on every list** (ISO dates, inclusive, on `doc_date`). Shared rule: `to < from` → `{path:"to", code:"before_from"}`, span > 366 days → `{path:"to", code:"range_too_long"}` (Purchase / Payable / Receivable rule, now uniform). Either date may be omitted on lists (open-ended, today's behaviour). |
| SA-DBK-08 | **Party filter** uses each list's existing name: quotation/receivable `customerId`, engine documents `partyId`, payable `vendorId`. New: sale `customerId`, load-to-stock `vendorId`. Merge/Split, Stock Adjustment and Stock Transfer have no party and accept none (ui-spec hides the party control there). |
| SA-DBK-09 | **Status counts are a separate read** (answers ui-spec R-2): master `<router>.daybookCounts` (query) / inventory `GET /<path>/daybook-counts`. Input: optional `from`, `to` (SA-DBK-07 rules; omitted = "All time", ui-spec Q-DB-04) and the optional party. One `GROUP BY status` statement. It excludes `deleted_at IS NOT NULL`, `provisional` (sale, load-to-stock) and `CANCELLED` (quotation). It ignores `q`, `statuses`, `sort`, `cursor` and `mode`. Output `{ counts: {DRAFT, PENDING_APPROVAL, REVISION_REQUESTED, APPROVED, REJECTED}, total }`, zero-filled. |
| SA-DBK-10 | **Chip mapping (frontend):** Reject = `REJECTED`; Awaiting = `PENDING_APPROVAL` + `REVISION_REQUESTED`; Approve = `APPROVED`; Draft = `DRAFT`. With approval OFF only `APPROVED` rows exist (auto-approved); ui-spec decides whether to hide the empty chips (`useApprovalSetting` is already available). |
| SA-DBK-11 | **Print from loaded rows, no `byIds`** (answers ui-spec R-3: not needed, because Select all = loaded rows only, Q-DB-10). Every party document's list row already has `docNo`, `docDate`, party name, `status`, `grandTotal`, `currency` (payable/receivable/sale/master names differ: `customerName` / `vendorName`). **Load to Stock** list items add `grandTotal` (= `total_cost_base`, company currency, `toFixed(2)`) and `currency` (= `currency_code`, the company currency at save). Merge/Split, Stock Adjustment and Stock Transfer print without party or amount (ui-spec columns). Print selection is limited to loaded rows; ui-spec caps a print at 100 rows (Q-DB-10). The PRINT grant (Q-DB-06) is a frontend gate: the data is already readable with VIEW, so no server print read exists to guard. The frontend may refetch the loaded pages before printing if fresher data is wanted. |
| SA-DBK-12 | **Deleted toggle** is removed in the frontend only. The backend `deleted` flag stays on every list (ADR-0045 D9, restore paths, tests). The Daybook stops sending it (default = not deleted). |
| SA-DBK-13 | **Authorization unchanged:** list and counts both need `<menu>:VIEW`. The grant is checked before input validation and before any query. No new menu or action. |
| SA-DBK-14 | **No migration.** Every filter is served by an existing index: list indexes `(doc_date DESC, created_at DESC, id DESC)` (partial on `deleted_at IS NULL` in inventory), party indexes `(<party>_id, doc_date DESC)` on every party table, and quotation's `status` list index. |
| SA-DBK-15 | **Stock Adjustment list:** replace the whole-table `counts` CTE over `stock_adjustment_line` with a `LEFT JOIN LATERAL (SELECT count(*) … WHERE adjustment_id = h.id)` so the page reads only its own lines. Output is unchanged. |
| SA-DBK-17 | **Filtered total without an extra count** (answers the ui-spec R-1 `total` need): the list filters are period + party + statuses, and the counts use the same period + party. So the "{n} documents" number = the sum of `counts[s]` over the selected statuses (or `counts.total` when none is selected). No list gains a new `total`; the existing `total` on quotation, the engine documents, payable and receivable stays. |
| SA-DBK-16 | **Capacity:** no container, cache, worker, pool or package. Counts are one indexed statement per (document, period, party), with a suggested 15 s stale time and invalidated with the list. Infra / DevOps: none. |

## Mapping to the ui-spec needs (data-fetching R-1…R-3, UI rev 1)

| ui-spec need / proposal | SA answer |
|---|---|
| R-1 `docDateFrom` / `docDateTo` | Use the existing names `from` / `to` (inclusive ISO dates). The frontend computes the Asia/Bangkok calendar dates. |
| R-1 `partyId` | Use each list's existing key: `customerId` (quotation, sale, receivable), `partyId` (7 engine documents), `vendorId` (payable, load to stock). |
| R-1 `statuses`, `sort` | As proposed (SA-DBK-03/04). Inventory sends `statuses` as a comma list. |
| R-1 `total` on the first page | Derived from counts (SA-DBK-17); no new list count. |
| R-2 counts on the first page or a sibling query | Sibling query `daybookCounts` (SA-DBK-09). |
| R-3 `daybookPrint({ids ≤ 100})` | Not added (SA-DBK-11). The frontend prints the loaded rows; Load to Stock rows gain `grandTotal` / `currency` (Q-DB-05). Stock Adjustment, Merge/Split and Stock Transfer have no total. |
| Q-DB-04 period "All time" | Supported: `from`/`to` omitted (Q-DBK-02). Other presets ≤ 366 days. |
| Q-DB-06 PRINT grant | Frontend gate only (SA-DBK-11). |
| Indexes `(deleted_at, doc_date, party_id, status)` | Existing list and party indexes suffice (SA-DBK-14, [database-diagram](database-diagram.md)). |

## Open questions (owner; defaults apply if unanswered)

| ID | Question | Default (SA) |
|---|---|---|
| Q-DBK-01 | "Oldest by doc date then doc no": is creation order within a date acceptable, given that a document whose date was edited after save can sort out of number order? | **Yes**, creation order (SA-DBK-06). An exact doc-no tie-break needs a new index on 15 tables and a numeric-aware key. |
| Q-DBK-02 | ui-spec Q-DB-04 proposes "All time" (no range). Is an exact all-time count acceptable? | **Yes**. Omitted `from`/`to` count every non-deleted document of one type in one statement. That is the same cost class as the unbounded `total` that quotation, the engine documents, payable and receivable already compute on every list page. PF-DBK-05 measures it; if it is over target, a follow-up can switch "All time" to a capped count. Explicit ranges stay ≤ 366 days. |
| Q-DBK-03 | Should the status counts also follow the Daybook search text (`q`), if ui-spec adds a search? | **No**. Counts follow the period and party only (owner decision 3). |
