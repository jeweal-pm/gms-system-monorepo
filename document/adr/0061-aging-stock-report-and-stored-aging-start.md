# ADR-0061: Aging Stock report in `backend-api-inventory` with a stored aging start per Stock ID

- Status: **Accepted** (owner 2026-12-01 "อนุมัติ": UI revision 1 + SA revision 1, SQ-AG defaults; Q-AG-03 and Q-AG-10 per the owner answers)
- Date: 2026-12-01
- Feature / source UI revision: `aging-stock` / UI revision 1 (**pending-review**; [ui-spec](../apps/frontend/aging-stock/ui-spec.md), questions Q-AG-01…14 in [open-questions](../apps/frontend/aging-stock/open-questions.md))
- SA revision: 1 ([decisions](../apps/backend/inventory/aging-stock/decisions.md))
- Deciders: project owner (approval pending)
- Approval evidence: none. The owner request of 2026-12-01 (Thai, relayed by the parent: "จาก Closing Stock เปลี่ยนเป็น Aging Stock … sa … ถ้าเปลี่ยน location จะนับวันใหม่ทันที" — rename Closing Stock to Aging Stock; when a stock's location changes, aging restarts immediately) authorizes this design work only.
- Supersedes / related ADRs: **follows** [ADR-0056](0056-stock-card-report-in-inventory-service.md) D1 (report modules in `backend-api-inventory`), D4 (book balance = on hand + reserved), D8 (bounds) and **withdraws the Closing Stock remark of its D12** (see D10 below); **reuses** [ADR-0057](0057-stock-value-report-in-inventory-service.md) D3/D4 price sources (applied per Stock ID instead of per card) and its shared `ReportGuard` (D10); **depends on** [ADR-0060 Stock Transfer Location](0060-stock-transfer-location-document.md) D3/D9 (every transfer creates a new Stock ID; edits re-apply with new IDs) and [ADR-0060 Merge/Split](0060-merge-split-own-stock.md) D6/D11 (results are new Stock IDs; `ref_doc_date` inherited); [ADR-0059](0059-stock-adjustment-document.md) (adjustments never move a stock); [ADR-0052](0052-load-to-stock-in-backend-api-inventory.md) D1/D6; [ADR-0016](0016-per-user-menu-action-permissions.md) / [ADR-0020](0020-username-login-and-permission-matrix-v2.md) (catalog); [ADR-0024](0024-production-host-4gb-2vcpu.md); [ADR-0025](0025-gms-domain-routing-and-trpc.md) (inventory = REST).
- Frontend TODO / bundle: [task/todo/aging-stock.md](../task/todo/aging-stock.md) (FE-AG by ui-spec, BE-AG by SA); service bundle [inventory/aging-stock](../apps/backend/inventory/aging-stock/decisions.md); flow [aging-stock-flow](../diagram/aging-stock-flow.md).

## Context

The owner renames the Report menu **Closing Stock** to **Aging Stock**: one row per own Stock ID with its Load date, Load no., Account, Stone code, **Aging** (days held; red over 365) and a Balance group Pcs / Weight / Price / Amount. **When a stock's location changes, its aging restarts on that day.**

Facts from the checkout (2026-12-01, branch `fix/30-11-26-ui`):

- `inventory.stock` keeps the original Load date in `ref_doc_date` / `ref_doc_no` on every row, including rows created by transfers and Merge/Split (copied or inherited for FIFO age).
- **Stock Transfer Location** (`modules/stock/transfer.ts`) never moves a row: it inserts a **new Stock ID** at the new location with `transferred_from_uuid`, and `stock_transfer_line.new_stock_uuid` points to it; the date is `stock_transfer.doc_date`. Editing an applied transfer reverses it (new row `REVERSED`) and re-applies with new Stock IDs (ADR-0060 D9), so a live row always belongs to exactly one applied transfer line.
- **Merge/Split** (`modules/stock/convert.ts`) inserts new Stock IDs whose location may be edited; results inherit `ref_doc_date` from the source (Split) or the oldest source (Merge). A result can be the source of a later Merge/Split or transfer (re-conversion, ADR-0060 merge/split D12), so a result's history can be a **chain** of documents.
- **Stock Adjustment** (`modules/stock/adjust.ts`) changes quantities of an existing stock at its own location; it never changes `location`.
- A **Load edit** (`modules/stock/stock.ts` line 112) may rewrite `location` and `ref_doc_date` of an untouched Load row in place (a correction of the receipt, not a move).
- There is **no** Aging Stock API; the auth catalog has group `closing-stock` with leaves `closing-stock-primary` / `closing-stock-consignment` (nine actions each), the sidebar shows one placeholder link, and `auth-trpc.router.ts` lists two "Closing Stock (…)" menu entries.

## Decision

**D1: Placement.** Aging Stock is the read-only module `src/modules/reports/aging-stock/` of `backend-api-inventory` (Hono, REST `/api/inventory/v1/aging-stock`, port 3301), SQL in `src/modules/stock/aging.ts` next to `card.ts` / `value.ts`. It reads inventory tables only (`stock`, and `sale` / `sale_line` for the Last sale price). No new service, gateway, container, network, secret, volume, cache, worker or package.

**D2: Rows.** Own stock only: `inventory.stock` with `status = 'ACTIVE'` and a book balance (`on_hand + reserved`, ADR-0056 D4) with pieces > 0 or weight > 0; one row per Stock ID. Stock that is out on Memo Out is excluded while it is out. Memo Stock (consignment, `partner.memo_stock`) is not in revision 1 (Q-AG-05).

**D3: Stored aging start (chosen over derivation).** `inventory.stock` gains two columns, written in the same statement that creates or edits the row:

| Column | Type | Meaning |
|---|---|---|
| `aging_start_date` | `date NOT NULL`, CHECK `aging_start_date >= ref_doc_date` | the day aging counts from |
| `aging_start_kind` | `varchar(12) NOT NULL`, CHECK IN (`LOAD`, `TRANSFER`, `MERGE_SPLIT`) | why: original load, or a restart by a location change; `agingRestarted = kind <> 'LOAD'` |

Writer rules (all in the `stock` component, the only writer of stock rows):

| Writer | `aging_start_date` | `aging_start_kind` |
|---|---|---|
| Load to Stock apply (`stock.ts` insert) | `ref_doc_date` | `LOAD` |
| Load edit of an untouched row (`stock.ts` update) | the new `ref_doc_date` (a location correction on a Load row is **not** a restart) | `LOAD` |
| Stock Transfer Location apply (`transfer.ts` insert) | `greatest(ref_doc_date, stock_transfer.doc_date)` | `TRANSFER` when the transfer date is later than `ref_doc_date`, else `LOAD` |
| Merge/Split apply (`convert.ts` insert), per result | if at least one source of the result (Split: its one source; Merge: all sources) has the **same location** as the result (`upper(btrim())`), the **earliest** `aging_start_date` among those same-location sources, with that source's kind (inherit); otherwise `greatest(result.ref_doc_date, merge_split.doc_date)` (restart) | inherited kind, or `MERGE_SPLIT` on restart (`LOAD` when the restart date equals `ref_doc_date`) |
| Stock Adjustment, holds, Memo Out / Return, Sale | never changed | never changed |
| Reversals (transfer / Merge/Split) | unchanged: the reversed new row becomes `REVERSED` (excluded); the source keeps its own start | unchanged |

`agingDays = greatest(0, asOf − aging_start_date)` where `asOf = (now() AT TIME ZONE 'Asia/Bangkok')::date`, computed by PostgreSQL in the list statement (start day = 0; a future-dated start shows 0). Nothing is counted or cached in the service or the browser. Red is the UI's `agingDays > 365`.

**Why stored, with query cost.** Derivation at read time is exact for a single transfer (one indexed join `stock_transfer_line.new_stock_uuid → stock_transfer.doc_date`), but Merge/Split inheritance makes the start depend on the **start of the sources**, which can themselves be transfer or Merge/Split results. Deriving it needs a recursive CTE over `merge_split_result → merge_split_source → stock` for **every filtered row** of every list call, because the default sort (Aging, oldest first) and `total` need all of them before the page: at the assumed 50,000 ACTIVE stocks that is a full recursive walk plus a sort per request (estimated 150–600 ms and growing with chain depth, inside a 5 s budget shared by three reports). The stored column costs two 4–16 byte columns per row (≈ 1 MiB at 50,000 rows), one value computed from data already locked in the apply transaction (no extra statement for Load and transfer; one aggregate over the already locked sources for Merge/Split), and makes the list a plain indexed scan and sort over `stock`. Chains are resolved once at write time because a source's own start is already stored.

**D4: Backfill.** The schema migration adds the columns nullable, backfills, then sets `NOT NULL` and the CHECKs, in one transaction:

1. all rows: `aging_start_date = ref_doc_date`, kind `LOAD`;
2. transfer rows: join `stock_transfer_line.new_stock_uuid` → `stock_transfer.doc_date` and apply the transfer rule (independent of the source, so one set-based UPDATE);
3. Merge/Split results: a `DO` block loops over applied `merge_split` documents **in `applied_at, id` order** (a result can only be a source of a later document) and applies the Merge/Split rule per document with one set-based UPDATE; rows reversed later are included harmlessly (they are `REVERSED`).

The data is small (Merge/Split and transfers shipped 2026-11-24/27). A rollback script drops the CHECKs, the index and the two columns; nothing but this report reads them.

**D5: Merge/Split and Stock Adjustment behaviour (answers Q-AG-04).** Merge/Split **inherits** aging when the result stays at a source's location (the stones did not move; an edited stone code, lot or grading does not restart), and **restarts on its document date** when the result's location differs from every source location (the stones moved). A Merge of sources from two locations into one of them inherits the earliest start of the sources already at that location (the stones that did not move keep the lot old; the conservative choice for an aging report, SQ-AG-02). **Stock Adjustment never restarts aging**, also when it adds quantity to an old stock (it changes a count, not a place). A Load edit that corrects the location of an untouched Load row is not a restart (SQ-AG-03).

**D6: Balance, Price and Amount per Stock ID.** Balance = `on_hand + reserved` (pcs and weight). Price per Stock ID, in the company currency and the stock's own `price_unit`: `stock.sale_price` when > 0 (`PRICE_LIST`), else the latest approved, live, non-provisional Sale line of the same stone (`item_key`, ADR-0057 D4: gross `unit_price` x `exchange_rate`, converted to the stock's unit by the line's own pcs / weight) (`LAST_SALE` with `priceRef`), else none (`NONE`, `price` / `amount` null). `amount = round(price x basis, 2)` with basis = balance weight for `PER_CT`, balance pieces for `PER_PCS`; PostgreSQL `numeric`, half away from zero; no float, no UI arithmetic. The ADR-0057 card weighting (D3) does not apply: a Stock ID has one price. The Last sale probe of `value.ts` becomes a parameterised fragment shared by both reports with no Stock Value behaviour change.

**D7: API.** `GET /api/inventory/v1/aging-stock/options` (Stock Card's location list) and `GET /api/inventory/v1/aging-stock/rows?q&location&from&to&sort&dir&page&pageSize` → `{ items, total, page, pageSize, asOf }`. Filters: `q` ≤ 100 (Stock ID, stone code, stone, lot, vendor name, Load no.; `LIKE`-escaped), `location` (exact, case-insensitive), `from` / `to` on the **Load date** (`ref_doc_date`, inclusive). Sorts: `aging` (default `desc`), `stockId`, `loadDate`, `loadNo`, `account`, `stoneCode`, `balancePcs`, `balanceWeightCt`, `amount` (nulls last both ways); tie-break `stock_id` ascending. `pageSize` 10 / 25 / 50 (default 25), `page` ≤ 200. No Total row, no detail route, no Excel endpoint. Codes `AGING_STOCK_BUSY`, `AGING_STOCK_TIMEOUT`, plus the platform's `VALIDATION_ERROR`. Contract: [api-contract](../apps/backend/inventory/aging-stock/api-contract.md).

**D8: Bounds.** One statement per list call and one per options call, inside the shared `runReport` (READ ONLY transaction, 5 s `statement_timeout`, **the one `ReportGuard` shared with Stock Card and Stock Value**: at most 2 report queries in flight per process across the three reports, 250 ms wait, then 503). For every sort except `amount` the page (≤ 50 rows) is cut first and the Last sale probe runs only for those rows with `sale_price = 0`; for `amount` the probe runs once per **distinct** unpriced stone of the filtered set. New partial index `stock_aging_idx (aging_start_date, stock_id) WHERE status = 'ACTIVE' AND (on_hand_pcs + reserved_pcs > 0 OR on_hand_weight_ct + reserved_weight_ct > 0)` serves the row predicate and the default order.

**D9: Permission and menu (answers Q-AG-01).** The auth catalog replaces group `closing-stock` (`closing-stock-primary`, `closing-stock-consignment`) with **one leaf `aging-stock` "Aging Stock"** directly in section `report`, actions **VIEW, PRINT, EXCEL**, between `stock-movement` and `sale-report`. Auth migration `20261201100000_aging_stock_grants` copies, idempotently, the **union** of each user's VIEW / PRINT / EXCEL grants on the two old leaves to `aging-stock` (`SELECT DISTINCT … ON CONFLICT DO NOTHING`); other actions of the old leaves are not copied (they had no meaning). The old rows stay and are ignored on read (catalog filter), as in ADR-0056 D9. Catalog totals become **42 leaves / 341 applicable cells** (from 43 / 356). `auth-trpc.router.ts` replaces the two "Closing Stock (…)" menu entries with `{ label: "Aging Stock", slug: "aging-stock" }`. The sidebar link (`navigation.ts`, FE-AG-009) uses key `aging-stock`, route `/report/aging-stock`. Every API route requires `aging-stock:VIEW`; PRINT is frontend gating of the browser print; EXCEL has no endpoint (no export library approved).

**D10: ADR-0056 D12 remark.** The remark "add a monthly closing-balance table in the later Closing Stock module" is **withdrawn as a Closing Stock commitment**: the menu no longer exists and Aging Stock reports current balances only. A closing-balance table remains a possible Stock Card / Stock Value scale-out that would need its own ADR if their `RANGE` measurements require it. A refinement note is appended to ADR-0056.

**D11: Capacity.** No container or limit change: inventory stays at 0.20 vCPU / 256 MiB / heap 160 MiB, pool 5 + authz 1, Compose total unchanged. The report adds no connection (shared guard), no cache, ≤ 51 rows per response (≈ 30 KiB JSON). Assumed data: ≤ 50,000 stock rows, ≤ 200,000 sale lines. **Measure before claiming fit** (PF-AG-01…04): list default sort p95 ≤ 300 ms at 50,000 ACTIVE stocks, search `q` ≤ 400 ms, `amount` sort ≤ 700 ms with 5,000 distinct unpriced stones, backfill migration ≤ 30 s at 50,000 stocks / 2,000 Merge/Split documents.

Diagrams: [sequence](../apps/backend/inventory/aging-stock/sequence-diagram.md), [database](../apps/backend/inventory/aging-stock/database-diagram.md). [tech-stack](tech-stack.md) is unchanged (no package).

## Alternatives

| Alternative | Why not chosen |
|---|---|
| Derive the aging start at read time (transfer join + recursive Merge/Split walk) | No migration, but a recursive CTE and full sort over every filtered row on every call, cost grows with chain depth, and the default sort cannot use an index; see D3. Kept as the oracle in a test (IT-AG-S3 compares stored and derived values on seeded chains). |
| Derive only from `transferred_from_uuid` / transfer date, ignore Merge/Split | Cheap, but a Merge/Split result would age from its Load date even after the stones moved, or a restart would be lost after a re-conversion; wrong against the owner rule. |
| Every new Stock ID restarts aging (Merge/Split always restarts) | Simple, but a Split in the same vault would make old stock look new, hiding exactly what the report is for. Offered as SQ-AG-02 alternative. |
| Merge/Split never restarts | Contradicts the owner rule when the result is put at another location. |
| Use the transfer's `applied_at` (approval time) as the restart day | Accurate to the physical move when approval is on, but differs from the date users see on the document; offered as SQ-AG-01. |
| Keep the original Load date in the Load date column, restart only in a tooltip | Superseded by the owner's answer (2026-12-01): the Load date column shows the aging start (restart date after a location change). The row already carries `agingStartDate`, `agingStartKind` and `loadDate`, so no contract change. |
| A maintained `aging_stock` snapshot table / nightly job | Adds a writer, a job and staleness; aging is a pure date difference that PostgreSQL computes per row for free once the start is stored. |
| Keep leaf keys `closing-stock-*` and rename labels only | No auth migration, but keys and URLs would say "closing"; two leaves for one page. Offered in Q-AG-01 alternatives. |
| Two leaves `aging-stock-primary` / `-consignment` | Consignment is out of revision 1; a second leaf would gate nothing. |
| Card-level price (ADR-0057 D3 weighting) | A row here is one Stock ID with one price; weighting would give it a neighbour's price. |
| Include Memo Stock (consignment) | Needs a master read API and a cross-service merge of two paged sets (ADR-0056 D10); out of revision 1. |

## Consequences and capacity

- **Inventory, additive migration** `20261201100000_aging_stock`: two columns with backfill, two CHECKs, one partial index; rollback `prisma/rollback/20261201100000_aging_stock.down.sql`. Three writers (`stock.ts`, `transfer.ts`, `convert.ts`) set the columns; DB fixtures that insert stock rows directly must set them (NOT NULL catches any missed writer in tests). A future stock writer (for example own-stock receipt from Memo) must set them as well; this ADR is the rule.
- **Auth:** catalog edit, one grant-copy migration, router menu entries, catalog count tests (43 → 42 leaves, 356 → 341 cells), the user-permission API contract table. These files are parent-serialized. The uncommitted `auth-trpc.csrf.ts` and its test are not part of this change.
- **Frontend:** navigation key/route, REST adapter for `/api/inventory/v1/aging-stock` (FE-AG-005); response uses `items` and flat stone attributes like Stock Card (the ui-spec draft assumed `rows` and nested `attrs`).
- **No infra, devops or package change:** GET JSON under the existing Nginx `/api/inventory/` route; no container, image, network, secret, volume, Compose or workflow edit.
- **Risks:** (1) a writer added later that forgets the columns fails on NOT NULL (intended); (2) the transfer document date is user-entered and can be backdated (SQ-AG-01); (3) the backfill depends on `applied_at` ordering of Merge/Split documents (a document applied before its source would be a data bug already prevented by the apply checks); (4) `amount` sort values every filtered row and must be measured.

## Owner questions

SQ-AG-01…07 with recommended defaults are in [decisions](../apps/backend/inventory/aging-stock/decisions.md#owner-questions). Approving "SA revision 1 with the defaults" accepts all of them together with the UI Q-AG defaults.

## Acceptance and approval

**Observable checks** (IT-AG-* in [testing](../apps/backend/inventory/aging-stock/testing.md)):

- A Load on 2025-01-10 lists one row with Load date 2025-01-10, `agingStartDate` 2025-01-10, `agingRestarted = false`, and `agingDays` = today (Bangkok) − 2025-01-10.
- A transfer of part of it dated 2026-11-01 lists the remainder unchanged and a new Stock ID with Load date 2025-01-10, `agingStartDate` 2026-11-01, `agingRestarted = true`; editing or deleting the transfer removes that row and restores the source.
- A Split at the same location inherits the source's start; a Split result at another location restarts on the Split date; a Merge of a transferred and an original stock at the original location inherits the earliest same-location start; a Stock Adjustment never changes the start.
- Price list, Last sale and none give `price` / `amount` per Stock ID as in D6; sort `aging desc` puts the oldest first; `amount` sort puts nulls last.
- No `aging-stock:VIEW` → 403; a user with any of VIEW / PRINT / EXCEL on either old Closing Stock leaf has the same actions on `aging-stock` after the auth migration; one statement per list call; a third concurrent report call across Stock Card / Stock Value / Aging Stock gets 503 busy.
- The backfill equals the derived oracle on the seeded chains; the rollback script restores the old shape.

**Covers:** this ADR; the SA revision 1 bundle `document/apps/backend/inventory/aging-stock/**` (decisions, architecture, api-contract, authorization, database-diagram, sequence-diagram, error-handling, dependencies, testing); the BE-AG rows in [task/todo/aging-stock.md](../task/todo/aging-stock.md); the auth catalog / grant migration / router menu change; the ADR-0056 refinement note. No packages.

**Order after approval:** BE-AG-001 (migration + writers) and BE-AG-005 (auth) in parallel → BE-AG-002 (SQL) → BE-AG-003 (module, registration) → BE-AG-004 (tests, measurements) → BE-AG-006 (reviews, handoff); then frontend FE-AG-005/006/009.
