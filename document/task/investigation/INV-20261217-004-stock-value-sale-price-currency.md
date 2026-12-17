# INV-20261217-004 — Stock Value: Price list in a foreign currency is counted as company currency

## Tracking

- Ticket revision: 1
- Status: resolved (option 2b, SA rev 2 approved and implemented 2026-12-17)
- Owner: backend. Valuation is in `backend-api-inventory`. The frontend only labels the column.
- Priority: awaiting user review. The tester's view is **high if confirmed**: stock value and profit/loss are wrong by the exchange rate (×10 for AED in dev) for every stock priced in another currency.
- Auditor / mode / run ID: manual-tester, observed during the Merge/Split check; code read to locate the cause. The owner asked to open this ticket on 2026-12-17.
- Date and audit scope: 2026-12-17; Report › Stock Value list. The Stock Value detail page was not opened.
- Source commit, dirty paths, and relevant content hashes: branch `test/17-12-26-manual-test` at `51285d4` (origin/dev), clean tree.
- Related ticket / root-cause fingerprint:
  - Report [2026-12-17-merge-split-transfer-location](../../testing/user-check/2026-12-17-merge-split-transfer-location.md), "Seen outside this check".
  - Fingerprint `stock-value-sale-price-currency`.
  - Related but separate: INV-20261214-002, row prices on documents (resolved), and INV-20261204-002 E-5, Stock Value unit label.
- Category: hardening. A functional money defect, with no security impact.
- Verdict: not-applicable. The functional defect still needs owner confirmation of the intended valuation currency.

## Evidence and impact

- Observed on Stock Value, row Safe / B2-DISDEVVSSQA. This is stock 5747042, from MS-2. Its source stocks were loaded with sale price **8,000.00 AED** per pc; the Merge/Split picker shows "8,000.00 AED · pcs".

| Field | Shown | Expected if the list price is converted to THB (dev rate AED = 10) |
|---|---|---|
| Price | 8,000.00, "Price list", unit Pcs | 80,000.00 per pc |
| Amount (4 pcs) | 32,000.00 | 320,000.00 |
| Profit/Loss vs THB cost 30,600.00 | 1,400.00 | 289,400.00 |

- Other rows priced in AED have the same pattern. For example, Safe B shelf 2 / LOT4 is 300 AED per ct and is shown as 300.00.
- Affected file: `backend-api-inventory/src/modules/stock/value.ts`.
  - `:90-98`: `listPrice = average((s) => s.salePrice)` averages `stock.sale_price` as it is.
  - `:121` and `:138`: the SQL averages `sale_price` too.
  - The stock row has `currency_code` (`prisma/schema.prisma`, model `stock`, `sale_price` / `currency_code`), but the list price path never uses it.
  - The Last sale path does convert: `lastSalePrice` (`:70-79`) multiplies by the line's `exchangeRate`.
  - Profit/Loss then subtracts `unit_cost_base`, which is in company currency, from that unconverted amount (`:104-106`).
- Impact:
  - Stock value and profit/loss are understated or overstated by the exchange rate for any stock whose sale price is not in the company currency.
  - Cards that mix currencies average numbers in different currencies.
- Missing validation fact:
  - The owner should confirm that Stock Value is meant to be in the company currency.
  - The owner should confirm which rate to use: the Setup › Currency selling rate as of today, or the stock's own load rate.

## Proposed work

- Allowed code scope and assigned implementation role: backend, `backend-api-inventory/src/modules/stock/value.ts` (and `card.ts` if shared) and the report tests. Frontend only if a currency label is added.
- Suggested remediation (owner chooses the rate):
  1. Convert each stock's `sale_price` to company currency before the weighted average, using the Setup › Currency selling rate. This rate is the same as the one the trade documents use.
  2. Convert using the rate saved on the stock when it was loaded, if one exists.
- SA design / contract / flow / dependency change needed:
  - SA confirms the valuation currency and rate source in the stock-value design. The response shape need not change.
  - Reading master's currency rates from inventory may be a new dependency. SA decision.
- Acceptance criteria:
  - A stock priced 8,000 AED per pc, with AED = 10, values at 80,000 THB per pc on Stock Value.
  - A card mixing THB and AED stocks averages converted prices.
  - Profit/Loss is computed in the company currency.
  - Unit and DB integration tests cover a foreign-currency stock and a mixed card.
- Safe verification plan and prerequisites: dev or disposable DB with one AED-priced stock and one THB-priced stock in the same card; compare Stock Value with a hand calculation.

## User selection and approval

- Approved ticket revision: 1, option 2 (convert with the rate saved when the stock was loaded)
- Actual user instruction / approval evidence: "INV-004 เลือกแบบ 2" (owner, 2026-12-17)
- Approval date: 2026-12-17
- Separate approved SA bundle/revision, if required: **required**. SA rev 2 of `stock-value`, approved by the owner 2026-12-17 ("อนุมัติแบบ stock-value rev 2"). The data option 2 assumed does not exist (finding below), so implementing it needs a schema and flow change.

### Finding after selection (2026-12-17): there is no saved rate for the sale-price currency

- `inventory.stock` has `sale_price` and `currency_code` but no exchange rate column (`prisma/schema.prisma`, model `stock`).
- The only saved rate is `load_to_stock_source.exchange_rate`. That is the rate of the **purchase** currency (`purchase_currency`), not of the stock's sale-price currency.
- Stocks made by Merge/Split, Transfer or Adjustment have no `load_row_id`. They keep only the source's `load_id`.
- Dev data shows the two rates are unrelated:

| Stock | Stock `currency_code` | Load source currency : rate |
|---|---|---|
| 260026, and 5747042 from its Merge | AED | AFN : 100 |
| 260025, and 5747041 from its Transfer | AED | AED : 1 (rate 1 for a non-company currency) |
| 5747039 / 5747040 (Split) | THB | AED : 1 |

- Using the load rate would therefore convert AED prices with the AFN rate, or with 1.

#### Ways forward (owner / SA decide)

- (2a) Add a rate snapshot to `stock`, for example `sale_exchange_rate`.
  - Load to Stock fills it from Setup › Currency for the stock's `currency_code` on the load date.
  - Merge/Split and Transfer copy it from the source; a Merge of different rates needs a rule.
  - Existing rows need a backfill rule.
  - This is a schema, flow and contract change, so it needs an SA design and approval.
- (2b) Switch to option 1: convert with the current Setup › Currency selling rate. No schema change, but inventory must read master's rates, which needs an SA dependency decision.
- Implementation is held until the owner picks 2a or 2b.

### Owner decision (2026-12-17): 2b

- Evidence: owner replied "2b" after the 2a/2b comparison (2026-12-17).
- Meaning: Stock Value converts each stock's Price list `sale_price` to company currency with the **current** Setup › Currency selling rate (same rate the trade documents use). No schema change.
- SA bundle (2026-12-17): **SA rev 2 of stock-value, approved by the owner 2026-12-17 ("อนุมัติแบบ stock-value rev 2")**: [decisions](../../apps/backend/inventory/stock-value/decisions.md#sa-revision-2-pending-review-price-list-in-the-stocks-own-currency-inv-20261217-004-option-2b), [ADR-0057 Revision 2](../../adr/0057-stock-value-report-in-inventory-service.md), TODO rows BE-SV-201...204 in [stock-value](../todo/stock-value.md).
- (Superseded) Next: SA designs how inventory obtains master's current rates (dependency/contract, caching within 4 GB / 2 vCPU, behaviour when master is unavailable or a rate is missing); owner approves once; then backend implements.

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md); counts persist across roles,
revisions, and sessions for the same cause. Do not allocate a fresh budget on handoff.

- Selected work ID / root-cause fingerprint: `stock-value-sale-price-currency`
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: none (pass 1 delivered 2026-12-17, awaiting parent integration and security reviews)
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none (SA rev 2 approved by the owner 2026-12-17).
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | backend / SA rev 2 (approved 2026-12-17) | `sale_price` is in the stock's currency and was valued as company currency | master `GET /internal/v1/inventory/currency-rates`; `MasterApi.currencyRates()` (60 s + single-flight); `fx` CTE and `sale_price x fx_rate` in `pl_price`; rate gap removes the card's Price list | inventory `tsc` / `eslint` clean; inventory suite 491 passed (one `stock-card` afterAll timeout under parallel load, passes alone; stale fixture rows cleared); stock-card + stock-value + platform 175 passed; master `tsc` / `eslint` clean, `inventory-internal` 74 passed | none pending; parent runs both security reviews once on this revision |

- Assigned owner and start date: backend, 2026-12-17
- Changed files / implementation revision: backend-api-master `src/inventory-internal/inventory-internal.{controller,service}.ts`, `test/inventory-internal/currency-rates.db.integration.test.ts`; backend-api-inventory `src/platform/master-api.ts`, `src/modules/stock/value.ts`, `src/modules/reports/stock-value/routes.ts`, `src/app.ts` (one line), `test/stock-value/{domain.test.ts,stock-value-fx.db.integration.test.ts,stock-value.db.integration.test.ts}`, `test/platform/platform.test.ts`. Uncommitted, no schema / package / frontend change.
- Checks performed, results, and limitations: disposable Postgres 18.6 (port 55447, removed afterwards). UT-SV-R2-1...5, IT-SV-R2-1...8 pass; IT-SV-R2-5 covered at route level with a failing master stub (no transaction, no guard slot); no N+1 review finding: statements stay 1 / 1 / 2 (IT-SV-B1 + IT-SV-R2-8), the rates are two bound arrays in one statement, master is called at most once per 60 s per process. Limitation: master 401 is proved through the class-level guard metadata and guard call, not an HTTP round trip.
- Follow-up auditor and verification evidence:
- Remaining risk or reopened validation gap:
- Completion report under document/task/done/:
- Final status / date: resolved, 2026-12-17. Both security reviews clear (advisories only: master rate string not format-checked; a 0 rate is not treated as missing). Dev-app check 2026-12-17 after restarting master + inventory (inventory needed a second restart: node started before tsc finished writing dist): Stock Value row Safe / B2-DISDEVVSSQA shows 80,000.00 Price list, Amount 320,000.00, Profit/Loss 289,400.00 (matches the expected table); LOT4 300 AED/ct shows 3,000.00.

## sec-auditor review (2026-12-17)

- Scope: focused read-only review of the uncommitted SA rev 2 backend diff (master `currency-rates` route and service; inventory `master-api.ts` cache, `value.ts` fx CTE, `routes.ts`, `app.ts`). Tests were read, not re-run.
- Result: clear, no actionable finding.
- Auth: the new `GET currency-rates` sits in a controller with a class-level `@UseGuards(InventoryServiceTokenGuard)` and `@InventoryInternalRoute()`, so it needs the service token like its siblings. It has `Cache-Control: no-store`, and nginx does not route `/internal`.
- SQL: the fx CTE binds the codes and rates as `text[]` and `numeric[]` parameters and the company code as `text`. No string interpolation of external data. An empty map yields empty arrays.
- Cache and DoS: one in-process copy for 60 s, capped at 500 entries, with a single in-flight request. Failures are not cached and a master 404 becomes 503, so nothing is poisoned. The master query is bounded by `take: 500`. Rates are read before the report transaction, so no guard slot or connection waits on master. The log carries only currency codes and requestId.
- Advisory (not a ticket): rate strings from master are not format-checked before the `::numeric` cast. Master is trusted and 4-decimal, so a bad value would only fail the report with a 500. Optional hardening.
- Limit: master 401 is proved through guard metadata, not an HTTP round trip (as the backend noted).

## security-auditor review (2026-12-17)

- Scope: uncommitted working tree (branch test/17-12-26-manual-test), backend-only files of SA rev 2 and their tests; static read, no code run, no live services.
- Authz: `GET /internal/v1/inventory/currency-rates` sits in the class guarded by `@InventoryInternalRoute()` + `InventoryServiceTokenGuard` (service token, `/internal` not routed by nginx); `Cache-Control: no-store`; no user input reaches it. Clear.
- SQL: rates enter `fxCte` only as two bound arrays (`unnest(${keys}::text[], ${values}::numeric[])`) and the company code as a bound `::text`; no raw interpolation added. Clear.
- Money: a priced stock with no rate (`fx_rate` NULL) removes the whole Price list (no silent 1.0 fallback); `null` company currency = rate 1 only when master reports no company currency (no gap alarm in that case). Master down or 404 gives 503, never cached; rates fetched before the report transaction (no pool or guard slot held). Clear.
- Bounds: cache single entry, 60 s, <= 500 entries, single-flight cleared on settle; master query `take: 500`. Error leakage: refusal 404 mapped to MasterUnavailable, no upstream body returned. Clear.
- Advisory (hardening, not a vulnerability, no severity): the rate string is cast to numeric without a `> 0` check in inventory; a master `sellingRate` of 0 or one that rounds to 0.0000 via `toFixed(4)` would value the Price list as 0 without a warning. Consider treating non-positive rates as missing. Status: clear, with this one optional hardening note.
