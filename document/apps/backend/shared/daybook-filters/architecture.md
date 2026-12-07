# Architecture: Daybook filters, status counts and sort (SA revision 1)

[Decisions](decisions.md) · [api-contract](api-contract.md) · [ADR-0065](../../../../adr/0065-daybook-filters-counts-and-sort.md)

## Boundaries

There is no new service, route group, schema or container. Each document's owning service extends its own list and adds one counts read:

| Service | Owned schema | Documents | Transport |
|---|---|---|---|
| `backend-api-master` (NestJS + tRPC) | `partner` | quotation, reserve, memo out, memo out return, memo receive, memo return, purchase order, purchase, payable | `/api/master/trpc` (Nginx → api-master) |
| `backend-api-inventory` (Hono) | `inventory` | sale, receivable, load to stock, merge/split, stock adjustment, stock transfer location | `/api/inventory/v1` (Nginx → inventory) |

There are no cross-service calls. Party filters compare the stored `<party>_id` (snapshot names are already on the headers). The party picker data comes from the existing customer / vendor lists.

## Module layout

### backend-api-master

- **New** `src/common/daybook.ts`:
  - `DAYBOOK_SORTS`, `daybookListFields(statusEnum)` → `{ statuses, sort }` zod fields; `refineDaybookRange` (`before_from`, `range_too_long`, 366 days; reuse the Payable rule, then point Payable / Purchase at it); `refineStatusConflict`.
  - `daybookCountsSchema(partyKey?)` → strict `{ from?, to?, [partyKey]? }` with the range rule.
  - `encodeDaybookCursor({docDate, createdAt, id}, sort)` / `decodeDaybookCursor(value, sort)` → `{d,c,i,v:1,o?:"a"}`; a direction mismatch is `cursor invalid`.
  - `daybookKeyset(sort, after)` → Prisma `OR` (lt for newest, gt for oldest); `daybookOrderBy(sort)`.
  - `countByStatus(delegate, where)` → `groupBy({ by: ["status"], where, _count: { _all: true } })` → zero-filled `DaybookCounts`.
- `trade-document/document-engine.ts`: `documentListFields` gains `statuses` and `sort`, plus the range rule on the object schemas. `list()` uses the helper for where/order/cursor. New `daybookCounts(input)` on `TradeDocumentEngine` (party column from the adapter). Each of the 7 services exposes `daybookCounts` as a pass-through, like `list`.
- `quotation/quotation.{schemas,service}.ts`, `payable/payable.{schemas,service}.ts`: same changes with their own party keys. Quotation keeps the `CANCELLED` exclusion in both list and counts.
- `master/router.ts` (**parent-serialized**): add `daybookCounts` to the 9 routers.

### backend-api-inventory

- **New** `src/platform/daybook.ts`:
  - zod query fields: `statuses` (comma list → unique enum array, ≤ 5), `sort`, `from`, `to`, range and conflict refinements; `daybookCountsQuery(partyKey?)`.
  - cursor encode/decode with `o`, both the 3-key and the 2-key (adjustment) forms.
  - SQL fragments: `daybookFilters(h, query, {party?, provisional?})`, `daybookKeyset(sort, cursor, {createdAt: boolean})`, `daybookOrder(sort, {createdAt})` (only `Prisma.raw("ASC"|"DESC")` from a closed enum; no user text in raw SQL).
  - `countByStatus(db, tableSql, filters)` → one `GROUP BY` statement → zero-filled result.
- `modules/{sale,receivable,load-to-stock,merge-split,stock-adjustment,stock-transfer-location}/{schemas,read}.ts`: list uses the helper; new `daybookCounts(db, query)` per module.
- Routes: `modules/*/routes.ts` for five modules; Load to Stock routes live in `src/app.ts` (**parent-serialized** as the composition file). `/<path>/daybook-counts` is registered before `/<path>/:id`.
- Load to Stock list SELECT adds `total_cost_base::text`, `currency_code` → `grandTotal` (2 dp), `currency`.
- Stock Adjustment list: replace the whole-table `counts` CTE with `LEFT JOIN LATERAL (SELECT count(*)::int … WHERE l.adjustment_id = h.id) c ON true`.

## Query plans (expected)

| Read | Plan | Bound |
|---|---|---|
| List newest/oldest, period only | Index range scan on `<t>_list_idx` within `doc_date` range (forward for newest, backward for oldest); status/q as filter; `LIMIT 51` | ≤ 51 rows returned; scanned rows ≤ rows in period (≤ 366 days of one type) |
| List + party | `<t>_customer_idx` / `_vendor_idx` (`party, doc_date DESC`) range, incremental sort on `created_at, id` | as above, narrower |
| Counts | Same index range scan (index-only not guaranteed: `status`, `deleted_at` heap reads) → HashAggregate on ≤ 6 groups | one statement; ≤ period rows |
| Counts "All time" | Full scan of the partial list index (or a seq scan on small tables) → HashAggregate | one statement; ≤ non-deleted rows of one type, the same class as today's list `total` (PF-DBK-05) |
| Existing `total` | Unchanged (same filters) | unchanged |

Volume estimate (to verify with PF-DBK checks on the seed): a few thousand headers per document type per year. A one-year count reads a few thousand index entries, which takes milliseconds. A `statement_timeout` is not added; the reads are of the same class as today's `total` count.

## Transactions, timeouts, retries

Read-only, single statements, no transaction. The existing pool / client timeouts apply (master pool 5, connect 2 s; inventory pool 5). Retries are frontend-side for transient errors only (`retryTransient`), as today.

## Capacity (4 GB RAM / 2 vCPU)

No new memory structures; result sets ≤ 51 rows or ≤ 6 groups. One counts request per Daybook mount and per period/party change (stale time 15 s). Container limits (api-master 0.25 vCPU / 384 MiB, inventory 0.20 vCPU / 256 MiB) and pools are unchanged. Infra / DevOps: none.

## Frontend integration notes (for the frontend owner)

- `daybookInput()` → `daybookInput({period, party, statuses, sort})`. Inventory hooks pass the same filters into `queryKey` and `inventoryRequest` query (comma-join `statuses`).
- A counts hook per document (`<doc>.daybookCounts` / `GET …/daybook-counts`), with its key independent of the chips and sort.
- Print uses the loaded rows; Load to Stock rows now include `grandTotal` and `currency`.
- The "{n} documents" number is the sum of the selected statuses' counts (SA-DBK-17).
