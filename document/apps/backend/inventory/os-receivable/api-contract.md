# API contract: inventory / os-receivable

- Source UI revision / SA revision: UI 1 + TODO revision 2 UI delta / **2** (revision 1 approved 2026-12-03; **revision 2 approved 2026-12-07**, [ADR-0063 Revision 2](../../../../adr/0063-os-receivable-report.md#revision-2--due-date-range-and-settled-documents-in-range-accepted-2026-12-07), SA-OR-18…25). Revision 2 changes are marked *(rev 2)*; see "Revision 2 delta" at the end.
- Conventions reused unchanged: [aging-stock api-contract](../aging-stock/api-contract.md) / [stock-card api-contract](../stock-card/api-contract.md) (strict Zod query, `YYYY-MM-DD` dates in Asia/Bangkok, numbered paging, `q` ≤ 100 with `LIKE` escape) and [load-to-stock conventions](../load-to-stock/api-contract.md#conventions) (access cookie JWT, GMS error envelope, decimal strings, `Cache-Control: no-store`).
- Consuming frontend TODO IDs: FE-OR-001 (query / sort keys), FE-OR-003 (options, status counts), FE-OR-004 (client), FE-OR-006 (row, totals), FE-OR-007 (receivables) in [task/todo/os-receivable.md](../../../../task/todo/os-receivable.md).
- Alignment with the UI's assumed contract ([data-fetching](../../../frontend/os-receivable/data-fetching.md)): kept `options`, `rows`, `receivables?saleIds`, the row field names and the bounds. **Changed:** no separate `GET /summary` — the status counts and totals come back inside `rows` (one statement and one report-guard slot per page load instead of two; the shared guard admits only 2 report queries at once across four reports). `receivables` statuses exclude DRAFT as the UI assumed.
- Implemented vs proposed: **everything here is proposed.** Existing APIs used unchanged by the page: `GET /api/inventory/v1/sale/{id}`, `GET /api/inventory/v1/receivable/{id}` (links, their own VIEW checks).

## Conventions (delta)

- Base `/api/inventory/v1/os-receivable`; `GET` only, no body, no CSRF requirement, `Cache-Control: no-store`.
- Permission `outstanding-receivable:VIEW` on every route.
- Money = string, 2 places, half-up. `…Doc` fields are in the Sale's currency; others in the company currency.
- `asOf`, `status`, `overdueDays` are computed by PostgreSQL in the same statement; the client never derives them.
- Lists in the query string are comma-separated (`customerIds=a,b`, `saleIds=a,b`), de-duplicated, each a uuid.

## Operations

| Operation / route | Input / validation | Output | Permission | Errors | Compatibility |
|---|---|---|---|---|---|
| `GET /os-receivable/options` | `OsReceivableOptionsQuery` *(rev 2; was none)* | `OsReceivableOptions` | `outstanding-receivable:VIEW` | 401, 403, 503 `OS_RECEIVABLE_BUSY` / `OS_RECEIVABLE_TIMEOUT` / `MASTER_UNAVAILABLE` | new |
| `GET /os-receivable/rows` | `OsReceivableQuery` | `OsReceivablePage` | same | 401, 403, 422 `VALIDATION_ERROR`, 503 as above | new |
| `GET /os-receivable/receivables` | `saleIds` 1..25 uuids | `OsReceivableHistory` | same | 401, 403, 422, 503 as above | new |

No Excel / export route, no mutation, no new master endpoint (uses master `/reference` through the cached `MasterApi.companyCurrency()`).

## Types

```ts
type Money = string;
type OsReceivableStatus = "OPEN" | "OVERDUE" | "SETTLED";   // (rev 2) SETTLED only appears with a due range
type OsReceivableSort = "dueDate" | "docNo" | "docDate" | "customer" | "amount" | "received" | "balance";

type OsReceivableQuery = {               // strict: unknown keys -> 422
  q?: string;                            // trimmed 1..100; Sale doc no, ref, customer code / name (snapshots), any line stone code
  customerIds?: string;                  // 1..50 uuids
  status?: "all" | "notSettled" | "overdue" | "open" | "dueIn7Days" | "settled";   // (rev 2) default "all" (every listed row; = notSettled without a range)
  dueFrom?: string;                      // (rev 2) YYYY-MM-DD, Sale DUE date >= dueFrom; requires dueTo else {path:"dueTo", code:"required"}
  dueTo?: string;                        // (rev 2) YYYY-MM-DD, due date <= dueTo; requires dueFrom else {path:"dueFrom", code:"required"};
                                         //   dueFrom <= dueTo else {path:"dueTo", code:"before_from"}; span <= 366 days else {path:"dueTo", code:"range_too_long"}
                                         // (rev 2) `from` / `to` (doc date) removed -> unrecognized_keys
  sort?: OsReceivableSort;               // default "dueDate"
  dir?: "asc" | "desc";                  // default "asc" for dueDate, "desc" for docDate, else "asc"
  page?: number;                         // 1..200, default 1
  pageSize?: 10 | 25 | 50;               // default 25
};

type OsReceivableRow = {
  saleId: string;
  docNo: string; docDate: string; dueDate: string; ref: string;
  overdueDays: number;                   // asOf - dueDate: > 0 overdue, 0 due today, < 0 days until due (returned for SETTLED rows too)
  status: OsReceivableStatus;            // (rev 2) SETTLED when receivedDoc = amountDoc (balance 0); else OVERDUE when overdueDays > 0, else OPEN
  customerId: string; customerCode: string; customerName: string;   // Sale snapshots
  lineCount: number;
  firstStoneCode: string;                // stone code of the lowest-position line with one; "" when none
  extraStoneCodes: number;               // distinct non-empty stone codes beyond the first
  currency: string;                      // sale currency
  rate: string | null;                   // 6 places; "1.000000" for the company currency; null = no rate
  amountDoc: Money; receivedDoc: Money; pendingDoc: Money; balanceDoc: Money;   // balanceDoc = amountDoc - receivedDoc (> 0; "0.00" on SETTLED rows, whose pendingDoc is "0.00")
  amount: Money | null;                  // round(amountDoc x rate, 2)
  balance: Money | null;                 // round(balanceDoc x rate, 2)
  received: Money | null;                // amount - balance (row identity Amount - Received = Balance)
  pending: Money | null;                 // round(pendingDoc x rate, 2)
  receivableCount: number;               // live receivables APPROVED + PENDING_APPROVAL + REVISION_REQUESTED on this Sale
  syncPending: boolean;                  // Sale edit / delete saga in flight
};

type OsReceivableSummary = {
  asOf: string;                          // YYYY-MM-DD, Bangkok today
  companyCurrency: string | null;
  counts: { all: number; notSettled: number; overdue: number; open: number; dueIn7Days: number; settled: number };  // (rev 2 + all, settled) q / customerIds / dueFrom / dueTo applied, status NOT applied
  totals: { amount: Money; received: Money; pending: Money; balance: Money };         // the status-filtered set (= total rows); rows without a rate excluded
  excludedNoRate: number;                // rows of the status-filtered set without a rate
};

type OsReceivablePage = { items: OsReceivableRow[]; total: number; page: number; pageSize: number; summary: OsReceivableSummary };

type OsReceivableOptionsQuery = { dueFrom?: string; dueTo?: string };   // (rev 2) strict; same date rules as OsReceivableQuery

type OsReceivableOptions = { companyCurrency: string | null; customers: { id: string; code: string; name: string }[] /* <= 1000, name order */ };

type OsReceivableHistoryItem = {
  receivableId: string; docNo: string; docDate: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED";
  receivedAmount: Money;                 // company, as typed on the receivable line
  receivedAmountDoc: Money;              // sale currency
  remark: string;                        // receivable_line.remark
};

type OsReceivableHistory = {
  items: { saleId: string; receivables: OsReceivableHistoryItem[]; truncated: boolean }[];  // only requested Sales that are APPROVED, live, not provisional; request order
};
```

Example row:

```json
{ "saleId": "0193…", "docNo": "SL2612-0007", "docDate": "2026-12-01", "dueDate": "2026-12-31", "ref": "",
  "overdueDays": -28, "status": "OPEN", "customerId": "0192…", "customerCode": "C001", "customerName": "Siam Jewelry",
  "lineCount": 3, "firstStoneCode": "RB-OV-1", "extraStoneCodes": 1, "currency": "USD", "rate": "35.000000",
  "amountDoc": "1000.00", "receivedDoc": "400.00", "pendingDoc": "100.00", "balanceDoc": "600.00",
  "amount": "35000.00", "balance": "21000.00", "received": "14000.00", "pending": "3500.00",
  "receivableCount": 2, "syncPending": false }
```

## Rules

| Rule | Definition |
|---|---|
| Row set | No range: `sale.status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount < grand_total` (balance > 0). *(rev 2)* With `dueFrom` / `dueTo`: `status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND grand_total > 0 AND due_date BETWEEN dueFrom AND dueTo` (open and settled; overdue Sales due before the range are not added). |
| Rate | `currency_code = companyCurrency` → 1; else `exchange_rate`; NULL → company fields null. `companyCurrency` null (not configured) → `exchange_rate IS NULL` means 1. |
| Status | `overdueDays = asOf − due_date`; *(rev 2)* `SETTLED` if `received_amount ≥ grand_total`, else `OVERDUE` if `overdueDays > 0`, else `OPEN`. Filters: `all` = every row; `notSettled` = not SETTLED; `overdue` = not SETTLED and `overdueDays > 0`; `open` = not SETTLED and `≤ 0`; `dueIn7Days` = not SETTLED and `overdueDays BETWEEN -7 AND 0`; `settled` = SETTLED. |
| Search | `ILIKE '%q%' ESCAPE '\'` on `doc_no`, `ref`, `customer_code_snapshot`, `customer_name_snapshot`, or `EXISTS` a `sale_line` of the Sale whose `stone_code` matches. |
| Sort | Key, then `doc_no`, then `id` (same direction). `amount` / `received` / `balance` NULLS LAST both ways. `customer` = `customer_name_snapshot`. |
| Paging | `OFFSET (page − 1) × pageSize`; a page past the end returns `items: []` with the real `total` and `summary`. |
| Totals | Σ of company values of the status-filtered set; `received` total = Σ(amount − balance). *(rev 2)* SETTLED rows add amount and received, 0 balance, 0 pending. |
| Receivables | Lines of receivables with `deleted_at IS NULL AND status IN ('APPROVED','PENDING_APPROVAL','REVISION_REQUESTED')`, per Sale ordered `doc_date`, `doc_no`, ≤ 100 each (`truncated`). Requested ids that are not listed Sales (unknown, not approved, deleted, provisional) are silently omitted — no oracle; a Sale whose balance became 0 is still returned (an open expansion keeps working). |

## Errors

See [error-handling](error-handling.md). 422 paths: `q`, `customerIds` (`invalid`, `too_many`), `status`, `dueFrom` (malformed date: the revision 1 `from` date code; `required`), `dueTo` (malformed date as `dueFrom`; `required`, `before_from`, `range_too_long`) *(rev 2; `from` / `to` now `unrecognized_keys`)*, `sort`, `dir`, `page`, `pageSize`, `saleIds` (`required`, `invalid`, `too_many`), unknown key (`unrecognized_keys`).

## Revision 2 delta (approved 2026-12-07)

| Item | Revision 1 | Revision 2 |
|---|---|---|
| Range | `from` / `to` on doc date, either side optional | `dueFrom` / `dueTo` on **due date**, both or neither, ≤ 366 days; `from` / `to` refused |
| Rows without a range | open set | unchanged |
| Rows with a range | open Sales with doc date in range | open **and settled** Sales with due date in range; no automatic overdue inclusion |
| `status` filter | `notSettled` (default) / `overdue` / `open` / `dueIn7Days` | `all` (default) / `notSettled` / `overdue` / `open` / `dueIn7Days` / `settled` |
| Row `status` | `OPEN` / `OVERDUE` | + `SETTLED` |
| `summary.counts` | 4 keys | + `all`, `settled` |
| `options` | no input; open-set customers | optional `dueFrom` / `dueTo`; with a range open-set ∪ settled-in-range customers |
| `receivables` | — | unchanged |
| Errors / codes | — | new field codes `required` on `dueFrom` / `dueTo`; no new domain code |

Example request: `GET /api/inventory/v1/os-receivable/rows?dueFrom=2026-12-01&dueTo=2026-12-31` (status defaults to `all`; settled Sales due in December appear with `"status": "SETTLED"`, `"balance": "0.00"`). Compatibility: breaking for `from` / `to` only; the frontend (FE-OR-013/014) ships in the same change. Consuming frontend TODO IDs: FE-OR-013 (query keys, status enum), FE-OR-014 (client / options with range), FE-OR-015 (toolbar, counts), FE-OR-016 (SETTLED row, totals, print).
