# Backend verification: inventory / stock-value

- Source UI revision / SA revision: UI 1 / **1** (pending-review)
- Approved API/schema/authorization references: [api-contract](api-contract.md), [database-diagram](database-diagram.md), [authorization](authorization.md), [error-handling](error-handling.md), [ADR-0057](../../../../adr/0057-stock-value-report-in-inventory-service.md) (Proposed; work authorized by the owner instruction of 2026-11-23)

Rules: [automated-testing](../../../../workflow/automated-testing.md). DB integration tests run against the real PostgreSQL test database through the existing harness (`backend-api-inventory/test/support/harness.ts`, `INVENTORY_TEST_DATABASE_URL`, disposable database, one file at a time, 2 workers max) and reuse `test/stock-card/support.ts` fixtures. No mocked persistence for the report. Test files: `backend-api-inventory/test/stock-value/*.test.ts` (`*.db.integration.test.ts` for DB). Planned checks are **not run** until observed.

## Automated coverage

### Inventory (`backend-api-inventory`)

| ID | Target / behavior | Check | Type |
|---|---|---|---|
| UT-SV-01 | value math (`value.ts`, `Decimal`) | unit rule (PCS only when every holding Stock ID is per piece), weighting with book balance and with the loaded-quantity fallback, Price list average, cost average, normalisation of a per-piece Stock ID in a per-ct card, Last sale conversion both ways (zero quantity -> unusable), `priceSource` classification (`PRICE_LIST` / `LAST_SALE` / `NONE`), `amount` / `profitLoss` rounding half away from zero (including negative), null rules | unit |
| UT-SV-02 | Zod schemas | `ValueCardsQuery` sorts (`price`, `amount`, `profitLoss` accepted, others rejected), bounds, `from <= to`, `page <= 200`, `q` length, strict unknown keys; `TransactionsQuery` unchanged | unit |
| UT-SV-03 | SQL builders | sort map is an enumeration (no user text in SQL), `NULLS LAST` for the three value sorts in both directions, `LIKE` escape, mode choice `CURRENT` / `RANGE`; the cards and entries fragments are the **same function** as Stock Card's (`groupedCardsSql`, `entriesSql`) | unit |
| UT-SV-04 | shared guard | one instance for both modules: 2 in flight across Stock Card and Stock Value calls, the third waits <= 250 ms then gets the caller's code (`STOCK_VALUE_BUSY` / `STOCK_CARD_BUSY`); slot released on error / timeout; Stock Card's UT-SC-06 passes unchanged against the moved guard | unit |
| UT-SV-A1 | route guard | every stock-value route requires `stock-value:VIEW`; super admin passes; `stock-card:VIEW` and `sale:VIEW` do not | unit |
| IT-SV-M1 | migration | `stock.item_key` and `sale_line.item_key` generated, equal for equal stone (case / space-insensitive, stone code or attributes when empty), different otherwise; `card_key` equal implies `item_key` equal; `sale_line_item_key_idx` exists; the rollback script restores the old shape; Stock Card migration test still passes | integration (DB) |
| IT-SV-P1 | Price list | one Stock ID, `sale_price` 12,500 per ct, 1.240 ct, cost 8,000 -> `price "12500.0000"`, `amount "15500.00"`, `profitLoss "5580.00"`, `PRICE_LIST`, unit CT; two Stock IDs 10,000 / 14,000 per ct with 1 ct each -> `12000.0000`; after a Memo Out of the cheaper one the weights follow the balance; `sale_price = 0` is not a price; a per-piece Stock ID next to a per-ct one is converted value-preservingly; an unpriced Stock ID of a priced card is valued at the card price | integration |
| IT-SV-P2 | fallback weights | a `RANGE` list at a past Due where the card has no balance now still prices from the loaded quantity | integration |
| IT-SV-S1 | Last sale | no Price list: latest approved live Sale line of the same stone wins by (date, created, position); DRAFT / PENDING / REVISION_REQUESTED / REJECTED / deleted / provisional Sales are ignored; other stones do not match, other lots and locations of the same stone do; foreign-currency Sale converted by `exchange_rate`; per-piece line into a per-ct card converted by the line's quantities; `priceRef` carries id, number, date; **no probe row for a card with a Price list** (asserted from the plan or a query counter) | integration |
| IT-SV-S2 | no price | neither source -> `price`, `amount`, `profitLoss` null, source `NONE`, balance still listed, counted in `totals.unpricedCards`; totals skip it; a priced card without cost has `profitLoss = null` and counts in `noCostCards` | integration |
| IT-SV-V1 | engine parity | the TypeScript mirror of `value.ts` equals the SQL result on 200 seeded cards (mixed units, prices, costs, zero weights) | integration (seeded) |
| IT-SV-L1 | list = Stock Card | for the same query, Stock Value rows and Stock Card rows have equal `cardKey`, order (same sort), `balancePcs`, `balanceWeightCt`, `total`, in `CURRENT` and `RANGE` | integration |
| IT-SV-L2 | totals | `totals` = sum over **all** filtered cards, not the page (2 pages of a 60-card set), `pricedCards + unpricedCards = total`, `noCostCards`, amounts as the sum of the rounded row amounts | integration |
| IT-SV-L3 | sorts and paging | each enum sort with `dir`; `price` / `amount` / `profitLoss` nulls last both ways; numbered paging with exact `total`; location filter; search (stone code, lot, vendor, visible Stock ID) | integration |
| IT-SV-L4 | consistency | list `amount` = header `currentAmount` = last chronological row `amount` of the unfiltered detail = detail `totals.amount` (no `q`), for Price list and Last sale cards | integration |
| IT-SV-D1 | detail rows | every row has `price`, `priceSource`, `amount`, `profitLoss`; `amount` = running balance x price rounded 2; `profitLoss` = amount - cost of that balance; sort by `profitLoss` puts nulls last both ways; balances and IN/OUT equal Stock Card's transactions for the same query; Memo Out row `stockId = null`; `opening` valued; filters and sort do not change a row's value | integration |
| IT-SV-D2 | detail bounds | 404 for unknown and malformed key (identical bodies), `STOCK_VALUE_TOO_LARGE` with a seeded 5,001-entry card, `valuation` equals the header's | integration |
| IT-SV-A1 | HTTP authorization | 401 without cookie, 403 without `stock-value:VIEW`, 503 when authorization is unavailable, license denied -> 403; responses `no-store`; a Stock Card-only user is refused | integration (HTTP through the app) |
| IT-SV-B1 | bounds / N+1 | statement count per call from the Prisma query log: list = 1, header = 1, transactions = 2, options = 1, independent of row count (10 vs 1,000 stocks) and of the number of cards that need a Last sale probe | integration |
| IT-SV-B2 | timeout and busy | a deliberately slow query hits the lowered limit -> `STOCK_VALUE_TIMEOUT`; Stock Card + Stock Value calls in parallel -> third gets `BUSY` | integration |
| IT-SV-R1 | roles | the inventory app role can read the new columns and index, still cannot UPDATE/DELETE `stock_movement`; the report transaction is read-only (a write attempt inside it fails) | integration (existing roles test) |
| IT-SV-X1 | Stock Card regression | the whole Stock Card suite (`test/stock-card/**`) passes unchanged after the guard move and exported helpers | integration |

### Master and auth

None. No master or auth code changes; their suites are not required by this feature. `leaf stock-value` is already covered by the catalog tests (UT-SC-C1).

### Manual / measurement (BE-SV-005, results recorded, not claimed in advance)

| ID | Check | Target |
|---|---|---|
| PF-SV-01 | `CURRENT` list at 50,000 stocks / 20,000 cards, half of them without a Price list (probe path), 2 concurrent | p95 <= 600 ms |
| PF-SV-02 | `RANGE` list at 200,000 movements / 20,000 cards, 2 concurrent | p95 <= 800 ms; inventory RSS <= idle + 40 MiB |
| PF-SV-03 | detail at 5,000 entries | p95 <= 200 ms |
| PF-SV-04 | last-sale probe for 20,000 unpriced cards at 200,000 sale lines | <= 250 ms of the list statement |
| PF-SV-05 | one stone with 5,000 sale lines (worst-case probe) | the list stays <= 800 ms; else raise BE-SV-101 |
| PF-SV-06 | `EXPLAIN (ANALYZE, BUFFERS)` of list, header and detail statements recorded in the verification note | index use as designed; if PF-SV-01 misses, test the contingency `stock_active_card_idx` before proposing a relaxed target (Stock Card's own `CURRENT` target was missed, see its [testing](../stock-card/testing.md)) |

Record the exact affected-suite results after edits and the final full results of `backend-api-inventory` before handoff (`npm run typecheck`, `lint`, `test`, `build`; commands from `package.json`).

## Security review before handoff

Follow [security review](../../../../workflow/security-review.md) after tests pass: both reviewers on the same final source revision, once. Focus: authorization of every read (Stock Card grant must not open Stock Value), SQL fragment construction (sort map, kind arrays), the price and cost values bound from statement A into B, `LIKE` escaping, Stock ID leakage, cost inference through Profit/Loss (accepted, SQ-SV-09), response size bounds, the shared guard.

| Reviewer | Source revision / changed scope | Status | Evidence / ticket IDs |
|---|---|---|---|
| `sec-auditor` | | not run | |
| `security-auditor` | | not run | |

## Service acceptance

| Case ID | Rule / operation / TODO ID | Setup | Action | Expected outcome | Check type | Evidence / result |
|---|---|---|---|---|---|---|
| AC-SV-01 | Price list and Amount (BE-SV-003) | Load 2 pcs 1.240 ct, Sale Price 12,500 per ct, cost 8,000 per ct | open list and card | Price 12,500.0000 "Price list", Cts, Amount 15,500.00, Profit/Loss 5,580.00 | IT-SV-P1 | not run |
| AC-SV-02 | Weighted price (BE-SV-003) | two Stock IDs of one lot, 10,000 and 14,000 per ct | open the card | Price 12,000.0000 | IT-SV-P1 | not run |
| AC-SV-03 | Last sale (BE-SV-003) | Stock ID without Sale Price, an approved Sale of the stone at 9,800 per ct | list | Price 9,800.0000 "Last sale", number and date; a deleted Sale is ignored | IT-SV-S1 | not run |
| AC-SV-04 | No price (BE-SV-003) | neither source | list | "-" in Price / Amount / Profit-Loss, balance shown, counted | IT-SV-S2 | not run |
| AC-SV-05 | Totals (BE-SV-003) | 60 cards over 3 pages | read page 1 | Total = all 60 | IT-SV-L2 | not run |
| AC-SV-06 | Consistency with Stock Card (BE-SV-003) | same query on both reports | compare | same keys, balances, totals; Stock Value amounts consistent in list, header, rows | IT-SV-L1/L4/D1 | not run |
| AC-SV-07 | Permission (BE-SV-004) | users with `stock-card:VIEW` only, `stock-value:VIEW` only, both | call every route | 403 / 200 as designed | IT-SV-A1 | not run |
| AC-SV-08 | Bounds (BE-SV-004) | 1,000 stocks, 5,001-entry card, slow query, parallel calls on both reports | call | statement counts fixed; 422 / 503 codes | IT-SV-B1/B2, IT-SV-D2 | not run |
| AC-SV-09 | Capacity (BE-SV-005) | seeded 50,000 stocks / 200,000 movements / 200,000 sale lines | PF-SV-01...06 | targets met or the contingency / scale-out ADR is raised | PF-SV | not run |
| AC-SV-10 | Rollback (BE-SV-001) | migrated database | run the rollback script | old shape, Stock Card unaffected | IT-SV-M1 | not run |

## Results

None yet (design only).


## SA revision 2 delta (pending-review, INV-20261217-004)

| ID | Test | Expect |
|---|---|---|
| UT-SV-R2-1 | `valuate()` unit (`domain.test.ts`): AED stock 8,000 per pc, rate 10, company THB | price 80,000.0000, amount for 4 pcs 320,000.00, P/L = amount - cost |
| UT-SV-R2-2 | mixed card THB 1,000 x 2 pcs + AED 8,000 x 2 pcs, rate 10 | weighted price (2,000 + 160,000) / 4 = 40,500 |
| UT-SV-R2-3 | stock in an unknown currency (no rate) | card has no Price list: Last sale, else NONE; never a partial average |
| IT-SV-R2-1 | DB integration (`stock-value.db.integration.test.ts`, stub rates map): AED stock 8,000, rate 10 | list price / amount / P/L = 80,000 / 320,000 / 289,400 (cost 30,600); header `currentAmount` and the last detail row equal the list amount |
| IT-SV-R2-2 | mixed THB + AED card | converted weighted average; totals sum converted amounts |
| IT-SV-R2-3 | company-currency stock | rate 1, results identical to revision 1 (regression) |
| IT-SV-R2-4 | missing rate | `unpricedCards` counts the card, warn log once |
| IT-SV-R2-5 | master down / timeout, no fresh copy | `503 MASTER_UNAVAILABLE`, no transaction opened, no guard slot taken; a fresh copy (<= 60 s) still serves |
| IT-SV-R2-6 | `MasterApi.currencyRates`: 60 s TTL, single-flight (10 concurrent calls = 1 transport call), 404 from an older master -> 503 | as stated |
| IT-SV-R2-7 | master `currency-rates` route (`backend-api-master/test`): excludes the company currency and null rates, <= 500, 401 without token, a changed Setup rate is returned on the next call | as stated |
| IT-SV-R2-8 | statement counts stay 1 / 1 / 2 | unchanged |


## SA revision 3 delta (approved 2026-12-17: cumulative Profit/Loss)

| ID | Test | Expect |
|---|---|---|
| UT-SV-R3-1 | pure `cumulativePl(entries)` (`domain.test.ts`): worked example of decisions D-R3-5 (load 7 x 7,650; sale 53,550; sale 1,000 AED x rate 10; memo out; transfer out 7,650) | running values -53,550.00, 0.00, 10,000.00, 10,000.00, 17,650.00; never uses the remaining stock |
| UT-SV-R3-2 | per kind: Merge/Split in/out, Transfer in/out, Adjust +/-, reversals; Sale and Memo cost 0 | in = minus cost, out = plus cost back, memo neutral, reversal nets to zero |
| UT-SV-R3-3 | rounding: line 100.00 at share 1/3 x rate 33.3333 | one rounding of the Sale amount to 2 places, half away from zero; `-0` shows `0.00` |
| UT-SC-02 (existing) | kind registry coverage | a new kind must be classified (sale-return rule registry-ready) |
| IT-SV-R3-1 | DB integration: seeded card of D-R3-5 | detail rows, closing Total and header `currentProfitLoss` equal the cumulative values; list card P/L = detail Total |
| IT-SV-R3-2 | Start / Due filter | `opening.profitLoss` = cumulative before Start; row values unchanged by Start, `q`, sort, page; Total at Due; list value ignores Start, honours Due |
| IT-SV-R3-3 | Sale of a line split across two cards (PER_CT and PER_PCS lines) | amount allocated by weight / pieces share, sums to the line amount |
| IT-SV-R3-4 | Sale in AED with the Sale's own rate, then Setup rate changed | P/L unchanged (stored rate used) |
| IT-SV-R3-5 | Sale edited / deleted (reversal) | no residual amount; entry dropped, cumulative returns |
| IT-SV-R3-6 | Transfer between locations | source +cost, destination -cost; sum of the two cards unchanged |
| IT-SV-R3-7 | card with no movement in scope; stock with cost 0 | `0.00` (not "-"), `noCostCards` counts the cost-0 holding card |
| IT-SV-R3-8 | `sort=profitLoss` list and detail, both directions | ordered by the cumulative figure, ties chronological |
| IT-SV-R3-9 | list `totals.profitLoss` over the whole filtered set | equals the sum of every card's value, not the page |
| IT-SV-R3-10 | statement counts | 1 / 1 / 2 unchanged; Stock Card output byte-identical (regression, `withPl` is opt-in) |
| PF-SV-R3 | EXPLAIN / timing of list and detail with P/L at the PF-SV volume | targets of PF-SV-01...06 still met; else raise the BE-SV-101 contingency |

### SA revision 3 results (BE-SV-301...304, 2026-12-17, disposable PostgreSQL 18.6, `sv3-it-pg`, removed afterwards)

| Area | Result |
|---|---|
| `domain.test.ts` (UT-SV-R3-1...3 and UT-SV-R3-10 Stock Card text opt-in) | 28 -> 29 tests green (the rev 1 / 2 P/L expectations of `valuate().value()` were removed: it now returns the amount only) |
| `stock-value-pl.db.integration.test.ts` (new, IT-SV-R3-1...10) | 9 tests green: worked example -53,550 / 0 / 10,000 / 10,000 / 17,650, Start / Due, split line (weight and pieces share), stored rate, reversed / deleted / provisional Sale, Transfer, no-cost card, sorts and whole-set totals, statement counts 1 / 1 / 2 |
| existing `stock-value*.db.integration` files | updated to the cumulative meaning (the fixtures now write the Load's `cost_delta_base`): 25 + 5 tests green; the IT-SV-S1 probe test counts only sale_line nodes under the Price-list gate (the Sale-amount CTE reads sale_line once) |
| inventory full run | 44 files, 504 passed, 13 skipped (pre-existing), 0 failed; `tsc --noEmit` and `eslint src test` clean |

Deviations from the design text (recorded, none changes the contract): (1) `opening.profitLoss` without a Start is `"0.00"`, as the rev 1 opening was for a priced card (decisions D-R3-3 said null); the frontend only shows the opening with a Start. (2) `noCostCards` = holding cards whose ACTIVE stocks all have unit cost 0 (a new boolean `no_cost` in `v` replaces `avg_cost`). (3) CURRENT mode nets the cost per card and document (`pdoc`, zero-net documents dropped) instead of a plain linear sum, so the list value equals the detail Total even for a document whose net quantity is zero.

**PF-SV-R3 (synthetic, 20,000 cards / 20,000 stocks / 40,000 movements / 20,000 Sale line allocations, half the cards unpriced, one run of 5, `runReport` + the real statements, 512 MiB container)**:

| Statement | rev 2 baseline (median) | rev 3 (median) |
|---|---|---|
| CURRENT list (amount sort) | 706 ms | 1,037 ms |
| CURRENT list (profitLoss sort) | 656 ms | 1,047 ms |
| RANGE list with Due | 1,009 ms | 1,352 ms |
| header | 11 ms | 16 ms |
| detail (page 1) | 27 ms | 33 ms |

The P/L adds about 340 ms to each list statement at this volume (the Sale-amount aggregate and the per-document cost netting hash / sort spill to disk at the default `work_mem`). The list baseline already exceeds PF-SV-01 (600 ms) on this synthetic set, and the larger PF-SV volumes (50,000 stocks / 200,000 movements) were not seeded. **Not closed:** PF-SV-01 / 02 are unmet at this volume; the BE-SV-101 contingency (and a relaxed target decision, as for Stock Card's own CURRENT target) is raised to the parent / SA. Header and detail are within PF-SV-03.

## sec-auditor review (2026-12-17, stock-value rev 3)

Focused read-only review of the uncommitted rev 3 diff (backend `card.ts` `saleAmountsCte` / `withPl`, `value.ts` `currentPlCtes` / `calcCtes`, `card-kinds.ts`; frontend P/L colour, tooltip, NumberInput padding, load-table widths). Outcome: **clear**, no actionable finding, no investigation ticket.

- SQL: every new CTE is built with `Prisma.sql` and bound parameters (`cardFilter`, kinds array, dates, `cardKey`). `Prisma.raw` is used only for fixed internal expressions (`amountOf` / `basisOf` on column names), never for request values; `stats.price_exact` re-enters as a bound `::numeric` parameter.
- Scope / exposure: `sl` is restricted to the selected cards (`card_key` filter) and to `APPROVED`, `deleted_at IS NULL`, `NOT provisional` Sales; it is used only by the stock-value path (`withPl` opt-in, Stock Card never sets it). The Sale amount is returned only as an aggregated cumulative P/L inside the existing stock-value route and grant (no per-sale ids or customers added to the response).
- Resource bounds: one aggregate pass per statement, no per-card query; list stays paged, detail keeps `CARD_MAX_ENTRIES`. Advisory: the already recorded PF-SV-01/02 miss (about +340 ms, spills at default `work_mem`) is a performance item for the parent / SA, not a security finding; it stays within the 4 GB / 2 vCPU budget at the measured volume.
- Frontend: no `dangerouslySetInnerHTML` / raw HTML / `href` additions; tooltip `title` and colours render values as React text. Limit: tests were not re-run by this review.

## security-auditor review (2026-12-17, stock-value rev 3)

Scope: uncommitted diff on `test/17-12-26-manual-test` (card.ts `saleAmountsCte` / `entriesSql withPl`, value.ts `currentPlCtes` / `calcCtes`, card-kinds.ts, frontend P/L colour + tooltip, NumberInput read-only padding, load-table min widths, tests). Read-only static review; no code run, no live service.

- SQL: every new fragment is `Prisma.sql` with bound values (`cardFilter`, kinds array, dates, card key); the only `Prisma.raw` use is the pre-existing constant-expression helpers (`amountOf`); the removed `profitOf` is gone. No injection path.
- Authorization / data scope: `sl` reads only `sale.status = 'APPROVED' AND deleted_at IS NULL AND NOT provisional`, joined to the already-selected cards; it adds an aggregate amount per card, behind the same report guard and route as the existing list/header/detail. No per-user or cross-tenant data is added (service is single-tenant like the existing Stock Card / Last-sale reads). Document-level discount/tax are not allocated (Q-SV-29), so no unrelated sale data leaks.
- Money: NULLIF guards division by zero; one rounding, `COALESCE(rate, 1)`; sale return kind absent is documented in card-kinds.ts with UT-SC-02 as a build guard. No security-relevant mismatch found.
- Resources: bounded by the page/card set (`card_key IN (SELECT ... FROM g)`), fixed statement count (list 1, header 1, detail 2); PF-SV-R3 list 1.0-1.35 s on the 4 GB / 2 vCPU budget is accepted, with a work_mem spill noted; advisory: re-measure if sale_line_alloc grows by an order of magnitude.
- Frontend: no `dangerouslySetInnerHTML` / raw HTML / new link or storage sinks in the diff; tooltip text is rendered by React (escaped). Errors unchanged (AppError codes, no SQL text).

Outcome: clear. 0 confirmed or needs_validation findings; no investigation ticket created. Hardening (non-vulnerability): none required.

## SA revision 6 results (BE-SV-601…604, 2026-12-21)

Disposable PostgreSQL 18.6 (`f1-it-pg`, 127.0.0.1:55432, both schemas migrated incl. `20261221090000_stock_hold_unit_price`; removed afterwards). Never the dev DB.

| ID | Where | Result |
|---|---|---|
| UT-SV-R6-01 | inventory `test/stock-value/domain.test.ts` | pure `valueAmount` / `reservedValue`: worked example 22,000 / 16,000, memo + reserve, NULL price at card price (14,000 = today), NONE card (Reserve price only; `null` while in hand or unpriced reserved), SQL opt-in (Stock Card text has no `unit_price_base`) — 36 tests green |
| UT-SV-R6-02 | master `test/trade-document/reserve-hold-price.test.ts` | lot share over two stocks (PER_CT and PER_PCS), two lines on one stock (amount-weighted), AED rate 10 (300 → 3,000.0000), line discount in the amount, document discount not an input, mixed units / no basis → no price — 7 green |
| IT-SV-R6-01…03 + fallback + budget | inventory `test/stock-value/stock-value-reserve.db.integration.test.ts` | D-R6-6 rows LS-1 10 / 20,000 / −10,000; RS-1 OUT 2 / 8 / 22,000; SL2 OUT 3 / 5 / 16,000 / −1,000; list = header = totals (reserved 2, 6,000.00); Stock Card balances equal row by row; release drops the Reserve row (Amount 14,000); RANGE Due between Reserve and Sale = 8 / 22,000; balance-0 reserved card listed; NULL price → card price; statement counts list 1, RANGE 1, header 1, transactions 2 — 6 green |
| IT-SV-R6-04 | same file | stored / price-only replay (hash, revision and movements unchanged) / cleared when absent / new revision; 422 for `-1`, 5 dp, text, number; Memo Out never stores a price |
| IT-SV-R6-05 | master `test/scripts/reserve-price-backfill.db.integration.test.ts` (3 green) + inventory `test/phase2/own-stock.db.integration.test.ts` (end to end through the real saga and inventory) | refresh at the applied revision with the priced applied set; skips SYNCING / unapplied / never held / empty; back-fill idempotent (same payloads twice), dry run sends nothing; e2e: approval's single PUT stores 500.0000; create stores it; a price-only edit sends one replay PUT; a note-only edit sends none |
| Regression | inventory full run | 46 files: 42 passed, 4 skipped; 528 tests passed, 13 skipped, 0 failed (R3 / R4 / R5, Stock Card, phase 2, sale). Rev 1 tests updated only for the additive `reserved*` totals and the parity mirror (Balance = on hand, reserved at card price when no Reserve price). Stock Card SQL text + bound values hash-identical before / after (list CURRENT / RANGE, header, detail, book view) |
| Master full run | `PARTNER_TEST_DATABASE_URL` | 122 files: 118 passed, 3 skipped, 1 failed in `beforeAll` (`company-profile.logo.db.integration`: `company_profile_pkey` already present on the shared disposable DB; unrelated, no rev 6 code involved); 1,174 tests passed, 25 skipped |
| Static | both services | `tsc --noEmit` and `eslint src test` clean |

**N+1 review (list, header, transactions, hold PUT, back-fill).** List / header: the reserve data is one aggregate over the selected cards' ACTIVE stocks with one `LATERAL` probe per stock inside the same statement (`stock_hold_stock_idx`, EXPLAIN checked); RANGE and detail read the reserve channel in the existing `entriesSql` pass (`rh` = unique (document, stock) row, no fan-out). Statement counts measured with 6 reserve cards: 1 / 1 / 1 / 2, same as with one card (IT-SV-B1 with 310 cards still 1 / 1 / 2). Hold PUT: + 1 set-based statement on a Reserve replay only. Master: price = 1 bounded read per PUT (≤ 200 lines + allocations); the no-release refresh adds 2 reads and at most 1 PUT per save, never per line. Back-fill: keyset pages of 200, one Reserve at a time.

**PF-SV-R6 (synthetic, 20,000 cards / 20,000 stocks / 24,000 movements / 4,000 Reserve holds, half with a Reserve price; half the cards unpriced; no Sale allocations; median of 5, in-process statements, same disposable PG):** CURRENT list (amount sort) 982 ms, (profitLoss sort) 1,088 ms, RANGE list with Due 1,592 ms, header 17 ms, detail page 46 ms. Not a same-dataset A/B with rev 5 (the old code is not kept); against PF-SV-R3 (different dataset with Sale allocations) the list stays in the same band, RANGE about +240 ms (the reserve rows and the reserve channel now enter the RANGE pass). PF-SV-01 / 02 remain unmet as already recorded for rev 3 (BE-SV-101 contingency with the parent / SA); header and detail are within PF-SV-03.
