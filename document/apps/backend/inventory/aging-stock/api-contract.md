# API contract: inventory / aging-stock

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Conventions reused unchanged: [stock-card api-contract](../stock-card/api-contract.md) (strict Zod query, `YYYY-MM-DD` dates in Asia/Bangkok, numbered paging, `q` ≤ 100 with `LIKE` escape, `StoneAttrs`) and [load-to-stock conventions](../load-to-stock/api-contract.md#conventions) (access cookie JWT, GMS error envelope, decimal strings, `Cache-Control: no-store`). Price fields reuse [stock-value](../stock-value/api-contract.md) types (`UnitPrice` 4 places, `Money` 2 places, `PriceSource`, `PriceRef`).
- Consuming frontend TODO IDs: FE-AG-003 (aging fields), FE-AG-004 (price / amount), FE-AG-005 (client), FE-AG-006 (table, sorts), FE-AG-009 (permission leaf) in [task/todo/aging-stock.md](../../../../task/todo/aging-stock.md)
- Implemented vs proposed: **everything here is proposed** (no aging-stock API exists).

## Conventions (delta)

- Base: `/api/inventory/v1/aging-stock`. `GET` only, access cookie, no body, no CSRF requirement, `Cache-Control: no-store`.
- Permission `aging-stock:VIEW` on every route (Stock Card / Stock Value grants do not grant it).
- Decimals are strings: weight 3 places, unit price 4 places, money 2 places; company currency; rounding half away from zero; `amount` from the unrounded price.
- `agingDays` and `asOf` are computed by PostgreSQL in the same statement; the client never derives them.

## Operations

| Operation / route | Caller | Input / validation | Output | Permission | Errors | Compatibility |
|---|---|---|---|---|---|---|
| `GET /aging-stock/options` | browser | none | `{ locations: string[] }` (Stock Card's `readOptions`: distinct ACTIVE stock locations, ≤ 500) | `aging-stock:VIEW` | 401, 403, 503 `AGING_STOCK_BUSY` / `AGING_STOCK_TIMEOUT` | new |
| `GET /aging-stock/rows` | browser | `AgingRowsQuery` | `AgingPage` | `aging-stock:VIEW` | 401, 403, 422 `VALIDATION_ERROR`, 503 `AGING_STOCK_BUSY` / `AGING_STOCK_TIMEOUT` | new |

No detail route, no totals route, no Excel / export route, no mutation, no internal (master ↔ inventory) call.

## Types

```ts
// Reused: StoneAttrs (stock-card), UnitPrice, Money, PriceSource, PriceRef (stock-value).
type AgingSort = "aging" | "stockId" | "loadDate" | "loadNo" | "account" | "stoneCode" | "balancePcs" | "balanceWeightCt" | "amount";

type AgingRowsQuery = {            // strict: unknown keys -> 422
  q?: string;                      // trimmed, 1..100; Stock ID, stone code, stone, lot, vendor name, Load no.
  location?: string;               // trimmed, 1..40; exact match, case/space-insensitive
  from?: string;                   // YYYY-MM-DD, Load date >= from
  to?: string;                     // YYYY-MM-DD, Load date <= to; from <= to else 422 {path:"to", code:"before_from"}
  sort?: AgingSort;                // default "aging"
  dir?: "asc" | "desc";            // default "desc" when sort = aging, else "asc"
  page?: number;                   // 1..200, default 1
  pageSize?: 10 | 25 | 50;         // default 25
};

type AgingRow = StoneAttrs & {     // stoneCode, stone, shape, size, color, clarity, cutting, quality (flat)
  stockUuid: string;               // React key
  stockId: string;                 // "YY####"
  loadId: string;                  // stock.load_id (Load to Stock document id)
  loadDate: string;                // YYYY-MM-DD, stock.ref_doc_date (original Load date, kept by transfers / Merge/Split)
  loadNo: string;                  // stock.ref_doc_no
  account: string;                 // stock.vendor_name_snapshot ("" when empty)
  location: string;
  lot: string;
  agingStartDate: string;          // YYYY-MM-DD, stock.aging_start_date
  agingStartKind: "LOAD" | "TRANSFER" | "MERGE_SPLIT";
  agingRestarted: boolean;         // agingStartKind !== "LOAD"
  agingDays: number;               // integer >= 0 = asOf - agingStartDate
  balancePcs: number;              // on_hand_pcs + reserved_pcs
  balanceWeightCt: string;         // on_hand_weight_ct + reserved_weight_ct, 3 places
  priceUnit: "CT" | "PCS";         // stock.price_unit PER_CT | PER_PCS
  price: UnitPrice | null;         // 4 places
  priceSource: PriceSource;        // "PRICE_LIST" | "LAST_SALE" | "NONE"
  priceRef: PriceRef | null;       // only for LAST_SALE: { docType:"sale", docId, docNo, docDate }
  amount: Money | null;            // round(price x (CT ? balanceWeightCt : balancePcs), 2); null when price is null
};

type AgingPage = { items: AgingRow[]; total: number; page: number; pageSize: number; asOf: string /* YYYY-MM-DD, Bangkok today */ };
```

Example item:

```json
{ "stockUuid": "0193…", "stockId": "250012", "loadId": "0192…", "loadDate": "2025-01-10", "loadNo": "LS2501-0003",
  "account": "Siam Gems", "location": "Showroom", "lot": "L-7",
  "stoneCode": "RB-OV-1", "stone": "Ruby", "shape": "Oval", "size": "6x4", "color": "Red", "clarity": "VS", "cutting": "EX", "quality": "A",
  "agingStartDate": "2026-11-01", "agingStartKind": "TRANSFER", "agingRestarted": true, "agingDays": 30,
  "balancePcs": 2, "balanceWeightCt": "1.240", "priceUnit": "CT", "price": "12500.0000", "priceSource": "PRICE_LIST", "priceRef": null, "amount": "15500.00" }
```

## Rules

| Rule | Definition |
|---|---|
| Row set | `stock.status = 'ACTIVE'` and (`on_hand_pcs + reserved_pcs > 0` or `on_hand_weight_ct + reserved_weight_ct > 0`); stock out on Memo Out only (balance 0) is not listed. |
| Aging | `agingDays = greatest(0, asOf - aging_start_date)`, `asOf = (now() AT TIME ZONE 'Asia/Bangkok')::date`; start rules in [ADR-0061](../../../../adr/0061-aging-stock-report-and-stored-aging-start.md) D3/D5. |
| Price | `sale_price > 0` → `PRICE_LIST`; else latest approved, not deleted, not provisional Sale line with equal `item_key`, ordered (`doc_date`, `created_at`, `position`) desc, `unit_price x coalesce(exchange_rate, 1)` converted to the stock's unit by that line's pcs / weight (zero quantity → unusable) → `LAST_SALE`; else `NONE`. |
| Sort map | `aging` → `aging_start_date` (desc aging = asc start); `stockId` → `stock_id`; `loadDate` → `ref_doc_date`; `loadNo` → `ref_doc_no`; `account` → `vendor_name_snapshot`; `stoneCode` → Stock Card's item expression; `balancePcs`, `balanceWeightCt`; `amount` → computed amount `NULLS LAST` in both directions. Always followed by `stock_id ASC`. Enumerated fragments only. |
| Paging | `total` = all filtered rows; `page` beyond the last page returns `items: []` with the true `total` (the UI clamps). |

## Compatibility

- New endpoints only; Stock Card and Stock Value contracts are unchanged (the shared Last sale fragment is a refactor with their suites unchanged).
- The ui-spec draft shape is aligned as follows (FE-AG-005 adapts): `rows` → `items`; `attrs{…}` → flat `StoneAttrs`; `loadId` is non-null; new `agingStartKind`, `lot`, `priceRef`.
- Permission keys `closing-stock-primary` / `-consignment` disappear from the catalog in the same release as the menu rename (authorization.md).
