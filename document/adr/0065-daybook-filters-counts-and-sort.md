# ADR-0065: Daybook filters, status counts and sort on every document list

- Status: Accepted (owner 2026-12-04)
- Date: 2026-12-04
- Feature / source UI revision: `daybook-filters` / UI revision 1 ([ui-spec](../apps/frontend/daybook-filters/ui-spec.md), pending-review, written in parallel)
- SA revision: 1 (pending-review)
- Deciders: owner; approval pending
- Approval evidence: none
- Supersedes / related ADRs: amends the list contracts of [ADR-0032](0032-quotation-backend-in-master-service.md), [ADR-0033](0033-memo-documents-in-master-service.md), [ADR-0034](0034-memo-receive-approval-and-memo-stock.md), [ADR-0036](0036-reserve-document.md), [ADR-0041](0041-purchase-order-document.md), [ADR-0042](0042-purchase-document-and-stock-deduction.md), [ADR-0052](0052-load-to-stock-in-backend-api-inventory.md), [ADR-0054](0054-sale-document.md), [ADR-0059](0059-stock-adjustment-document.md), [ADR-0060 merge/split](0060-merge-split-own-stock.md), [ADR-0060 stock transfer](0060-stock-transfer-location-document.md), [ADR-0061](0061-payable-document.md), [ADR-0062](0062-receivable-document.md); keeps [ADR-0045](0045-transaction-document-soft-delete.md) D9 (`deleted` flag) and [ADR-0050](0050-approval-setting-draft-send-to-approve.md) D6 (Daybook row = latest status).

## Context

Owner decisions of 2026-12-04 redesign the shared right-rail Daybook
(`frontend/src/features/trade-document/document-api.tsx` `DocumentDaybook`) on every
document page. The new Daybook filters by period (default This month, sent as `from`/`to`),
party (customer or vendor), sort (Newest default / Oldest by document date then document
number) and a multi-select of status chips (Reject, Awaiting = pending or revise, Approve,
Draft). The chips show counts that must come from the backend: counts for the current period
and party across all matching documents, cancelled excluded. A Print action prints a
one-page table of selected documents (Doc No., date, party, status, grand total + currency).
The Active/Deleted toggle is removed from the Daybook.

The Daybook appears on 15 document pages (enumerated from code, see the
[SA bundle](../apps/backend/shared/daybook-filters/decisions.md#scope)):

| Service | Documents (router / path) |
|---|---|
| `backend-api-master` (tRPC `/api/master/trpc`) | `quotation`, `reserve`, `memoOut`, `memoOutReturn`, `memoReceive`, `memoReturn`, `purchaseOrder`, `purchase`, `payable` |
| `backend-api-inventory` (Hono REST `/api/inventory/v1`) | `sale`, `receivable`, `load-to-stock`, `merge-split`, `stock-adjustment`, `stock-transfer-location` |

Today every list is a keyset page newest first on `(doc_date, created_at, id)` (stock
adjustment: `(doc_date, id)`) with one optional `status`. Period and party filters exist on
some lists only, and no list returns per-status counts. Every needed index already exists.

## Decision

1. **One shared Daybook helper per service** (master `src/common/daybook.ts`, inventory
   `src/platform/daybook.ts`). Each provides the input fields, a range check, a direction-aware
   keyset cursor, the ORDER BY and the grouped count, so all 15 lists behave the same.
2. **List input additions (additive, backward compatible)** for every Daybook list:
   `statuses` (multi-select of the document's own statuses; tRPC JSON array, REST comma list),
   `sort` (`newest` default | `oldest`), `from`/`to` where missing (sale, load-to-stock,
   merge-split, stock-adjustment, stock-transfer-location) and the party filter where missing
   (sale `customerId`, load-to-stock `vendorId`). Existing names stay (`customerId`,
   `partyId`, `vendorId`). The existing single `status` remains; sending both `status` and
   `statuses` is a validation error. A range needs `to >= from` and at most 366 days, as on
   Purchase, Payable and Receivable today.
3. **Sort and cursor:** `oldest` reverses the existing keyset to
   `(doc_date ASC, created_at ASC, id ASC)` (stock adjustment `(doc_date ASC, id ASC)`). The
   existing descending B-tree indexes serve both directions (backward scan); no migration.
   The cursor records its direction, and a cursor from the other direction is refused as
   `cursor invalid`. Within one document date, `created_at` stands in for the document number,
   because numbers are issued in creation order under the numbering lock. A document whose date
   was edited after save keeps its number, so it can sort out of number order (open question
   Q-DBK-01).
4. **Status counts: a separate read** `<router>.daybookCounts` (master) /
   `GET /<path>/daybook-counts` (inventory), not a field on the first list page. Input:
   optional `from`, `to` (≤ 366 days when both are given; omitted = the ui-spec "All time"
   preset) and the optional party. It runs one `GROUP BY status`
   statement over the period (and party), excluding soft-deleted, provisional and
   `CANCELLED` (quotation) rows. It ignores `q`, `statuses`, `sort` and `cursor`. Output is
   zero-filled per real status plus `total`. The frontend maps the chips (Reject = `REJECTED`,
   Awaiting = `PENDING_APPROVAL` + `REVISION_REQUESTED`, Approve = `APPROVED`,
   Draft = `DRAFT`). All 15 documents share the same five statuses. The filtered
   "{n} documents" total is the sum of the selected statuses' counts, so no list gains a
   new `total`.
5. **Print uses the loaded list rows; no `byIds` endpoint.** Master lists, Sale and
   Receivable already return `docNo`, `docDate`, party name, `status`, `grandTotal` and
   `currency`. Load to Stock adds `grandTotal` (the total cost, company currency, 2 dp) and
   `currency`. Merge/Split, Stock Adjustment and Stock Transfer Location have no party and no
   amount. Their print columns are ui-spec's choice; the backend adds nothing for them.
6. **Deleted toggle:** removed in the frontend only. The backend `deleted` list flag stays
   (ADR-0045 D9; other callers and tests). Counts never include deleted documents.
7. **Authorization unchanged:** list and counts both require the document's `<menu>:VIEW`
   grant (master `permitted(menu,"VIEW")`, inventory `requireGrant(…, "VIEW")`). The grant is
   checked before validation and before any query.
8. **Stock Adjustment list fix (same touch):** the line-count CTE that aggregates the whole
   `stock_adjustment_line` table is replaced by a per-page `LATERAL` count. The result is the
   same, but the statement is now bounded by the page.

Contracts: [api-contract](../apps/backend/shared/daybook-filters/api-contract.md);
diagrams: [sequence](../apps/backend/shared/daybook-filters/sequence-diagram.md),
[database](../apps/backend/shared/daybook-filters/database-diagram.md). No new package;
[tech-stack.md](tech-stack.md) is unchanged.

## Alternatives

- **Counts on the first list page:** rejected. The counts depend only on the period and
  party, but the list also changes with the chips, sort and search. Toggling a chip would
  recount, or the counts would need separate cache rules. Load-more pages would carry dead
  fields.
- **Counts from the loaded rows:** rejected. They would be wrong as soon as more than one page
  exists (owner decision 3).
- **Exact `doc_no` tie-break:** rejected for now. It needs a new
  `(doc_date, doc_no, id)` index on 15 tables, and the text order of `doc_no` is not numeric
  order across numbering formats. Creation order matches the number in the normal case
  (Q-DBK-01).
- **`byIds` print endpoint (cap 100):** rejected as unnecessary. Selection is made from rows
  already loaded, which carry every printed field. It can be added later if printing
  unloaded documents becomes a requirement.
- **Capped "All time" counts (e.g. "10,000+"):** not chosen yet. An exact all-time count of one
  document type is the same cost class as the unbounded list `total` that most lists already
  compute on every page. PF-DBK-05 decides whether a cap is needed (Q-DBK-02).
- **ui-spec R-3 `daybookPrint({ids ≤ 100})`:** not added, because selection is limited to
  loaded rows (ui-spec Q-DB-10), which already hold every printed field.
- **Per-router copies of the logic:** rejected. Fifteen copies would drift. The shared helper
  keeps the rules in one place per service.

## Consequences and capacity

- Compatible: every new input is optional. Existing callers
  (current frontend hooks, Approve Center, pickers) behave the same. The new list range check
  (366 days) affects quotation and the seven engine documents only when both dates are sent;
  no current caller sends a longer range.
- No migration, no backfill, no rollback file. Reverting the code removes the fields.
- Capacity (4 GB RAM / 2 vCPU): no new container, cache, worker or pool. Pools stay as they are
  (master 5 + 1, inventory 5 + 1). One extra indexed `GROUP BY` statement per Daybook mount or
  period/party change (stale time 15 s, invalidated with the list) is bounded by ≤ 366 days of
  one document type (all non-deleted rows of that type for "All time"). A list page is still one statement of `limit + 1` ≤ 51 rows (plus the
  existing `total` count where it already exists). Stock Adjustment list cost drops (point 8).
- Infra / DevOps: none (no container, image, network, storage or variable change).

## Acceptance and approval

- Every one of the 15 lists accepts `statuses`, `sort`, `from`/`to` and its party filter
  (where the document has a party). The `oldest` order pages without duplicates or gaps
  across equal dates. A cursor from the other direction is refused.
- Every one of the 15 documents has `daybookCounts` / `daybook-counts`, which returns
  zero-filled counts matching a direct SQL count for the period and party. Deleted,
  provisional and cancelled rows are excluded. Without VIEW the call is refused before any
  query.
- Load to Stock list items carry `grandTotal` and `currency`.
- EXPLAIN on the seed shows index range scans for counts and for `oldest` pages (no seq scan
  on headers). The statement count is one per counts call.
- Covers: this ADR and `document/apps/backend/shared/daybook-filters/*` (SA revision 1),
  backend items BE-DBK-001…007 in [daybook-filters TODO](../task/todo/daybook-filters.md).
  No packages. Stays Proposed until the owner approves SA revision 1.
