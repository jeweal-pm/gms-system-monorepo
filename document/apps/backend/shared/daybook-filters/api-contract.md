# API contract: Daybook filters, status counts and sort (SA revision 1)

Feature `daybook-filters`, [ADR-0065](../../../../adr/0065-daybook-filters-counts-and-sort.md), decisions [SA-DBK-01…16](decisions.md). Consuming frontend items: the ui-spec FE items in [daybook-filters TODO](../../../../task/todo/daybook-filters.md) (pending). Backend items: BE-DBK-001…007.

All changes are **additive**. Unless stated otherwise, list outputs are unchanged.

## Common types

```ts
type DocStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";
type DaybookSort = "newest" | "oldest";          // default "newest"
type IsoDate = string;                            // YYYY-MM-DD, inclusive, compared with doc_date

/** Added to every Daybook list input (master: tRPC input object; inventory: query string). */
type DaybookListFields = {
  statuses?: DocStatus[];  // 1..5 unique (quotation enum also allows "CANCELLED"); absent = all
                           // inventory: one comma-separated param, e.g. statuses=PENDING_APPROVAL,REVISION_REQUESTED
  sort?: DaybookSort;      // default "newest"
  from?: IsoDate;          // added where missing; to >= from; span <= 366 days
  to?: IsoDate;
};

/** Counts input (both services). */
type DaybookCountsInput = {
  from?: IsoDate;          // omitted (with `to`) = "All time" (ui-spec Q-DB-04, SA Q-DBK-02)
  to?: IsoDate;            // when both are given: to >= from; span <= 366 days
  /* + the document's party key, optional (see tables) */
};

type DaybookCounts = {
  counts: Record<DocStatus, number>; // every key present, zero-filled
  total: number;                      // sum of counts
};
```

Rules shared by every list:

- Filter order: `deleted` (default false) → `NOT provisional` (sale, load-to-stock) → quotation `status <> 'CANCELLED'` unless the statuses name it → party → `doc_date BETWEEN from AND to` → `status = ANY(statuses)` (or the legacy `status`) → `q` (unchanged per document) → keyset.
- Order: `newest` = `doc_date DESC, created_at DESC, id DESC`; `oldest` = `doc_date ASC, created_at ASC, id ASC`. Stock Adjustment uses `doc_date, id` in both directions.
- Page: `limit` unchanged (1…50, default 50). Reads `limit + 1` rows; `nextCursor` is null on the last page.
- Cursor (opaque base64url JSON): master `{d, c, i, v:1, o?:"a"}`, inventory `{d, c, i, o?:"a"}` (adjustment `{d, i, o?:"a"}`). `o` absent = newest. Its direction must equal `sort`, otherwise the cursor is invalid.
- `status` and `statuses` together → validation error (`statuses`/`conflict`).
- Existing list `total` (quotation, engine documents, payable, receivable) keeps its meaning: the count for the same filters without the cursor.

## backend-api-master (tRPC, `/api/master/trpc`, `masterTrpc` client)

### `<router>.list`: input additions

| Router | Schema (file) | Party key (existing) | Added fields |
|---|---|---|---|
| `quotation` | `quotationListSchema` (`quotation/quotation.schemas.ts`) | `customerId` | `statuses`, `sort`; range rule on `from`/`to` |
| `reserve`, `memoOut`, `memoOutReturn`, `memoReceive`, `memoReturn` | `memoReceiveListSchema` aliases (`trade-document/memo-schemas.ts`, built from `documentListFields`) | `partyId` | `statuses`, `sort`; range rule |
| `purchaseOrder` | `purchaseOrderListSchema` | `partyId` | `statuses`, `sort`; range rule |
| `purchase` | `purchaseListSchema` (range rule exists) | `partyId` | `statuses`, `sort` |
| `payable` | `payableListSchema` (range rule exists) | `vendorId` | `statuses`, `sort` (**and** no legacy `status`: payable never had one) |

Output: unchanged. Items already carry `id, docNo, docDate, status, <customerName|vendorName>, currency, grandTotal, review / reviewAction+reviewNote, …`; `nextCursor` now encodes the direction.

Example (Reserve, This month, one customer, Awaiting chips, oldest first):

```ts
masterTrpc.reserve.list.useInfiniteQuery({
  limit: 50, from: "2026-12-01", to: "2026-12-31", partyId: "<uuid>",
  statuses: ["PENDING_APPROVAL", "REVISION_REQUESTED"], sort: "oldest",
}, daybookQueryOptions);
```

### `<router>.daybookCounts`: new query

| Router | Procedure | Grant | Input (strict) |
|---|---|---|---|
| `quotation` | `quotation.daybookCounts` | `quotation:VIEW` | `{ from?, to?, customerId? }` |
| `reserve` | `reserve.daybookCounts` | `reserve:VIEW` | `{ from?, to?, partyId? }` |
| `memoOut` | `memoOut.daybookCounts` | `memo-out:VIEW` | `{ from?, to?, partyId? }` |
| `memoOutReturn` | `memoOutReturn.daybookCounts` | `memo-out-return:VIEW` | `{ from?, to?, partyId? }` |
| `memoReceive` | `memoReceive.daybookCounts` | `memo-receive:VIEW` | `{ from?, to?, partyId? }` |
| `memoReturn` | `memoReturn.daybookCounts` | `memo-return:VIEW` | `{ from?, to?, partyId? }` |
| `purchaseOrder` | `purchaseOrder.daybookCounts` | `purchase-order:VIEW` | `{ from?, to?, partyId? }` |
| `purchase` | `purchase.daybookCounts` | `purchase:VIEW` | `{ from?, to?, partyId? }` |
| `payable` | `payable.daybookCounts` | `payable:VIEW` | `{ from?, to?, vendorId? }` |

Output: `DaybookCounts`. Wiring: `permitted(menu, "VIEW").use(withFieldErrors(schema)).input(schema).query(…domainCall(() => service.daybookCounts(input)))`. Engine documents implement it once in `TradeDocumentEngine.daybookCounts`; quotation and payable call the shared helper.

```ts
masterTrpc.purchase.daybookCounts.useQuery({ from: "2026-12-01", to: "2026-12-31" }, { staleTime: 15_000 });
// → { counts: { DRAFT: 3, PENDING_APPROVAL: 2, REVISION_REQUESTED: 1, APPROVED: 14, REJECTED: 0 }, total: 20 }
```

Errors (tRPC `data.domainCode`): `PERMISSION_DENIED` (403), `VALIDATION_ERROR` (400, `data.fieldErrors[{path, code}]`). See [error-handling](error-handling.md).

## backend-api-inventory (Hono REST, `/api/inventory/v1`, `inventoryRequest`)

### `GET /<path>`: query additions

| Path | Party key | Added parameters | Output additions |
|---|---|---|---|
| `/sale` | `customerId` (**new**) | `statuses`, `sort`, `from`, `to`, `customerId` | none |
| `/receivable` | `customerId` (existing) | `statuses`, `sort` | none |
| `/load-to-stock` | `vendorId` (**new**) | `statuses`, `sort`, `from`, `to`, `vendorId` | items + `grandTotal: string` (total cost, company currency, 2 dp) + `currency: string` (ISO 4217) |
| `/merge-split` | none | `statuses`, `sort`, `from`, `to` | none |
| `/stock-adjustment` | none | `statuses`, `sort`, `from`, `to` | none |
| `/stock-transfer-location` | none | `statuses`, `sort`, `from`, `to` | none |

Example: `GET /api/inventory/v1/sale?from=2026-12-01&to=2026-12-31&customerId=<uuid>&statuses=DRAFT,REJECTED&sort=oldest&limit=50`

### `GET /<path>/daybook-counts`: new

| Path | Grant | Query (strict) |
|---|---|---|
| `/sale/daybook-counts` | `sale:VIEW` | `from?`, `to?`, `customerId?` |
| `/receivable/daybook-counts` | `receivable:VIEW` | `from?`, `to?`, `customerId?` |
| `/load-to-stock/daybook-counts` | `load-to-stock:VIEW` | `from?`, `to?`, `vendorId?` |
| `/merge-split/daybook-counts` | `merge-split:VIEW` | `from?`, `to?` |
| `/stock-adjustment/daybook-counts` | `stock-adjustment:VIEW` | `from?`, `to?` |
| `/stock-transfer-location/daybook-counts` | `stock-transfer-location:VIEW` | `from?`, `to?` |

Response `200 application/json` `DaybookCounts`. The route must be registered **before** `/<path>/:id` (otherwise `uuidParam` answers 404). Errors: `401` (no session), `403 PERMISSION_DENIED`, `400 VALIDATION_ERROR {fieldErrors[{path, code}]}`.

## Counts statement (reference)

```sql
-- master (Prisma groupBy, equivalent SQL)
SELECT status, count(*)::int FROM partner.<doc_table>
WHERE deleted_at IS NULL [AND status <> 'CANCELLED']          -- quotation only
  [AND doc_date >= $from] [AND doc_date <= $to] [AND <party>_id = $party]
GROUP BY status;

-- inventory ($queryRaw via platform/daybook.ts)
SELECT h."status", count(*)::int AS "n" FROM "inventory"."<table>" h
WHERE h."deleted_at" IS NULL [AND NOT h."provisional"]        -- sale, load_to_stock
  [AND h."doc_date" >= $from::date] [AND h."doc_date" <= $to::date] [AND h."<party>_id" = $party::uuid]
GROUP BY h."status";
```

The service maps rows to the zero-filled record and ignores unknown statuses (defensive; none exist).

## Compatibility and frontend notes

- ui-spec name mapping (data-fetching R-1…R-3): `docDateFrom`/`docDateTo` → `from`/`to`; `partyId` → each list's party key (table above); first-page `total` → `sum(counts[s] for s in statuses)` or `counts.total` (SA-DBK-17); `daybookPrint` → not provided, print the loaded rows (SA-DBK-11).
- `daybookInput()` becomes `daybookInput(filters)` in the frontend (owner of that change: frontend). The query key changes with the filters, so a cursor is never reused across sort directions.
- The Daybook stops sending `deleted` (SA-DBK-12); the default stays `false`.
- Counts query key: `[<router or path>, "daybookCounts", {from, to, party}]`; invalidate together with the list on save / delete / restore / approve / notification hints (as the list today).
- Print (SA-DBK-11): build rows from the loaded list pages; field names per document: `customerName` (quotation, reserve, memo out, memo out return, sale, receivable), `vendorName` (memo receive, memo return, purchase order, purchase, payable, load to stock).
