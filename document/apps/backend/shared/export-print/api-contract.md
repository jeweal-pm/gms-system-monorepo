# API contract: export-print (SA revision 1, pending-review)

All operations are **reads** (tRPC queries / HTTP GET): no CSRF, no idempotency key, no write.
Decimals are strings as in the existing contracts (`weightCt` 3 dp, money 2 dp); dates `YYYY-MM-DD`;
timestamps ISO 8601 UTC. Inputs are strict (unknown keys refused). Consuming frontend items:
FE-EP items in [export-print TODO](../../../../task/todo/export-print.md) (needs R-EP-2, 4, 5).

Unchanged and reused as-is: every document `get` / `GET /<path>/:id` (V1 document prints), Daybook
`list` and `daybookCounts` (ADR-0065), every report page read and summary, setup list reads,
`decimalSetup.get`, the auth session.

## 1. `printContext.get` (master tRPC)

`/api/master/trpc/printContext.get` — new.

```ts
input  = { target: PrintTarget }            // strict
type PrintTarget =
  // 15 transaction keys (= Document Setup keys = menu keys)
  | "quotation" | "reserve" | "memo-receive" | "memo-return" | "memo-out" | "memo-out-return"
  | "purchase-order" | "purchase" | "load-to-stock" | "merge-split" | "stock-transfer-location"
  | "stock-adjustment" | "sale" | "payable" | "receivable"
  // reports
  | "purchase-outstanding" | "memo-outstanding-vendor" | "memo-outstanding-customer"
  | "outstanding-payable" | "outstanding-receivable" | "stock-card" | "stock-value" | "aging-stock"
  // setup record prints (Q-EP-15)
  | "customer" | "vendor" | "currency" | "location-master" | "stone-master"
  | "user-and-permission" | "company-profile";

output = {
  company: null | {                 // null = Company Profile never saved
    name: string; taxId: string;            // "" when empty
    address: string; address2: string; roadStreet: string;
    city: string; state: string; postcode: string; countryCode: string; // ISO 3166-1 alpha-2
    phone: { country: string; e164: string };   // same shape as companyProfile.get; frontend formats
    email: string; website: string;
    currencyCode: string;
    logoVersion: string | null;             // null = no logo; use with the logo GET (§2)
    bankDetails: string;                    // "" unless showBankDetailsOnInvoice is true
    showBankDetailsOnInvoice: boolean;
  };
  document: null | {                // null for report / setup targets
    transactionKey: string;
    name: string;                           // Document Setup name, e.g. "Quotation"
    declaration: string;                    // "" when not set
  };
}
```

- One query of `company_profile` (by its fixed id) and, for a transaction target, one of
  `document_setup` by key. No contact name, numbering rows or versions are returned.
- Client cache: `staleTime` 5 minutes (ui-spec).

## 2. Logo GET (master REST) — additive query parameter

`GET /api/v1/company-profile/logo?v=<version>&for=<PrintTarget>`

- `for` is optional. Without it the rule is unchanged (`company-profile:VIEW`). With a valid `for`,
  `<for>:PRINT` is also accepted. An unknown `for` value → `400 VALIDATION_FAILED` (never silently
  ignored, so a typo cannot widen access).
- Response headers, caching (`v` = immutable), `404 COMPANY_LOGO_NOT_FOUND` and the sandbox CSP are
  unchanged. Formats stay JPEG / PNG (pdfmake supports both); the frontend downsizes to ≤ 160 px
  before embedding.

## 3. `printDetail` (15 Daybook documents)

| Service | Operation | Menu |
|---|---|---|
| master tRPC | `quotation.printDetail`, `reserve.printDetail`, `memoOut.printDetail`, `memoOutReturn.printDetail`, `memoReceive.printDetail`, `memoReturn.printDetail`, `purchaseOrder.printDetail`, `purchase.printDetail`, `payable.printDetail` | the router's leaf (`quotation`, `reserve`, `memo-out`, `memo-out-return`, `memo-receive`, `memo-return`, `purchase-order`, `purchase`, `payable`) |
| inventory REST | `GET /api/inventory/v1/{sale,receivable,load-to-stock,merge-split,stock-adjustment,stock-transfer-location}/print-detail?ids=<uuid>,<uuid>,…` | same name as the path |

Inventory routes are registered **before** `/<path>/:id`.

```ts
input = { ids: string[] }   // master: JSON array; inventory: comma list
// 1..100 UUIDs, duplicates refused (422 / BAD_REQUEST field "ids", code "duplicate")

output = {
  documents: PrintDetailDocument[];  // in the order of `ids` (the Daybook sort is kept by the client)
  missingIds: string[];              // unknown, soft-deleted or provisional ids
  lineCount: number;                 // Σ lines returned (≤ 2,000)
}

type PrintDetailDocument = {
  id: string; docNo: string; docDate: string;
  status: "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED" | "CANCELLED";
  partyName: string | null;          // customer / vendor snapshot; null for stock documents
  currency: string | null;           // null for stock documents (no amounts)
  createdAt: string;                 // "by {user} · HH:mm" uses this time
  submittedByName: string | null;    // snapshot (Q-EPS-02); null when never submitted
  totals: { pcs: number | null; weightCt: string | null; amount: string | null; grandTotal: string | null };
  lines: PrintDetailLine[];          // by position
}

type PrintDetailLine = {
  position: number;
  kind: "STONE" | "SETTLEMENT";
  // STONE lines (13 stone documents)
  side: "SOURCE" | "RESULT" | null;        // merge-split only
  stone: string;                            // stone name ("Blue Sapphire")
  shape: string; size: string; color: string; clarity: string; cutting: string; quality: string;
  stoneCode: string; lot: string; stockId: string | null;
  location: string | null; fromLocation: string | null; toLocation: string | null; // transfer
  certificate: string;                      // "{type} {no}" or ""
  pcs: number | null; weightCt: string | null;
  priceUnit: string | null;                 // existing price-unit code ("CT", "PCS", …); null when no price
  unitPrice: string | null; amount: string | null;   // null for merge-split, transfer, adjustment
  // SETTLEMENT lines (payable, receivable)
  refDocNo: string | null; refCurrency: string | null; exchangeRate: string | null;
  paidAmountDoc: string | null; paidAmount: string | null;  // document currency / company currency
  remark: string;
}
```

- **Statements:** (1) headers `WHERE id = ANY($ids) AND deleted_at IS NULL` (plus each type's existing
  "not provisional" predicate) on the primary key; (2) lines `WHERE <doc>_id = ANY($found) ORDER BY
  <doc>_id, position LIMIT 2001` on each line table's existing document-id index (the `(<doc>_id, position)`
  unique key where present; EXPLAIN check in testing PF-EP-02; no new index expected) (merge-split: sources
  and results, two indexed selects in the same read; Load to Stock: `load_to_stock_row`). If 2,001 rows
  come back → `PRINT_TOO_LARGE` (`details.limit = 2000`); no partial result.
- Line photos are **not** returned (Daybook Detail prints no photos).
- `totals`: from stored header totals where they exist, else the sum of the returned lines.
- Approver-only viewers (`viewOrApprover`) do **not** get this read; it needs VIEW + PRINT.

## 4. Report export reads

| Report (menu) | Page read today | Export read (new) | Row shape |
|---|---|---|---|
| Purchase Outstanding (`purchase-outstanding`) | `purchaseOutstanding.list` + `.items` | `purchaseOutstanding.export` | `list` rows + `items` |
| Memo Outstanding – Vendor (`memo-outstanding-vendor`) | `memoOutstanding.vendorList` + `.vendorItems` | `memoOutstanding.vendorExport` | `vendorList` rows + `items` |
| Memo Outstanding – Customer (`memo-outstanding-customer`) | `memoOutstanding.customerList` + `.customerItems` | `memoOutstanding.customerExport` | `customerList` rows + `items` |
| O/S Payable (`outstanding-payable`) | `osPayable.rows` | `osPayable.rowsExport` | `rows` rows |
| O/S Receivable (`outstanding-receivable`) | `GET /os-receivable/rows` | `GET /os-receivable/rows/export` | same |
| Aging Stock (`aging-stock`) | `GET /aging-stock/rows` | `GET /aging-stock/rows/export` | same |
| Stock Card list (`stock-card`) | `GET /stock-card/cards` | `GET /stock-card/cards/export` | same |
| Stock Card detail (`stock-card`) | `GET /stock-card/cards/:cardKey/transactions` | `GET /stock-card/cards/:cardKey/transactions/export` | same |
| Stock Value list (`stock-value`) | `GET /stock-value/cards` | `GET /stock-value/cards/export` | same |
| Stock Value detail (`stock-value`) | `GET /stock-value/cards/:cardKey/transactions` | `GET /stock-value/cards/:cardKey/transactions/export` | same |

`/cards/export` is registered before `/cards/:cardKey`.

```ts
input  = <the page read's input> minus { page, pageSize } plus { limit: number }  // limit 1..5000, default 5000
output = {
  rows: Row[];          // same type and order as the page read for the same filters and sort, ≤ limit
  total: number;        // same value the page read reports as its total
  truncated: boolean;   // total > rows.length
  // memo-outstanding exports only:
  items: Item[];        // the page read's item type, for the returned memos, ordered by memo then position
}
```

- **Implementation rule:** call the report's existing service query once with `page = 1` and an
  internal page size `limit + 1` (the public page-size union stays 10 | 25 | 50). No new SQL shape, so
  rows match the on-screen report exactly. Memo exports then call the existing items query once for the
  returned memo ids (internal bound = the returned ids, not the public 25) with `LIMIT 5001`; 5,001
  items → `EXPORT_TOO_LARGE`.
- The UI calls the export read only when the page's known total is within the cap (PDF 1,000,
  Excel 5,000), so `truncated` is a guard, not a normal path.

## 5. Errors (common)

| Code | tRPC (master) | HTTP (inventory) | When |
|---|---|---|---|
| `PERMISSION_DENIED` | `FORBIDDEN` | 403 | missing VIEW, PRINT, or both PRINT and EXCEL (checked first) |
| validation | `BAD_REQUEST` + `data.fieldErrors` (`withFieldErrors`) | each module's existing envelope (`422 VALIDATION_ERROR` with `details.fieldErrors`, or `400 VALIDATION_FAILED`) | bad ids / duplicates / > 100 ids / limit out of range / unknown target |
| `PRINT_TOO_LARGE` | domain exception HTTP 422 mapped by the existing `mapDomainError` (same path as `STOCK_LOT_TOO_LARGE`); message added to `common/errors.ts`; details `{ limit: 2000 }` | 422 `{ code, details: { limit: 2000 } }` | > 2,000 lines in `printDetail` |
| `EXPORT_TOO_LARGE` | as above, details `{ limit: 5000 }` | 422 `{ code, details: { limit: 5000 } }` | > 5,000 memo items in a memo export |
| existing report errors | unchanged | unchanged | e.g. `range_too_long` |

## Compatibility

Additive only: new procedures and routes, one optional query parameter. No change to any existing
input, output, page-size union or error. No pagination cursor is introduced.
