# API contract: master / os-payable

- Source UI revision / SA revision: UI 1 + TODO revision 2 UI delta / **2** (revision 1 approved 2026-12-03; **revision 2 approved 2026-12-07**, [ADR-0064 Revision 2](../../../../adr/0064-os-payable-report.md#revision-2--due-date-range-and-settled-documents-in-range-accepted-2026-12-07), SA-OP-18…25); [decisions](decisions.md). Revision 2 changes are marked *(rev 2)*; see "Revision 2 delta" at the end.
- Conventions reused unchanged: master tRPC on `/api/master/trpc` (ADR-0025; access cookie JWT, live authorization + license through `requireMasterGrant`, `errorFormatter` → `data.domainCode` / `data.fieldErrors` / `data.details`), decimal strings, `withFieldErrors` validation as [memo-outstanding-vendor](../memo-outstanding-vendor/api-contract.md); query semantics of [inventory/os-receivable](../../inventory/os-receivable/api-contract.md) (strict input, `YYYY-MM-DD` Bangkok dates, numbered paging, `q` ≤ 100 with `LIKE` escape).
- Consuming frontend TODO IDs: the FE-OP items of [task/todo/os-payable.md](../../../../task/todo/os-payable.md) that build the query / sort keys, options + status counts, API client, row + totals and the expansion (ui-spec numbering; mapping table at the end).
- Implemented vs proposed: **everything here is new** (approved, not yet implemented). Existing procedures used unchanged by the page links: `purchase.get`, `payable.get` (their own VIEW checks).

## Transport delta vs O/S Receivable

O/S Receivable is REST `GET /api/inventory/v1/os-receivable/*` with comma-separated query strings. O/S Payable is **master tRPC queries** (GET `/api/master/trpc/osPayable.<proc>?input=…`, batched by the existing `masterTrpc` client): list inputs are **JSON arrays** (`vendorIds`, `purchaseIds`), not comma strings. Field semantics, bounds, defaults and the response shapes are otherwise the O/S Receivable ones with names mapped.

## Operations

| Procedure | Input | Output | Permission | Errors (tRPC code / `domainCode`) | Compatibility |
|---|---|---|---|---|---|
| `osPayable.options` (query) | `OsPayableOptionsQuery` *(rev 2; was none)* | `OsPayableOptions` | `outstanding-payable:VIEW` | UNAUTHORIZED `UNAUTHENTICATED`; FORBIDDEN `PERMISSION_DENIED` / `LICENSE_REQUIRED`; SERVICE_UNAVAILABLE `AUTHORIZATION_UNAVAILABLE` / `OS_PAYABLE_BUSY` / `OS_PAYABLE_TIMEOUT` | new |
| `osPayable.rows` (query) | `OsPayableQuery` | `OsPayablePage` | same | as above + BAD_REQUEST `VALIDATION_ERROR` (`fieldErrors`) | new |
| `osPayable.payables` (query) | `{ purchaseIds: string[] }` 1..25 uuids | `OsPayableHistory` | same | as `rows` | new |

No export, no mutation, no HTTP controller, no Nginx change.

## Types

```ts
type Money = string;                       // 2 places, half-up
type OsPayableStatus = "OPEN" | "OVERDUE" | "SETTLED";     // (rev 2) SETTLED only appears with a due range
type OsPayableSort = "dueDate" | "docNo" | "docDate" | "vendor" | "amount" | "paid" | "balance";

type OsPayableQuery = {                    // strict: unknown keys -> VALIDATION_ERROR unrecognized_keys
  q?: string;                              // trimmed 1..100 (blank = absent); Purchase doc no, ref, vendor code / name (snapshots), any line stone code
  vendorIds?: string[];                    // 1..50 uuids, de-duplicated (lower-cased); [] = absent
  status?: "all" | "notSettled" | "overdue" | "open" | "dueIn7Days" | "settled";   // (rev 2) default "all" (= notSettled without a range)
  dueFrom?: string;                        // (rev 2) YYYY-MM-DD, Purchase DUE date >= dueFrom; requires dueTo else {path:"dueTo", code:"required"}
  dueTo?: string;                          // (rev 2) YYYY-MM-DD, <= dueTo; requires dueFrom else {path:"dueFrom", code:"required"};
                                           //   dueFrom <= dueTo else {path:"dueTo", code:"before_from"}; span <= 366 days else {path:"dueTo", code:"range_too_long"}
                                           // (rev 2) `from` / `to` (doc date) removed -> unrecognized_keys
  sort?: OsPayableSort;                    // default "dueDate"
  dir?: "asc" | "desc";                    // default "desc" for docDate, else "asc"
  page?: number;                           // int 1..200, default 1
  pageSize?: 10 | 25 | 50;                 // default 25
};

type OsPayableRow = {
  purchaseId: string;
  docNo: string; docDate: string; dueDate: string; ref: string;
  overdueDays: number;                     // asOf - dueDate: > 0 overdue, 0 due today, < 0 days until due (returned for SETTLED rows too)
  status: OsPayableStatus;                 // (rev 2) SETTLED when paidDoc = amountDoc (balance 0); else OVERDUE when overdueDays > 0, else OPEN
  vendorId: string; vendorCode: string; vendorName: string;     // Purchase snapshots
  lineCount: number;
  firstStoneCode: string;                  // stone_code_snapshot of the lowest-position line with one; "" when none
  extraStoneCodes: number;                 // distinct non-empty stone codes beyond the first
  currency: string;                        // purchase currency
  rate: string | null;                     // 6 places; "1.000000" for the company currency; null = no rate
  amountDoc: Money; paidDoc: Money; pendingDoc: Money; balanceDoc: Money;   // balanceDoc = amountDoc - paidDoc (> 0; "0.00" on SETTLED rows, whose pendingDoc is "0.00")
  amount: Money | null;                    // round(amountDoc x rate, 2)
  balance: Money | null;                   // round(balanceDoc x rate, 2)
  paid: Money | null;                      // amount - balance (row identity Amount - Paid = Balance)
  pending: Money | null;                   // round(pendingDoc x rate, 2)
  payableCount: number;                    // live payables APPROVED + PENDING_APPROVAL + REVISION_REQUESTED on this Purchase
};

type OsPayableSummary = {
  asOf: string;                            // YYYY-MM-DD, Bangkok today
  companyCurrency: string | null;
  counts: { all: number; notSettled: number; overdue: number; open: number; dueIn7Days: number; settled: number };  // (rev 2 + all, settled) q / vendorIds / dueFrom / dueTo applied, status NOT applied
  totals: { amount: Money; paid: Money; pending: Money; balance: Money };             // status-filtered set (= total rows); rows without a rate excluded
  excludedNoRate: number;
};

type OsPayablePage = { items: OsPayableRow[]; total: number; page: number; pageSize: number; summary: OsPayableSummary };

type OsPayableOptionsQuery = { dueFrom?: string; dueTo?: string } | undefined;   // (rev 2) strict; same date rules as OsPayableQuery

type OsPayableOptions = { companyCurrency: string | null; vendors: { id: string; code: string; name: string }[] /* <= 1000, name order */ };

type OsPayableHistoryItem = {
  payableId: string; docNo: string; docDate: string;
  status: "APPROVED" | "PENDING_APPROVAL" | "REVISION_REQUESTED";
  paidAmount: Money;                       // company, as typed on the payable line
  paidAmountDoc: Money;                    // purchase currency
  remark: string;                          // payable_line.remark
};

type OsPayableHistory = {
  items: { purchaseId: string; payables: OsPayableHistoryItem[]; truncated: boolean }[];  // only requested Purchases that are APPROVED and live; request order
};
```

Example row:

```json
{ "purchaseId": "0193…", "docNo": "PU2612-0004", "docDate": "2026-12-01", "dueDate": "2026-12-31", "ref": "",
  "overdueDays": -28, "status": "OPEN", "vendorId": "0192…", "vendorCode": "V001", "vendorName": "Bangkok Gems",
  "lineCount": 3, "firstStoneCode": "RB-OV-1", "extraStoneCodes": 1, "currency": "USD", "rate": "35.000000",
  "amountDoc": "1000.00", "paidDoc": "400.00", "pendingDoc": "100.00", "balanceDoc": "600.00",
  "amount": "35000.00", "balance": "21000.00", "paid": "14000.00", "pending": "3500.00", "payableCount": 2 }
```

## Rules

| Rule | Definition |
|---|---|
| Row set | No range: `purchase.status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total` (balance > 0). *(rev 2)* With `dueFrom` / `dueTo`: `status = 'APPROVED' AND deleted_at IS NULL AND grand_total > 0 AND due_date BETWEEN dueFrom AND dueTo` (open and settled; overdue Purchases due before the range are not added). |
| Rate | `currency_code = companyCurrency` → 1; else `exchange_rate`; NULL → company fields null. `companyCurrency` null (no profile row) → `exchange_rate IS NULL` means 1. Company currency joined from `partner.company_profile` in the same statement. |
| Status | `overdueDays = asOf − due_date`; *(rev 2)* `SETTLED` if `paid_amount ≥ grand_total`, else `OVERDUE` if > 0, else `OPEN`. Filters: `all` = every row; `notSettled` = not SETTLED; `overdue` / `open` / `dueIn7Days` = not SETTLED and `> 0` / `≤ 0` / `BETWEEN -7 AND 0`; `settled` = SETTLED. |
| Search | `ILIKE '%q%' ESCAPE '\'` on `doc_no`, `ref`, `vendor_code_snapshot`, `vendor_name_snapshot`, or `EXISTS` a `purchase_line` of the Purchase whose `stone_code_snapshot` matches (`escapeLike` from `common/persistence.ts`). |
| Sort | Key, then `doc_no`, then `id` (same direction). `amount` / `paid` / `balance` NULLS LAST both ways. `vendor` = `vendor_name_snapshot`. |
| Paging | `OFFSET (page − 1) × pageSize`; a page past the end returns `items: []` with the real `total` and `summary`. |
| Totals | Σ of company values of the status-filtered set; `paid` total = Σ(amount − balance). *(rev 2)* SETTLED rows add amount and paid, 0 balance, 0 pending. |
| Payables | Lines of payables with `deleted_at IS NULL AND status IN ('APPROVED','PENDING_APPROVAL','REVISION_REQUESTED')`, per Purchase ordered `doc_date`, `doc_no`, `id`, ≤ 100 each (`truncated`). Requested ids that are not APPROVED live Purchases are silently omitted; a Purchase whose balance became 0 is still returned. |

## Mapping from O/S Receivable

| O/S Receivable | O/S Payable |
|---|---|
| `GET /api/inventory/v1/os-receivable/options` | `osPayable.options` |
| `GET …/rows` (query string) | `osPayable.rows` (tRPC input object) |
| `GET …/receivables?saleIds=a,b` | `osPayable.payables({ purchaseIds: [a, b] })` |
| `customerIds` / `customers` / `customer…` | `vendorIds` / `vendors` / `vendor…` |
| sort `customer` / `received` | `vendor` / `paid` |
| `saleId`, `receivedDoc`, `received`, `receivableCount` | `purchaseId`, `paidDoc`, `paid`, `payableCount` |
| `totals.received` | `totals.paid` |
| `syncPending` | **dropped** (no saga on Purchase) |
| history `receivableId`, `receivedAmount`, `receivedAmountDoc`, `receivables` | `payableId`, `paidAmount`, `paidAmountDoc`, `payables` |
| `OS_RECEIVABLE_BUSY` (+ `Retry-After` header) / `_TIMEOUT` / `MASTER_UNAVAILABLE` | `OS_PAYABLE_BUSY` (`details.retryAfterSeconds`) / `OS_PAYABLE_TIMEOUT` (`details.limitSeconds`) / — (not possible) |
| 422 `VALIDATION_ERROR` `issues[{path, code}]` | BAD_REQUEST `VALIDATION_ERROR` `fieldErrors[{path, code}]` |

Frontend function → procedure: query / sort keys → `OsPayableQuery`; vendor filter + status chips → `options` + `rows.summary.counts`; API client → `masterTrpc` `osPayable.*` (no summary call); table rows + Total row → `OsPayableRow` + `summary.totals` / `excludedNoRate`; row expansion → `payables` (≤ 25 ids).

## Errors

See [error-handling](error-handling.md). Field error paths: `q` (`too_big`), `vendorIds` (`invalid`, `too_many`), `status`, `dueFrom` (malformed date: the revision 1 `from` date code; `required`), `dueTo` (malformed date as `dueFrom`; `required`, `before_from`, `range_too_long`) *(rev 2; `from` / `to` now `unrecognized_keys`)*, `sort`, `dir`, `page`, `pageSize`, `purchaseIds` (`required`, `invalid`, `too_many`), unknown key (`unrecognized_keys`).

## Revision 2 delta (approved 2026-12-07)

Same delta as [inventory/os-receivable api-contract "Revision 2 delta"](../../inventory/os-receivable/api-contract.md#revision-2-delta-approved-2026-12-07), names mapped: `dueFrom` / `dueTo` replace `from` / `to` in `osPayable.rows`; `osPayable.options` takes optional `{ dueFrom, dueTo }` (vendors of open set ∪ settled-in-range); `status` adds `all` (default) and `settled`; row status adds `SETTLED`; `summary.counts` adds `all`, `settled`; `osPayable.payables` unchanged; no new `domainCode`. Example: `osPayable.rows({ dueFrom: "2026-12-01", dueTo: "2026-12-31" })`. Breaking only for `from` / `to`; the frontend ships in the same change. Consuming frontend TODO IDs: FE-OP-014 (input / status enum), FE-OP-015 (client, options with range), FE-OP-016 (toolbar, counts), FE-OP-017 (SETTLED row, totals, print).
