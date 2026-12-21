# SA decisions: inventory / stock-value, SA revision 1 (+ revision 2 delta below)

- Feature ID / SA revision / source UI: `stock-value` / **1** / [UI revision 1](../../../frontend/stock-value/ui-spec.md) (approved by direct owner instruction, recorded in the [TODO](../../../../task/todo/stock-value.md))
- Status: **pending-review**. The owner instruction of 2026-11-23 ("uxui ช่วยทำ ui spec ให้หน่อย sa ทำ adr เสร็จแล้ว frontend ทำ ui และ backend ทำ api", relayed by the parent) authorizes this bundle and the backend work with no approval stop; the defaults below apply. The parent records `sa-approved-revision` and the approval fields in the TODO.
- ADR: [ADR-0057](../../../../adr/0057-stock-value-report-in-inventory-service.md) (Proposed). Extends [ADR-0056](../../../../adr/0056-stock-card-report-in-inventory-service.md).
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: [diagram/stock-value-flow.md](../../../../diagram/stock-value-flow.md) (ui-spec). TODO: [task/todo/stock-value.md](../../../../task/todo/stock-value.md) (BE-SV-*).
- Reused designs (unchanged): [inventory/stock-card](../stock-card/decisions.md) (card key, balance, `CURRENT` / `RANGE`, entries, hidden Stock ID, guard, error envelope), [inventory/load-to-stock](../load-to-stock/decisions.md) (own stock, Sale Price / cost fields), [inventory/sale](../sale/decisions.md) (the Invoice), [shared/lot-based-stock](../../shared/lot-based-stock/decisions.md) (lot, per-Stock-ID rows).
- Inspected code (2026-11-23): `backend-api-inventory/prisma/schema.prisma` (`stock`, `stock_movement`, `stock_hold_document`, `sale`, `sale_line`), migrations `20261117100000_inventory_init`, `20261119090000_sale`, `20261123090000_stock_card`, `src/modules/stock/{card.ts,card-kinds.ts,holds.ts,stock.ts}`, `src/modules/reports/stock-card/{routes,schemas,guard}.ts`, `src/app.ts`; `backend-api-master/prisma/schema.prisma` (searched for a price list: none; unit prices exist only on documents) and migration `20261118090000_sale_consumption` (consumption bookkeeping, no prices); `backend-api-auth/src/permission/catalog.ts` (`stock-value` leaf present). UI documents read: `ui-spec`, `open-questions` (Q-SV-01...28), `data-fetching`, the SA handoff and the TODO.

## Where does the price data live? (the question the parent asked)

| Data | Stored today | Evidence | Decision |
|---|---|---|---|
| **Price list** = sell price of the Stock ID | `inventory.stock.sale_price` `numeric(18,2)`, company currency, per `stock.price_unit` (`PER_CT` / `PER_PCS`). Typed as "Sale Price" on the Load to Stock row (required, >= 0; owner Q-LS-13/23), copied to `stock` at apply, updated by a Load edit (`LOAD_ADJUST`). `stock.stock_price` ("Stock Price") is a different field. | `schema.prisma` model `stock`; `stock.ts` apply/edit; ADR-0055 D2 lists both in the merge key | Use `sale_price`. No master `partner` table holds a price list. Purchase prices are costs, not sell prices. |
| **Cost** of the remaining balance (for Profit/Loss) | `stock.unit_cost_base` `numeric(18,4)` per price unit, company currency (cost by the PU line's price unit, Q-LS-12); `cost_amount_base` is the cost of the whole loaded quantity | `schema.prisma`; `stock.ts` | Use `unit_cost_base` x remaining quantity (not `cost_amount_base`, which is rounded to 2 places and does not shrink with the balance). `stock_movement.cost_delta_base` is `0` on every hold kind, so the ledger is not a cost source. |
| **Invoice** / Sale prices | `inventory.sale` + `sale_line` (`unit_price`, `price_unit`, `pcs`, `weight_ct`, item columns; header `currency_code`, `exchange_rate`, `status`, `deleted_at`, `provisional`, `doc_date`) | `20261119090000_sale`, ADR-0054 D1/D2 | Same service and schema: read directly. |
| Location, lot, balance | `inventory.stock` / ledger | Stock Card | Reuse unchanged |

**Service decision:** the report stays in `backend-api-inventory`. Everything it needs is inventory-owned, so it needs **no price feed from master, no internal API and no snapshot**; a snapshot or feed would add a second writer and a network dependency for no gain. The production budget is kept by reading in one bounded statement behind the shared report guard.

## Answers to the SA handoff SA-SV-01...10 ([stock-value-sa](../../../../coordination/handoffs/stock-value-sa.md))

| ID | Decision |
|---|---|
| SA-SV-01 | **Sibling module** `reports/stock-value`, REST `/api/inventory/v1/stock-value` (`options`, `cards`, `cards/{key}`, `cards/{key}/transactions`); the Stock Card endpoints are **not** extended (a separate permission, response shape and error codes). SQL in `modules/stock/value.ts` reusing `card.ts`. Same `cardKey`. Permission `stock-value:VIEW`. |
| SA-SV-02 | Price per card: the quantity-weighted average of the Stock IDs' Price list (`sale_price` > 0), else the Last sale of the stone, else none; `priceSource` `PRICE_LIST` / `LAST_SALE` / `NONE`; unit `CT` unless every Stock ID is per piece (then `PCS`); no `MIXED` source or unit in revision 1. Valued balance = Stock Card's BALANCE (on-hand + reserved). Rules in [architecture](architecture.md#valuation-rules). |
| SA-SV-03 | Last sale = latest approved, live Sale line of the same stone (`item_key`), gross `unit_price` x Selling Rate, `priceRef {docType, docId, docNo, docDate}`, one indexed lateral probe per card **without a Price list** inside the page statement. Differs from the ui-spec default in two points (SQ-SV-04, SQ-SV-12). |
| SA-SV-04 | List: balance at Due (empty = all documents = `CURRENT`), current prices; sorts `stoneCode`, `location`, `lot`, `balancePcs`, `balanceWeightCt`, `price`, `amount`, `profitLoss` (nulls last); `totals` over the whole filtered set. List search matches stone code, stone, lot, vendor name and Stock ID (Stock Card's helper; the UI placeholder does not advertise the Stock ID). |
| SA-SV-05 | `profitLoss = amount - round(avgCost x basis, 2)`, null without price or cost ([below](#profit--loss-owner-formula-pending-d6)). |
| SA-SV-06 | Transactions = Stock Card's plus per row `price`, `priceSource`, `amount`, `profitLoss`; the page carries `valuation`; `totals` add the closing values; detail sort adds `profitLoss` (nulls last), an addition to what the UI reconciliation recorded. |
| SA-SV-07 | Within Stock Card's limits plus the shared guard; indexes: `sale_line_item_key_idx` only (write cost: one btree entry per sale line insert, negligible); contingency partial index measured first ([database-diagram](database-diagram.md)). No new container. |
| SA-SV-08 | Codes `STOCK_VALUE_NOT_FOUND` / `_TOO_LARGE` / `_BUSY` / `_TIMEOUT`. **No `pricesUnavailable` partial answer**: balances and prices are read in the same statement, so there is no state where balances load and prices do not; the frontend treats an absent flag as false and its banner stays unused (Q-SV-27 resolved). |
| SA-SV-09 | `stock-value:VIEW` on every route. **The leaf is not narrowed** (no BE row; the optional narrowing row of the first TODO draft is dropped): the extra actions are inert, no auth migration, catalog or router edit, and the unrelated uncommitted CSRF files are untouched. `PRICE` action unused. |
| SA-SV-10 | Excel: no endpoint. A later export would be a bounded streamed `GET /stock-value/cards/export` over the same list statement with `pageSize` removed and a row cap; it needs its own library review, so the read contract here does not change. |

## Answers to the UI questions that need the service (Q-SV-xx are the ui-spec's)

| UI ID | SA answer |
|---|---|
| Q-SV-01 multi-stock price | One quantity-weighted average of the Stock IDs that have a Price list; Last sale only when the card has none. **Differs from the first UI default** (per Stock ID with a "Mixed" caption); the UI reconciliation already removed Mixed. See SQ-SV-03 and the ADR alternatives. |
| Q-SV-02 Price list | `stock.sale_price` > 0; `0.00` = not set. As the UI default. |
| Q-SV-03 Last sale | **Differs:** gross line `unit_price`, stone-level match (lot ignored). The UI default says net price and "same lot when the line carries one". Reason: a lot rarely has its own invoice, and the net price needs document discount / tax allocation. One SQL fragment changes if the owner picks the UI default (SQ-SV-04, SQ-SV-12). |
| Q-SV-04 units | `unit` `CT` unless every Stock ID is per piece (`PCS`); a per-piece Stock ID in a `CT` card is converted value-preservingly. No `MIXED` unit. |
| Q-SV-05 rounding | Half away from zero (PostgreSQL), 2 places; Total = sum of the cards' rounded amounts. The unit price is a decimal string with **4** places (not 2) so a weighted average is not rounded twice; the UI formats with `pricePlaces`. |
| Q-SV-06 dates | Balance as at Due, current price, as the UI default. |
| Q-SV-07 / Q-SV-10 Profit/Loss | As the UI default; formula and null rules below. |
| Q-SV-09 detail row price | Card's current price on every row; amount = running balance x price. As the UI default. |
| Q-SV-11 Total row | Pcs, weight, amount, profit/loss and counts from `totals`; Price and Unit blank is a UI choice. |
| Q-SV-12 search | List `q` also matches the Stock ID (shared helper); detail `q` as Stock Card (visible Stock IDs only). |
| Q-SV-14 sorts | The API supports the UI's keys and adds `balancePcs`, `balanceWeightCt`, `price`, `amount` on the list and `profitLoss` on the detail; rows without a value sort last in both directions. |
| Q-SV-19 leaf | Not narrowed (SA-SV-09). |
| Q-SV-20 stock scope | Own stock only, same cards and ledger as Stock Card; Memo Stock not valued. |
| Q-SV-24 / Q-SV-25 | Zero balance rule as Stock Card; unpriced cards listed with nulls and counted. |
| Q-SV-27 partial | No partial state (SA-SV-08). |

## Price per lot card (D3)

A card has several Stock IDs (own lots are per Stock ID, ADR-0055), each with its own `sale_price`, `price_unit`, cost and remaining quantity. The card price is the **average of the Stock IDs' prices weighted by their remaining quantity**:

- remaining quantity of a Stock ID = current book balance (`on_hand + reserved`); if the **whole card** has no balance now (a `RANGE` date before the stones left), the loaded quantity (`pcs`, `weight_ct`) is the weight, so a past Due still gets a price;
- only ACTIVE Stock IDs with `sale_price > 0` and a positive quantity in the card unit take part (a `0.00` Sale Price means "not set", SQ-SV-02);
- unpriced Stock IDs of a priced card are valued at the card price (one price x the whole Balance, as the owner's formula);
- the card has one price in one unit, so a per-piece Stock ID inside a `CT` card is normalised value-preservingly (see [architecture](architecture.md#valuation-rules)).

Worked example (CT card): Stock ID A 1.000 ct left at 10,000 per ct, Stock ID B 1.000 ct left at 14,000 per ct -> price 12,000; Amount for Balance 2.000 ct = 24,000.00. The same lot loaded in one receipt: price = that price exactly.

`MIXED` is not used: the first UI assumption priced each Stock ID separately and showed "Mixed" when the sources differed. The card-level rule gives the same numbers whenever the Stock IDs of a card are priced (Sale Price is required on every Load row) and avoids a mixed-unit price with no single value; SQ-SV-03 keeps the alternative.

## Last sale lookup (D4)

- **Which Sale:** `sale.status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional` (an applied, live Invoice), newest by (`doc_date` desc, `created_at` desc, line `position` desc). A Sale in `DRAFT`, `PENDING_APPROVAL`, `REVISION_REQUESTED`, `REJECTED` or deleted never prices a stone.
- **Which line:** the same stone = equal `item_key` (stone code, or the seven attributes when the code is empty; trimmed, upper-cased). Lot and location of the line are ignored.
- **Which number:** the line's `unit_price` (gross, before line / document discount, tax and charges) x `exchange_rate` (1 when null, i.e. the company currency), per the line's `price_unit`. When the card unit differs (card `CT`, line `PER_PCS` or the reverse) the price is converted with that line's own quantities: `u x pcs / weight_ct` or `u x weight_ct / pcs`; if the needed quantity is 0 the Last sale is unusable and the card is `NONE`.
- **Lookup:** an indexed probe per card **only for cards that have no Price list**, inside the list / header / detail statement (no N+1; no separate call). `sale_line_item_key_idx (item_key)`; the probe reads the stone's lines, joins `sale` by primary key and sorts in memory. Scale-out if a stone has thousands of invoice lines: an `item_last_sale` table maintained by the Sale apply transaction (BE-SV-101, separate ADR).
- **Captions:** "Price list", "Last sale" (labels come from the server like `docTypeLabel`; the UI shows "No price" for `NONE`).

## Amount unit rule and rounding (D5)

| Rule | Value |
|---|---|
| Card unit | `PCS` when **every** ACTIVE Stock ID of the card that holds quantity has `price_unit = PER_PCS`; otherwise `CT` (weight). UI caption: `CT` -> "Cts", `PCS` -> "Pcs". |
| Basis | `CT`: balance weight in cts; `PCS`: balance pieces. A balance weight of 0 in a `CT` card values to 0.00 (a piece-only line priced per ct has no value). |
| Amount | `round(price_unrounded x basis, 2)`, half away from zero (PostgreSQL `numeric`); negative balances give negative amounts. |
| Price | the weighted unit price rounded to 4 places for display; the amount is computed from the **unrounded** price, so `amount` can differ from `price x basis` by a cent only in the weighted-average case. |
| Wire format | `price` decimal string 4 places (`"12500.0000"`), `amount` / `profitLoss` 2 places (`"15500.00"`, negative `"-120.50"`), weights 3 places (4 only if ADR-0047 is accepted and migrated), pieces integers. Never a JSON number for money. The UI formats with Decimal Setup (price places 0-4). |
| Currency | the company currency (Load Sale Price and cost are in it, Q-LS-23); the API returns no currency code. Last sale prices are converted with the Sale's Selling Rate. |

## Profit / Loss (owner formula pending, D6)

**Recommended formula:** `profitLoss = amount - cost`, `cost = round(avgCost x basis, 2)`, `avgCost` = the card's weighted-average purchase cost per card unit, computed exactly like the price (Stock IDs with `unit_cost_base > 0`, weights = remaining quantity, fallback loaded quantity, each Stock ID's cost x its remaining quantity in its own price unit). It is the **unrealised** profit if the remaining balance sold at today's price. `null` ("-") when the card has no price or no cost. Totals: `totals.profitLoss` sums the cards that have a value; `totals.noCostCards` counts priced cards without cost. Alternatives are listed under SQ-SV-06; the API does not change if the owner picks another.

## Owner questions

Defaults apply (the owner instruction lets work proceed); an answer changes only the stated item. "= Q-SV-n" marks the same decision as the ui-spec's question.

| ID | Question | Recommended default | Alternative |
|---|---|---|---|
| SQ-SV-01 | Where does the report live and does it need a price feed? | **`backend-api-inventory`, module `reports/stock-value`; no feed (all data inventory-owned)** | master report with an inventory price call (rejected) |
| SQ-SV-02 | "Price list" = which Load to Stock field, and is `0.00` a price? (= Q-SV-02) | **`sale_price` (Sale Price); `0.00` = not set** (falls to Last sale) | `stock_price` (Stock Price); treat `0.00` as a real price |
| SQ-SV-03 | One price for a card with several Stock IDs (= Q-SV-01) | **Quantity-weighted average of the Stock IDs with a Price list; Last sale only when none has one; no "Mixed" caption; fallback weights = loaded quantity when nothing is left** | per Stock ID (Price list, else Last sale) with a `MIXED` source and unit (the first UI assumption); newest Stock ID's price; a price range |
| SQ-SV-04 | What is "latest Invoice" (= Q-SV-03) | **Latest approved, non-deleted Sale line of the same stone (stone code or attributes); lot and location ignored** | same stone + lot (the ui-spec default: "same lot when the line carries a lot"); same stone + location + lot |
| SQ-SV-05 | Unit rule (= Q-SV-04) | **Cts (weight) unless every Stock ID is per piece, then Pcs (pieces)** | owner-chosen unit per stone; always Cts; a `MIXED` unit |
| SQ-SV-06 | **Profit/Loss formula** (none given; = Q-SV-07) | **Amount - weighted-average purchase cost x remaining balance; null without cost** | Amount - Stock Price valuation; sale price - last cost; realised profit from sales (a different report) |
| SQ-SV-07 | Which date is the price (= Q-SV-06) | **Current price and cost at any Due date**; only the quantity is as at Due | historical price (needs a price history table, not available) |
| SQ-SV-08 | Price on a detail row (= Q-SV-09) | **The card's current price applied to the row's running balance** | the price of that row's own Stock ID (hidden on Memo Out; no history) |
| SQ-SV-09 | Cost visibility | **Return Profit/Loss only, never the cost** (a VIEW holder could infer cost = Amount - P/L; accepted, same permission) | add a Cost column; or a separate permission for the cost |
| SQ-SV-10 | Rounding and format (= Q-SV-05) | **Money 2 places, unit price 4 places, half away from zero, decimal strings** | 2-place price |
| SQ-SV-11 | Foreign-currency Sale | **Convert with the Sale's Selling Rate to the company currency** | ignore foreign-currency Sales |
| SQ-SV-12 | Gross or net invoice price | **Gross line `unit_price` (the number on the invoice line)** | net: `amount` / basis of the line (the ui-spec default), or after document discount |
| SQ-SV-13 | Memo Stock (consignment) (= Q-SV-20) | **Not valued: own stock only, like Stock Card revision 1 (SQ-SC-03)** | value Memo Stock in a later revision with Stock Card |
| SQ-SV-14 | Totals when some cards have no price (= Q-SV-25) | **Total sums priced cards; `unpricedCards` / `noCostCards` returned so the UI can say "n without price"** | treat unpriced as 0 (rejected: hides the gap) |
| SQ-SV-15 | Sorting by Price / Amount / Profit-Loss (= Q-SV-14) | **List: `price`, `amount`, `profitLoss`; detail: `profitLoss`; nulls last in both directions** | only the UI's drawn keys |
| SQ-SV-16 | Print and Excel (= Q-SV-17/18) | **Print = browser print of the loaded page; Excel unavailable** (as Stock Card) | server Excel later with its own library review |
| SQ-SV-17 | Capacity targets | **List p95 <= 600 ms (`CURRENT`, 50,000 stocks) / 800 ms (`RANGE`), detail <= 200 ms; measured in BE-SV-005; partial ACTIVE index first if missed** | relax after measurement; or a maintained valuation snapshot (separate ADR) |
| SQ-SV-18 | Narrow the `stock-value` leaf (= Q-SV-19) | **No** (inert actions, no auth change) | narrow to VIEW / PRINT / EXCEL with an auth catalog edit |

## Reconciliation with the UI spec

The ui-spec bundle was read and then reconciled to this contract by ui-spec (see the "Reconciliation" sections of its data-fetching and the SA handoff). Adopted: the names `price`, `unit`, `priceSource`, `priceRef`, `amount`, `profitLoss`, `totals` and `valuation` on the detail. One addition after that reconciliation: the detail accepts `sort=profitLoss` ([api-contract](api-contract.md#additions-after-the-ui-reconciliation)). Facts the ui-spec could not know: the unit price has 4 decimal places; `priceRef` carries `docId`; the detail needs no `pricesUnavailable`; the error codes are `STOCK_VALUE_*`.


## SA revision 2 (pending-review): Price list in the stock's own currency (INV-20261217-004, option 2b)

- Status: **approved** (SA rev 2), approved by the owner 2026-12-17 ("อนุมัติแบบ stock-value rev 2"). Source: owner chose 2b on 2026-12-17 ("2b") in [INV-20261217-004](../../../../task/investigation/INV-20261217-004-stock-value-sale-price-currency.md). Revision 1 stays approved; rev 2 changes only the items below. TODO rows: BE-SV-201...204 in [stock-value](../../../../task/todo/stock-value.md). ADR note: [ADR-0057](../../../../adr/0057-stock-value-report-in-inventory-service.md) "Revision 2".
- **Correction of rev 1:** `stock.sale_price` is in `stock.currency_code`, which may differ from the company currency (rev 1 assumed company currency). Rev 1's "no master call" no longer holds for Stock Value.
- **No schema change, no response-shape change, no frontend change.** Price list, `amount`, `profitLoss`, totals and the detail `valuation` are returned in the company currency as before.

### D-R2-1 Master contract: one new internal read (new contract, additive)

No master route returns rates to inventory today (`GET /reference` has only `companyCurrency`; `sale/reference` has currency codes only; the rates live in the public Currency Setup `options`, behind user auth). Minimal addition on `backend-api-master` (existing `InventoryInternalController`, same inventory service token guard, read-only, no lock):

| Item | Contract |
|---|---|
| Route | `GET /internal/v1/inventory/currency-rates` (never routed by Nginx, like the rest of `/internal`) |
| Response 200 | `{ companyCurrency: string \| null, items: { code: string; sellingRate: string }[] }`; `sellingRate` is the Setup > Currency Selling Rate, `numeric(18,4)` as a 4-place string; the company currency and currencies without a selling rate are **not listed**; ordered by code; at most `CURRENCY_OPTIONS_LIMIT` = 500 rows (about 15 KiB) |
| Source of truth | `currency.selling_rate` (the same column Sale / Quotation use for their rate); two queries (`company_profile`, `currency`), no join, no per-row query |
| Active flag | ignored: a stock already carries its currency; an inactive currency keeps its last rate |
| Errors | token errors as the rest of the internal API (inventory maps 401/403 to 500); database failure 503 as the other reads |
| Compatibility | additive; deploy master first. An older master answers 404: inventory maps it to `503 MASTER_UNAVAILABLE` (not a user 404) |

Inventory side: `MasterApi.currencyRates(options)` in `platform/master-api.ts` (uses `read()`, 5 s total, one retry on transient failure, already in `master-client.ts`).

### D-R2-2 Bounded caching (4 GB RAM / 2 vCPU)

- One in-process copy inside `MasterApi` (`{ value: { companyCurrency, rates: Map<string, string> }, expiresAt }`), **TTL 60 s**, the same pattern as `referenceCache`: at most 500 entries, a few tens of KiB; no Redis, no worker, no timer. Concurrent callers share one in-flight request (single-flight promise) so a burst makes one master call.
- Fetched **once per report request, before** the report transaction opens (as os-receivable reads `companyCurrency`), so no DB connection or guard slot is held while waiting on master. The rate map is passed to the SQL as bound parameters (two arrays, `codes text[]`, `rates numeric[]`, <= 500 elements).
- Rates are "current" with a worst-case staleness of 60 s; no persistence, no history.

### D-R2-3 Conversion rule

- Per ACTIVE stock: `sale_price_base = sale_price x r`, `r` = 1 when `stock.currency_code` equals `companyCurrency`, else the Selling Rate of that code. Unrounded (the existing 40-digit weighted average is kept), so a weighted average is rounded once, as today.
- Applies to both Price-list averages in `valuationCtes` (`value.ts` :121 / :138: column `sale_price` in `sa`, the `pl_price` sum in `v`) which feed the list, header and detail (price, `amount`, `profitLoss`, totals, `valuation`, detail rows). Implementation: `fx` CTE `unnest(:codes, :rates)` plus `:company`; `sa` gets `"fx_rate"` by `LEFT JOIN fx`; `pl_price` uses `sale_price x fx_rate`. The pure `valuate()` gets `StockForValue.currencyCode` / `rate` (UT-SV-01 mirrors SQL).
- Unit rule (CT / PCS), weights, the cost (`unit_cost_base`, already company currency), Last sale (already converted with the Sale's own rate) are unchanged. Profit/Loss = converted amount - cost, so it is in the company currency.
- Rounding: unchanged codebase rule: price output `round(.., 4)`, `amount` `round(price x basis, 2)`, half away from zero. Example: 8,000.00 AED x 10.0000 = 80,000.00 per pc.
- Stocks with `sale_price = 0` stay "no Price list" regardless of rate.

### D-R2-4 Failure behaviour (fail closed, no wrong numbers)

| Case | Outcome |
|---|---|
| Master unreachable / 5xx / timeout and no copy younger than 60 s | `503 MASTER_UNAVAILABLE` (existing code, `Retry-After: 5`) from `cards`, `cards/{key}`, `cards/{key}/transactions` and the exports, **before** any transaction or guard slot; `options` does not need rates and is unchanged |
| Master up but a currency has no selling rate (stock currency not in `items`, not the company currency) | not an error. A card whose positive-priced holding stock has no rate gets **no Price list** (`pl_price` NULL, whole card, so a partial average is never shown); it falls back to Last sale, else `NONE` ("-"; counted in `unpricedCards`). Inventory logs `stock_value.rate_missing` (warn, codes only, once per request) |
| Company currency unknown (`companyCurrency` null) | every stock is treated as rate 1 (as os-receivable and Sale do); no error |

Frontend: **no change**. Existing 503 handling shows the banner and Retry; `MASTER_UNAVAILABLE` falls to the generic fallback text (an optional one-line text for that code is allowed, not required).

### D-R2-5 Capacity and dependencies

- Master: +1 read route, 2 trivial queries (<= 500 rows), only on a cache miss (<= 1 per 60 s per inventory process). Inventory: +1 HTTP call at most per 60 s, within the existing 4-socket transport; SQL statements per call stay 1 / 1 / 2 (the `fx` CTE is two bound arrays, no extra statement). No container, image, network, secret, volume, Nginx, workflow or package change; no infra / devops handoff. The inventory -> master token and `MASTER_*` variables already exist.
- Dependency delta: `stock-value` now depends on master (new read contract). Recorded in [dependencies](dependencies.md).

```mermaid
sequenceDiagram
  participant UI as Browser
  participant NG as Nginx
  participant INV as backend-api-inventory
  participant MS as backend-api-master (internal)
  participant DB as PostgreSQL inventory schema
  UI->>NG: GET /api/inventory/v1/stock-value/cards
  NG->>INV: forward (cookie auth, stock-value:VIEW)
  alt rate copy older than 60 s
    INV->>MS: GET /internal/v1/inventory/currency-rates (service token)
    MS-->>INV: companyCurrency + selling rates (<= 500)
  end
  alt master unavailable and no fresh copy
    INV-->>UI: 503 MASTER_UNAVAILABLE (no transaction opened)
  else rates available
    INV->>DB: ONE statement, rates bound as arrays (sale_price x rate in the price CTE)
    DB-->>INV: cards in company currency
    INV-->>UI: 200 (shape unchanged)
  end
```

### Rev 2 acceptance and tests

See BE-SV-201...204. Tests: unit (`valuate` with AED), DB integration (AED 8,000 at 10 -> 80,000; mixed THB + AED card; missing rate; list = header = detail), master integration (new route), `MasterApi` cache/single-flight/unavailable. Results are recorded in [testing](testing.md) after implementation, none in advance.


## SA revision 3 (approved): Profit/Loss = cumulative sales minus cumulative cost in (Q-SV-07 / Q-SV-10)

- Status: **approved (owner concept approval 2026-12-17)**. The owner replaced the rev 1 formula (`Amount - cost of the remaining balance`, never owner-confirmed). Revision 1 and 2 stay approved; rev 3 changes only the Profit/Loss meaning. TODO rows: BE-SV-301...305 and FE-SV-301 in [stock-value](../../../../task/todo/stock-value.md). ADR note: [ADR-0057](../../../../adr/0057-stock-value-report-in-inventory-service.md) "Revision 3".
- **No schema change, no response-shape change.** `profitLoss`, `currentProfitLoss`, `opening.profitLoss`, `totals.profitLoss` keep their names and types (decimal string, 2 places, company currency); only the meaning changes. `price`, `amount`, `unit`, Price list conversion (rev 2) and Last sale are unchanged. No master call, infra, package or container change.

### D-R3-1 Formula

P/L of a card at a row = **cumulative actual sales amount - cumulative cost of goods that came in**, from the first movement of the card down to that row (document date, then `first_at`, `document_id`, `document_type`: the same order as the running balance). The remaining stock is not counted. Break-even = 0.00, then profit.

Per document entry (the existing net per card and document of `entriesSql`), `pl_delta = sales_amount(doc, card) - net(cost_delta_base of the doc's card-kind movements on the card)`:

- The cost side reads the ledger column that already exists, `stock_movement.cost_delta_base` (signed, company currency, written by every module: Load IN +cost, reversal -cost, Merge/Split IN +, OUT -, Transfer IN +, OUT -, Adjust +/-). So "cost follows the goods" needs no new column and no per-type CASE.
- The sales side is the Sale document's own amounts (D-R3-2). Sale movements carry `cost_delta_base = 0`, so a Sale row contributes only its amount.

| Movement / kind (registry `card-kinds.ts`) | cost_delta_base written | Row effect on P/L |
|---|---|---|
| Load to Stock `LOAD_IN` | + cost | minus the received cost (example: 7 pcs x 7,650 = -53,550) |
| `LOAD_ADJUST` / `LOAD_REVERSAL` | +/- difference | minus / plus the cost difference (a reversed load returns to 0) |
| Merge/Split result in (`MERGE_IN`, `SPLIT_IN`) | + cost | minus the cost that came in (rule 1) |
| Merge/Split source out (`MERGE_OUT`, `SPLIT_OUT`) | - cost | plus back the cost that went out (rule 2) |
| Merge/Split reversals | opposite sign | opposite effect |
| Transfer in / out (+ reversals) | +/- moved cost | in: minus; out: plus back. The cost moves with the goods from the source card to the destination card (company total unchanged) |
| Stock Adjustment `ADJUST` / reversal | +/- cost delta | plus adjustment: minus; minus adjustment: plus back |
| Sale `SALE_OUT` / `SALE_OUT_REVERSAL` | 0 | plus the sale amount of D-R3-2 (a reversal nets the entry to zero, the row is dropped, nothing counted) |
| Memo Out / Memo Out Return and reversals | 0 | **neutral** (0.00): the stone is on loan and still owned; it only changes book location of the quantity, the owner's cost is untouched. The row stays visible with the cumulative figure unchanged |
| Reserve (hold) | not a movement in Stock Value | none |
| Sale return / credit note | **no such movement kind exists today** | rule (4) is registry-ready: a future kind is classified in `card-kinds.ts`, its sales part reads the returned amount with a negative sign (UT-SC-02 coverage test fails the build until classified); nothing to build now |

### D-R3-2 Actual sale amount (and currency)

- Per Sale document and card: `sales_amount = round( sum over its lines of  sale_line.amount x share x COALESCE(sale.exchange_rate, 1) , 2)`, `share` = the allocation of the line on this card's stocks: `sale_line_alloc.own_stock_uuid` -> `stock.card_key`; basis = weight when `sale_line.price_unit = 'PER_CT'`, pieces otherwise (`alloc.basis / line.basis`; a line wholly on one card gives share 1; a line split across cards (locations or lots of one stone) splits its amount in proportion).
- `sale_line.amount` is the line's net amount (after its own line discount). **Document-level discount, tax, charges and labor are not allocated** (same as Last sale, which uses the line price): P/L measures goods sold. If the owner wants the document discount included, that is a new decision (question Q-SV-29 in open-questions, default = excluded).
- Foreign currency (rule 3): the rate stored on **that Sale document** (`sale.exchange_rate`, NULL = company currency = 1; the same column the Last sale path reads). Never today's rate. Example: 1,000.00 AED line, stored rate 10 -> +10,000.00.
- Only Sales that count: `status = 'APPROVED'`, `deleted_at IS NULL`, `NOT provisional` (identical to Last sale); a Sale of Memo stock (`memo_stock_id`, no own-stock allocation) has no ledger row and no allocation on a card, so it adds nothing here.

### D-R3-3 Date filter and the three places the figure appears

| Place | Value |
|---|---|
| Detail row | cumulative P/L of **all** the card's entries up to and including that row, computed in the same window as the running balance, **before** `q`, Start, Due, sort and page (so a filter, a search or a re-sort never changes a row's figure; the `profitLoss` sort orders by it) |
| Detail `opening` (Start set) | cumulative P/L of the entries dated before Start (carried like the opening balance); no Start = `null` as today |
| Detail `totals.profitLoss` / closing | cumulative P/L up to Due (no Due = all entries) = the last visible row's figure when the range ends at the last entry |
| Header `currentProfitLoss` | cumulative P/L of the whole card, all dates |
| List `profitLoss` per card | the same cumulative value up to Due (Start does not change it; no dates = all-time) = detail Total |
| List `totals.profitLoss` | sum of the cards of the whole filtered set (server, not the page) |

- A card with no movement in scope shows `0.00` (never "-"): P/L is now always computable. `profitLoss` stays nullable in the types for compatibility; the server returns a value for every row. `noCostCards` is redefined as cards that hold stock but whose ACTIVE stocks all have `unit_cost_base = 0` (cost unknown, informational "n without cost"); it no longer affects `profitLoss`.
- Rounding: no rounding of the running sums (cost deltas are already 2 places; each Sale document's amount is rounded once to 2 places, half away from zero, after the share and the rate). Sums of 2-place values are exact; output `toFixed(2)`. Negative zero is normalised to `0.00`.

### D-R3-4 Query shape and bounds (4 GB RAM / 2 vCPU)

- **Detail (2 statements, unchanged):** `entriesSql` gains an opt-in `withPl` option (Stock Card keeps the old text, no regression): `mv` also carries `m."cost_delta_base"`, `ps`/`doc` sum it (`cost`), and one extra CTE `sl` returns one row per Sale of the card (`GROUP BY sale_id`) from `sale_line_alloc` -> `stock` (card) -> `sale_line` -> `sale`, bounded by the card's allocations; `dated` adds `pl_delta = COALESCE(sl.amount,0) - doc.cost`. Statement A adds `open_pl` / closing sums over `dated`; statement B adds `sum(pl_delta) OVER w AS pl` next to the balance window. The `pv` price/cost parameters of rev 1 disappear for P/L (still used for Amount). The existing 5,000 entries / 50,000 movements guard bounds the work; `STOCK_VALUE_TOO_LARGE` unchanged.
- **List (1 statement, unchanged):** CURRENT mode (no dates): one aggregate CTE `plc` per card over the page-independent set `g`: `sum(cost_delta_base)` of the card's stocks' card-kind movements (linear, no netting needed) and the Sale sum above, one `GROUP BY card_key`; RANGE mode reuses `dated`/`agg` with `pl` summed up to Due. The totals CTE sums it; the page lateral sorts by it. No per-card or per-page statements, statement counts stay 1 / 1 / 2.
- Data bounded by the existing indexes (`stock_movement.stock_uuid`, `sale_line_alloc.own_stock_uuid`); PF-SV re-measured with P/L (PF-SV-R3). Contingency unchanged (BE-SV-101); no new index is planned.
- The old valuation `avg_cost` stays in `v` only for `noCostCards`; the pure `valuate().value()` P/L part is replaced by the cumulative model (the pure mirror takes `{ costDeltas[], saleAmounts[] }` for UT).

### D-R3-5 Worked example (card B2-DISDEVVSSQA, LS-3, company THB, Price list 8,000 THB per pc)

| # | Document | Movement | pl_delta | Cumulative P/L (row) |
|---|---|---|---|---|
| 1 | Load to Stock | IN 7 pcs, cost 7,650 each (53,550.00) | -53,550.00 | -53,550.00 |
| 2 | Sale | OUT 1 pc, line amount 53,550.00 THB | +53,550.00 | 0.00 (break-even) |
| 3 | Sale | OUT 1 pc, line 1,000.00 AED, Sale rate 10 | +10,000.00 | 10,000.00 |
| 4 | Memo Out | OUT 1 pc (cost 0) | 0 | 10,000.00 |
| 5 | Transfer out to another location (1 pc, cost 7,650) | OUT | +7,650.00 | 17,650.00 (the destination card starts at -7,650.00) |

Remaining stock never appears: Amount (balance x current price) is shown separately and unchanged.

### D-R3-6 Frontend

The API does not change. The UI text (P/L header tooltip "Cumulative sales minus cost of goods received", the list "n without cost" caption wording, the "-" cases) and tests change (FE-SV-301). Colour is already implemented (negative red, positive green).

## 2026-12-18 delta: one row per Stock ID

The detail follows the Stock Card change, see [stock-card decisions "Revision 2 delta"](../stock-card/decisions.md#revision-2-delta-one-row-per-stock-id-2026-12-18). The owner approved both reports on 2026-12-18.

- Each row's Profit/Loss is cumulative up to that row.
- A Sale's amount is rounded once per (card, Sale) and then split over its stocks by share. The last row therefore equals the list and the closing Total.

## SA revision 4 delta: Memo Out counted at cost, Sale From Memo Out (2026-12-18, approved)

- Status **approved** 2026-12-18 with the owner amendment below (chat: "ใช่ อนุมัติ"). **The amendment overrides D-R4-1 / D-R4-2 where they differ.**
- **Owner amendment (2026-12-18, verbatim):** "ฉันว่ามีไว้ก็ไม่เสียหายแถว 2 (Memo Out 4) และแถว 10 เเค่ตอนออกไปเเล้วเข้ามาคิดด้วยราคาต้นทุน stock price พอ". The owner confirmed this worked example (Price list 2,040/pc, cost 200/pc, 10 pcs): Memo Out 5 → row shown, OUT 5, **Balance 5**, Amount = 5 × 2,040 + 5 × 200 = 11,200, P/L unchanged; Memo Out Return 5 → row shown, IN 5, Balance 10, Amount 20,400, P/L unchanged.
  - **A-1 Rows:** Memo Out / Memo Out Return rows **stay visible** in the Stock Value detail, and Balance = what is in hand (`on_hand + reserved`, the rev 1 book balance, unchanged). Stock Value therefore uses the **Stock Card view rows for Memo Out** (the Memo Out kinds plus the `soldFromMemoOut` add-back). When a Sale From Memo Out sells part of a Memo Out, that part moves off the Memo Out row onto the Sale row (OUT), as in Stock Card rev 3. The balance never counts the same stones out twice.
  - **A-2 Amount:** Amount = round(price × balance basis, 2) + round(memoOutCost, 2). `memoOutCost` = the cost (`unit_cost_base` × quantity in the stock's price unit, company currency) of what is **still out on Memo Out** (not returned, not sold) as of the row (detail) or now / Due (list, header, totals).
    - No price (`NONE`): Amount = `null` when the in-hand basis is > 0; otherwise Amount = round(memoOutCost, 2).
  - **A-3** P/L is unchanged (D-R4-3): Memo Out / Return stay cost-neutral, and profit is realised at the Sale.
  - **A-4** The `memoOutPcs` / `memoOutWeightCt` / `memoOutCost` contract fields of D-R4-4 stay.
  - SQ-SL-05 is superseded by A-1: there is a row.
- **Also fixed with this revision (owner 2026-12-18):** the detail Total row showed "No price" because the frontend read the price from `totals`, but the server returns it in `valuation`. The Total row must show the card price. Part of the `sale` SA revision 2 bundle ([ADR-0069](../../../../adr/0069-sale-from-memo-out.md) D6); TODO BE-SL-208. Revisions 1–3 and the 2026-12-18 one-row-per-Stock-ID delta stay approved except below.
- **Owner request (verbatim, 2026-12-18):** "stock value ขาout ออกไปอยากให้คำนวนด้วยราคาต้นทุนหรือ stock price ไม่ใช่ออกไปด้วยราคาในใบ memoout ค่อยมาคิดกำไรจริงๆตอน sale memoout นั้น". Answers the same day: Memo Out counts as on hand ("นับเป็นของในมือ"); valued at **cost** ("ต้นทุน", `unit_cost_base`), not Price list, not the Memo Out price.

- **Implementation note (backend, 2026-12-18, BE-SL-208):**
  - **Memo channel.** `entriesSql` (withPl) carries a memo channel: `mo_pcs` / `mo_w` = −(net) of `memo-out` / `memo-out-return` rows, including the `soldFromMemoOut` add-back. `mo_cost` = that quantity in each stock's own price unit × `unit_cost_base`. RANGE sums it up to Due; the detail uses running window sums.
  - **Totals, header and list rows.** CURRENT reads `stock.memo_out_*`. Cards whose balance is 0 but have stones out on memo stay listed, and they count in `noCostCards` when their cost is 0. Totals carry `memoOutPcs`, `memoOutWeightCt` and `memoOutCost`.
  - **No-price rule.** No price, nothing in hand and something out on memo → Amount = memo cost. Nothing out on memo keeps the rev 1 rule (no price → null).
  - **Past Due.** The sold part carries the Memo Out's date (SQ-SL-11 default), so a past Due between the Memo Out and the Sale shows only the unsold part as out.

### D-R4-1 Balance

- Book balance = `on_hand + reserved + memo_out` (was `on_hand + reserved`): `balanceSql` book branch and every CURRENT / RANGE path. Memo Out kinds are not book movements any more (stock-card rev 3 registry), so a Memo Out or Memo Out Return produces **no Stock Value row** (SQ-SL-05 default, like Reserve). A Sale From Memo Out is the OUT row (`SALE_OUT`).
- Price weights (D3) use the new book balance as the remaining quantity.

### D-R4-2 Amount

- `memoOutBasis` = the card's out-on-memo quantity in the card unit; `memoOutCost` = Σ per stock of its out quantity × `unit_cost_base` in the stock's own `price_unit` (PER_CT → weight, PER_PCS → pcs), company currency.
- **Amount = round(price × (basis − memoOutBasis), 2) + round(memoOutCost, 2)**, half away from zero. No price (`NONE`): Amount stays `null` unless `basis − memoOutBasis = 0`, then Amount = `round(memoOutCost, 2)` (SQ-SL-06 default). `unit_cost_base = 0` → 0.00 and the card counts in `noCostCards` (SQ-SL-08).
- CURRENT: from `stock.memo_out_*` and `unit_cost_base` directly. RANGE and detail rows: a memo channel carried in the same `entriesSql` pass — Memo Out kinds add `+q` (Return / reversal `−q`), and `sale_line_alloc` rows of `MEMO_OUT` lines subtract `q` **on the Sale row** (at the Sale's date) — summed in the existing running window, including the hidden (zero-balance) Memo Out entries before the visible filter. The Memo Out document price is never read.
- Worked example (CT card, price 12,000/ct, Stock ID A cost 8,000/ct): 2.000 ct on hand; Memo Out 0.500 ct → Balance 2.000, Amount = 12,000 × 1.500 + 8,000 × 0.500 = 22,000.00; Sale From Memo Out 0.500 ct at 15,000 → Balance 1.500, Amount 18,000.00, P/L row +7,500.00 (Sale amount; Memo Out was cost-neutral).

### D-R4-3 Profit/Loss

Unchanged formula (rev 3): Memo Out / Return remain cost-neutral (`cost_delta_base = 0`, now not even a row); the Sale From Memo Out adds its amount through the existing `sl` CTE (it reads every own-stock `sale_line_alloc`, whatever the line source). Profit is realised at the Sale, as the owner asked.

### D-R4-4 Contract (additive)

- List row and header: `memoOutPcs: number`, `memoOutWeightCt: string` (3 dp), `memoOutCost: Money` (2 dp). Totals: `memoOutCost`. No field removed or renamed; detail rows unchanged in shape (their `amount` follows D-R4-2).
- Statement counts unchanged (list 1, header 1, options 1, transactions 2); guards `CARD_MAX_ENTRIES` / `CARD_MAX_MOVEMENTS` unchanged; no index, migration, cache, package or container change.

### Tests

UT-SV-R4-01 pure amount mirror (on-hand at price + memo at cost; NONE rule; zero cost); IT-SV-R4-01 CURRENT list/header after Memo Out (balance and amount, no row); IT-SV-R4-02 detail running amount across Memo Out → partial Sale → Return; IT-SV-R4-03 P/L only at the Sale; IT-SV-R4-04 PCS card and mixed price units; PF-SV-R4 re-measure with memo-out cards.

## SA revision 5 (approved): Stock Adjustment is P/L-neutral (INV-20261221-001)

- Status: **approved 2026-12-21** (owner: "อนุมัติ revision 5"), implemented the same day. Ticket [INV-20261221-001](../../../../task/investigation/INV-20261221-001-stock-value-adjustment-pl-cost-back.md). Owner concept (2026-12-21, verbatim): "ฉันอยากดูว่าเมื่อไหร่ถึงจุดเท่าทุ่นเเล้วกำไรหลังจากนั้น" — P/L is the break-even view of rev 3, kept.
- **D-R5-1 Rule.** Replaces the D-R3-1 row "Stock Adjustment `ADJUST` / reversal": the row effect on P/L is **0.00** for both a minus and a plus adjustment (and their reversals). A lost stone does not give back purchase cost (more must be sold to break even); a found stone costs nothing extra. The row stays visible (quantity and balance change as today), its cumulative P/L is unchanged.
- **D-R5-2 Where.** Only the P/L cost side: the cost sum of `pdoc` (CURRENT list/header) and of the `withPl` path of `entriesSql` (detail rows, `opening`, RANGE `dated`) reads `CASE WHEN m."kind" IN ('ADJUST','ADJUST_REVERSAL') THEN 0 ELSE m."cost_delta_base" END`. The pure mirror `cumulativePl` is fed the same rule. `stock_movement.cost_delta_base`, `stock.cost_amount_base`, Amount, Price, Balance, memo channel, Stock Card and every other report are **unchanged**.
- **D-R5-3 Contract / bounds.** No schema, migration, response shape, frontend, cache, package or container change. Statement counts and guards unchanged. Transfer and Merge/Split keep moving cost between cards (rev 3, unchanged).
- **Worked example (clean demo F-ADJUST):** LS-1 IN 10 ct × 1,000 → −10,000; AJ-1 −1 ct → **−10,000** (was −9,000); a later Sale of 9 ct at 3,000 → +17,000 (break-even after about 3.33 ct sold).
- **Tests:** UT-SV-R5-01 pure mirror ignores adjustment cost (minus, plus, reversal); IT-SV-R5-01 detail row / list / header agree after a minus adjustment and after its reversal; IT-SV-R5-02 RANGE with Due before and after the adjustment; regression IT-SV-R3-* / R4-* other kinds byte-identical.
- **TODO:** BE-SV-501 (SQL + mirror), BE-SV-502 (tests), BE-SV-503 (suites, both security reviews, close the ticket). FE: P/L tooltip text unchanged ("Cumulative sales minus cost of goods received" still true).

## SA revision 6 (approved): Reserve shown as OUT, reserved goods valued at the Reserve price (2026-12-21)

- Status: **approved 2026-12-21** (owner: "อนุมัติ revision 6 เริ่มแก้โค้ดได้เลย"). Owner request (2026-12-21, verbatim): "Reserve เหมือน Memo Out มีแถว RS-1 OUT 2 ของที่จองคิดเป็นราคาที่ทำ reserve ออกไปดีไหม" and "ร่าง revision 6 Reserve ตามค่าที่แนะนำเลย". Problem seen in the clean demo (lot B-RESERVE): Stock Card balance 5 (Reserve is OUT), Stock Value balance 7 (reserved counted in hand at Price list), no Reserve row.
- Revisions 1–5 stay approved except where this revision says otherwise.

### D-R6-1 Rows and Balance (Stock Value follows Stock Card)

- Stock Value uses the **Stock Card view rows for Reserve**, as rev 4 A-1 did for Memo Out: the `reserve` kinds (`RESERVE_OUT_KINDS`) plus the `soldFromReserve` add-back. A Reserve row shows **OUT** the part still reserved; when a Sale From Reserve sells part of it, that part moves onto the Sale row (Stock Card 2026-12-11 rule). A released / cancelled Reserve nets to zero and its row is dropped.
- **Balance = in hand and free** = `on_hand` (no longer `on_hand + reserved`). Stock Card and Stock Value show the same Balance for every row and card.
- Cards whose Balance is 0 but still have stones reserved (or out on memo) stay listed (same rule as rev 4 for memo).
- Price weights (D3) are unchanged: the card's Price list stays weighted by the quantity we still own (`on_hand + reserved + memo_out`).

### D-R6-2 Amount

**Amount = round(price × balance basis, 2) + round(memoOutCost, 2) + round(reservedValue, 2)**, half away from zero.

- `reservedValue` = Σ per stock of `reserved quantity (stock price unit) × hold.unit_price_base`, as of the row (detail) or now / Due (list, header, totals).
- `unit_price_base` (D-R6-3) is the Reserve's own price in company currency:
  - **Currency:** converted with the rate stored on the Reserve (`reserve.exchange_rate`, NULL = company currency = 1). Never today's rate.
  - **Discount:** the line `amount` (after its own line discount). Document-level discount, tax, charges and labor are **excluded** (same as Sale P/L, D-R3-2).
  - One stock held by several lines of one Reserve: amount-weighted (Σ amount share ÷ Σ held basis).
- **Fallback:** a hold with `unit_price_base` NULL (saved before rev 6 and not yet re-sent) is valued at the card price, which is today's behaviour; no wrong zero.
- **No price (`NONE`) card:** the reserved part still uses `unit_price_base`. Amount is `null` only when the in-hand basis > 0 and the card has no price.
- **Cancelled Reserve:** the hold is released, the stones return to Balance and are valued at the card price.
- **P/L unchanged:** a Reserve has no cost effect; profit is realised at the Sale (rev 3 / rev 5).

### D-R6-3 Where the Reserve price comes from (contract, additive)

- The Reserve lives in master (`partner.reserve_line`). Inventory's `stock_hold` has quantities only. Inventory must not read the partner schema.
- **Hold API (master → inventory, internal, additive):** each `holds[]` entry of a `reserve` hold request may carry `unitPriceBase` (decimal string, 4 dp, ≥ 0, company currency per the stock's `price_unit`).
  - Master computes it in the hold saga from the applied lines: Σ(line.amount × allocated basis ÷ line basis × reserve rate) ÷ held basis on that stock.
  - Other document types (Memo Out, Memo Out Return) never send it. Absent = NULL.
- **Request hash:** the price is **not** part of `holdRequestHash`. A price-only change (the Reserve line price is edited while its quantity stays the same) updates `unit_price_base` without changing the hold, so no new quantity check runs.
- **Schema (inventory, additive migration):** `stock_hold.unit_price_base numeric(18,4) NULL` with CHECK ≥ 0. No index (it is read through `stock_hold_stock_idx`).
- **Back-fill:** a one-off master script re-sends the current price for applied, live Reserves (bounded pages of 200, idempotent). Until it runs, the fallback in D-R6-2 applies.

### D-R6-4 Bounds (4 GB RAM / 2 vCPU)

- **List / header:** one more aggregate join of `stock_hold` (`document_type = 'reserve'`) per card set, in the same statement. Statement counts stay list 1, header 1, transactions 2.
- **Detail:** a reserve channel in the same `entriesSql` pass (like the rev 4 memo channel), with a running window sum of reserved quantity × price.
- Existing guards `CARD_MAX_ENTRIES` / `CARD_MAX_MOVEMENTS` and `STOCK_VALUE_TOO_LARGE` are unchanged.
- No cache, package, container or infra change. PF-SV-R6 re-measures with reserve-heavy cards.

### D-R6-5 Contract to the frontend (additive)

- List row, header and totals gain `reservedPcs: number`, `reservedWeightCt: string` (3 dp) and `reservedValue: Money` (2 dp). No field is removed or renamed.
- The detail row shape is unchanged: its `balance*` and `amount` follow D-R6-1 / D-R6-2.
- Frontend: show the reserved part the same way as the memo part (caption / tooltip "incl. reserved n at Reserve price"). The Amount header tooltip mentions Reserve.

### D-R6-6 Worked example (clean demo B-RESERVE, THB)

Setup: Price list 2,000/ct, cost 1,000/ct, Reserve price 3,000/ct.

| Row | Movement | Balance | Reserved | Amount | P/L |
|---|---|---|---|---|---|
| LS-1 | IN 10 | 10 | 0 | 20,000 | −10,000 |
| RS-1 | OUT 2 (5 reserved − 3 sold) | 8 | 2 | 8 × 2,000 + 2 × 3,000 = 22,000 | −10,000 |
| SL2 | OUT 3 (sold from RS-1) | 5 | 2 | 5 × 2,000 + 2 × 3,000 = **16,000** | −1,000 |

Before this revision: Balance 7, Amount 14,000. AED example: a Reserve line of 300 AED/ct at a stored rate of 10 → `unit_price_base` 3,000.0000.

### D-R6-7 Tests

- **UT-SV-R6-01** pure amount mirror: in hand at price + memo at cost + reserved at the Reserve price. Covers the NULL fallback and NONE cards.
- **UT-SV-R6-02** master unit-price computation: lot allocation, two lines on one stock, AED rate, line discount, document discount ignored.
- **IT-SV-R6-01** CURRENT list / header / totals after a Reserve; Balance = Stock Card.
- **IT-SV-R6-02** detail across Reserve → partial Sale From Reserve → release.
- **IT-SV-R6-03** RANGE with a Due between the Reserve and the Sale.
- **IT-SV-R6-04** hold API stores, updates on a price-only change, and clears `unitPriceBase`; the hash is unchanged.
- **IT-SV-R6-05** back-fill script is idempotent.
- **Regression:** R3 / R4 / R5 and Stock Card byte-identical. **PF-SV-R6.**

### Implementation note (backend, BE-SV-601…603, 2026-12-21)

- **Inventory migration `20261221090000_stock_hold_unit_price`:** `stock_hold.unit_price_base DECIMAL(18,4) NULL` + `stock_hold_unit_price_check` (NULL or ≥ 0). No index, no back-fill in SQL. Rollback `prisma/rollback/20261221090000_stock_hold_unit_price.down.sql`.
- **Hold API (internal, additive):** `PUT /internal/v1/master/stock-holds/{type}/{id}` entry field `unitPriceBase` (optional, nullable, `^\d{1,14}(\.\d{1,4})?$`; invalid → 422 `VALIDATION_ERROR`). Stored for `reserve` only (other types store NULL). A new revision writes it with the rows; a replay of the applied revision (same hash) rewrites it on the stored rows in one statement (absent → NULL), no lock, no quantity check, no movement. Hash, result and `GET` shape unchanged.
- **Master:** `reserve-hold-price.ts` computes the price (D-R6-3 formula over the full allocation of each applied line, stored rate, 4 dp half up; mixed line units or no basis → no price). Every Reserve PUT is priced at send time (acquire from the stored lines, so an approval needs one PUT; release / compensate / re-drive from the applied lines). A save without a release PUT sends one replay PUT (`refreshReservePrices`, applied revision) **only when a price changed** against what inventory has; nothing for a note / date edit. Back-fill: `node dist/scripts/reserve-price-backfill.js [--dry-run]` (no `package.json` alias added: shared manifest).
- **Stock Value SQL:** `VALUE_VIEW = { reserveOut, withPl }` for list, header and detail. Reserve channel in `entriesSql` (withPl only): `rs_val` (priced part, `rh` = the Reserve's hold row on the stock) and `rs_np_pcs` / `rs_np_w` (part without a price); CURRENT reads `stock.reserved_*` + one indexed LATERAL of priced holds per stock (`RESERVE_PRICED_JOIN`). Stock Card SQL text and bound values are byte-identical (hash-compared before / after).
- **No-price rule with a NULL Reserve price (D-R6-2 fallback):** the unpriced reserved basis counts with the in-hand basis, so a NONE card with an unpriced Reserve keeps today's `null` Amount; with a card price it is `price × unpriced basis` inside `round(reservedValue, 2)`.
- **Known limit:** when a Sale From Reserve takes a whole hold row, inventory deletes the row (existing CHECK), so a later void of that Sale re-inserts it without a price until the next Reserve save or a back-fill run (card-price fallback meanwhile).
