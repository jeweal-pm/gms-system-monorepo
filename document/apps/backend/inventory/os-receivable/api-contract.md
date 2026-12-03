# API contract: inventory / os-receivable

- Source UI revision / SA revision: UI 1 / **1** (approved 2026-12-03)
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
| `GET /os-receivable/options` | none | `OsReceivableOptions` | `outstanding-receivable:VIEW` | 401, 403, 503 `OS_RECEIVABLE_BUSY` / `OS_RECEIVABLE_TIMEOUT` / `MASTER_UNAVAILABLE` | new |
| `GET /os-receivable/rows` | `OsReceivableQuery` | `OsReceivablePage` | same | 401, 403, 422 `VALIDATION_ERROR`, 503 as above | new |
| `GET /os-receivable/receivables` | `saleIds` 1..25 uuids | `OsReceivableHistory` | same | 401, 403, 422, 503 as above | new |

No Excel / export route, no mutation, no new master endpoint (uses master `/reference` through the cached `MasterApi.companyCurrency()`).

## Types

```ts
type Money = string;
type OsReceivableStatus = "OPEN" | "OVERDUE";
type OsReceivableSort = "dueDate" | "docNo" | "docDate" | "customer" | "amount" | "received" | "balance";

type OsReceivableQuery = {               // strict: unknown keys -> 422
  q?: string;                            // trimmed 1..100; Sale doc no, ref, customer code / name (snapshots), any line stone code
  customerIds?: string;                  // 1..50 uuids
  status?: "notSettled" | "overdue" | "open" | "dueIn7Days";   // default "notSettled" (all listed rows)
  from?: string;                         // YYYY-MM-DD, Sale doc date >= from
  to?: string;                           // YYYY-MM-DD, doc date <= to; from <= to else {path:"to", code:"before_from"}; span <= 366 days else {path:"to", code:"range_too_long"}
  sort?: OsReceivableSort;               // default "dueDate"
  dir?: "asc" | "desc";                  // default "asc" for dueDate, "desc" for docDate, else "asc"
  page?: number;                         // 1..200, default 1
  pageSize?: 10 | 25 | 50;               // default 25
};

type OsReceivableRow = {
  saleId: string;
  docNo: string; docDate: string; dueDate: string; ref: string;
  overdueDays: number;                   // asOf - dueDate: > 0 overdue, 0 due today, < 0 days until due
  status: OsReceivableStatus;            // OVERDUE when overdueDays > 0
  customerId: string; customerCode: string; customerName: string;   // Sale snapshots
  lineCount: number;
  firstStoneCode: string;                // stone code of the lowest-position line with one; "" when none
  extraStoneCodes: number;               // distinct non-empty stone codes beyond the first
  currency: string;                      // sale currency
  rate: string | null;                   // 6 places; "1.000000" for the company currency; null = no rate
  amountDoc: Money; receivedDoc: Money; pendingDoc: Money; balanceDoc: Money;   // balanceDoc = amountDoc - receivedDoc > 0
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
  counts: { notSettled: number; overdue: number; open: number; dueIn7Days: number };  // q / customerIds / from / to applied, status NOT applied
  totals: { amount: Money; received: Money; pending: Money; balance: Money };         // the status-filtered set (= total rows); rows without a rate excluded
  excludedNoRate: number;                // rows of the status-filtered set without a rate
};

type OsReceivablePage = { items: OsReceivableRow[]; total: number; page: number; pageSize: number; summary: OsReceivableSummary };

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
| Row set | `sale.status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional AND received_amount < grand_total` (balance > 0). |
| Rate | `currency_code = companyCurrency` → 1; else `exchange_rate`; NULL → company fields null. `companyCurrency` null (not configured) → `exchange_rate IS NULL` means 1. |
| Status | `overdueDays = asOf − due_date`; `OVERDUE` if > 0 else `OPEN`. Filters: `overdue` = `overdueDays > 0`; `open` = `≤ 0`; `dueIn7Days` = `overdueDays BETWEEN -7 AND 0`; `notSettled` = all. |
| Search | `ILIKE '%q%' ESCAPE '\'` on `doc_no`, `ref`, `customer_code_snapshot`, `customer_name_snapshot`, or `EXISTS` a `sale_line` of the Sale whose `stone_code` matches. |
| Sort | Key, then `doc_no`, then `id` (same direction). `amount` / `received` / `balance` NULLS LAST both ways. `customer` = `customer_name_snapshot`. |
| Paging | `OFFSET (page − 1) × pageSize`; a page past the end returns `items: []` with the real `total` and `summary`. |
| Totals | Σ of company values of the status-filtered set; `received` total = Σ(amount − balance). |
| Receivables | Lines of receivables with `deleted_at IS NULL AND status IN ('APPROVED','PENDING_APPROVAL','REVISION_REQUESTED')`, per Sale ordered `doc_date`, `doc_no`, ≤ 100 each (`truncated`). Requested ids that are not listed Sales (unknown, not approved, deleted, provisional) are silently omitted — no oracle; a Sale whose balance became 0 is still returned (an open expansion keeps working). |

## Errors

See [error-handling](error-handling.md). 422 paths: `q`, `customerIds` (`invalid`, `too_many`), `status`, `from`, `to` (`before_from`, `range_too_long`), `sort`, `dir`, `page`, `pageSize`, `saleIds` (`required`, `invalid`, `too_many`), unknown key (`unrecognized_keys`).
