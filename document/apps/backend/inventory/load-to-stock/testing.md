# Backend verification plan: inventory / load-to-stock (SA revision 1, pending-review)

Follows [automated testing](../../../../workflow/automated-testing.md). Integration tests use a disposable PostgreSQL (tmpfs, no project volume) with both schemas migrated (`partner` by master's migrations, `inventory` by inventory's) and a real master HTTP process or its Nest testing module bound to a port; no mocked master for IT-*. Backend fills Result and commands.

## Unit

| ID | Target | Path (backend-api-inventory/test/ unless noted) |
|---|---|---|
| UT-LS-B01 | Zod schemas: strict, 1–200 rows, ≤ 200 sources, decimals as strings with scale limits, mode shape (NONE 1:1, SPLIT 1 source/row, MERGE ≥ 2 sources, 1 row), photoIds ≤ 5 unique, required location/stock/sale price, parcel ≤ 50 | `load-to-stock/schemas.test.ts` |
| UT-LS-B02 | Cost: net × rate (rate 1 when the PU is in the company currency), PER_CT by weight, PER_PCS by pcs, 4 dp / 2 dp half-up; Merge totals and row unit price (design numbers 1,387,835.60 ÷ 29.30 = 47,366.40); highest company-currency/pc source with tie rule; merged unit PER_CT unless all PER_PCS | `load-to-stock/cost.test.ts` |
| UT-LS-B03 | Remaining validation incl. owner Q-LS-26 (pcs-0 lines never offered, row pcs ≥ 1, row weight 0 only when the source weight is 0), write-off on close, Split Σ ≤ remaining, edit with own allocation excluded | `load-to-stock/validate.test.ts` |
| UT-LS-B04 | Saga state machine: PREPARED→CONFIRMED→DONE, REFUSED path, timeout keeps PREPARED, backoff, STUCK after 10, stale→reconcile via GET | `platform/sync/sync.test.ts` |
| UT-LS-B05 | Master client: timeouts, retry only on reads, error mapping table | `platform/master-client.test.ts` |
| UT-LS-B06 | Ported auth: JWKS cache limits, CSRF origin rules, grant helper, canApprove, Super Admin | `platform/auth/*.test.ts` |
| UT-LS-B07 | (master) internal guard: inventory token accepted only on `/internal/v1/inventory/*`; partner token refused there; constant-time path | `backend-api-master/test/inventory-internal/guard.test.ts` |
| UT-LS-B08 | (master) allocation delta calculation and request hash replay/stale rules | `backend-api-master/test/inventory-internal/allocation.test.ts` |

## Integration

| ID | Behaviour | Notes |
|---|---|---|
| IT-LS-B01 | Migrations: inventory fresh; master additive migration on a DB with existing purchases (loaded_* = 0, CHECK `purchase_line_loaded_check` 23514 on overload and on STOCK lines, loadable partial index used by EXPLAIN); approval rows removed/CHECK narrowed; down script when no allocation exists | both schemas |
| IT-LS-B02 | Picker: approved + not deleted + MANUAL/PO only, remaining > 0, vendor filter, date range, q escaping `% _ \`, exclusion list, keyset across pages, a closed line disappears | — |
| IT-LS-B03 | **Partial load (owner example):** PU line 10 pcs → OFF Save loads 7 → master loaded 7, picker shows 3, stock created with a `YY####` id; second load of 3 → line closed, weight remainder written off, line gone from picker | approval OFF |
| IT-LS-B04 | ON lifecycle: Save DRAFT (no master write, no IDs), Submit → PENDING (update/delete refused), Revise once → edit → Submit → second Revise refused, Approve → APPROVED + stocks + PU deducted; Reject path changes nothing; notifications + recipients rows | approval ON |
| IT-LS-B05 | Modes: NONE, SPLIT (one line → 3 rows, 3 Stock IDs, own locations), MERGE (2 lines mixed units → 1 row, 1 Stock ID, both lines closed, row_sources 2) | — |
| IT-LS-B06 | **Concurrent approve race:** two pending loads of 7 pcs on a 10-pc line approved in parallel → exactly one APPROVED, the other PENDING with `LOAD_TO_STOCK_EXCEEDS_REMAINING`; same load approved twice in parallel → one success, one CHANGED/BUSY; no deadlock across 20 parallel approvals on overlapping lines | — |
| IT-LS-B07 | **Crash/timeout recovery:** inject failure (a) after tx0, (b) after master commit before tx1, (c) master timeout → re-drive (access / start-up / sweep) converges to one state; master replay returns the same Stock IDs; no duplicate stock; refused path deletes the provisional document | fault hooks in tests only |
| IT-LS-B08 | **Stock ID uniqueness across services:** two sessions, Memo Receive and Load to Stock, with a stale-year clock around Bangkok midnight → no duplicate between `partner.memo_stock`, `partner.load_stock_id` and `inventory.stock` (INV-20261113-001 Part B acceptance) | master |
| IT-LS-B09 | Edit/delete until used (OFF): edit pcs up/down (delta to master), remove row (stock REVERSED, ID retired), add row (new ID), delete (PU remaining restored; no restore endpoint, 404/405); with any stock bucket other than on-hand above 0 (test fixture) → `LOAD_TO_STOCK_IN_USE`, and editable again after the bucket returns to 0 | — |
| IT-LS-B18 | Stock bucket CHECK (`pcs = on_hand + reserved + memo_out + sold + consumed`, weight too) refuses an inconsistent update (23514); `stock_hold` unique per document line | phase 1 schema |
| IT-LS-B19 | Locations (ADR-0053): options list active names only; Save with `"safe a"` stores master spelling `"Safe A"`; inactive/unknown name → `LOCATION_INACTIVE`; an updated row keeps its stored name after the location is renamed/deactivated; PU line location shown but the load row starts empty; one `master-data/resolve` call for 200 rows (NP-LS-04) | master migration `20261116090000_location_master` applied |
| IT-LS-B20 | Header currency = Company Profile currency (non-THB company profile in the fixture), cost conversion at each PU rate | Q-LS-23 |
| IT-LS-B10 | Master guard: Purchase update/delete after a load → `PURCHASE_IN_USE`; before any applied load (draft only) → allowed, and the draft's Approve then fails `LINE_UNAVAILABLE`/`EXCEEDS` | master |
| IT-LS-B11 | Numbering: first Save marks `external_used_at`; Document Setup refuses editing that row; running numbers gap-free per numbering row under 10 parallel creates; preview does not mark | master + inventory |
| IT-LS-B12 | Measure: OFF Save with 200 rows (end-to-end latency, master tx time, inventory RSS delta) — target p95 < 800 ms on dev; record numbers | measurement |
| IT-LS-B13 | Photos: upload JPEG/PNG ≤ 5 MiB, signature refusal, copy from PU line (≤ 5, order), second copy of the same PU photo reuses the file (no new bytes), stored under `files/load-to-stock/` only, no delete API, unlink on edit keeps bytes + metadata | storage tmp dir |
| IT-LS-B14 | Approval settings: list/put, turn-OFF guard with waiting counts, Save follows the committed setting (FOR SHARE), counts only with approval-setup:VIEW | — |
| IT-LS-B15 | HTTP auth chain: no cookie 401, bad origin 403 on mutation, missing grant 403 before input use, license denied 403, auth view down 503; 403 before 404 | real JWT signer from test keys |
| IT-LS-B16 | SSE: connect/ready/ping/reauth, ≤ 3 per user, ≤ 200 per process 503, event ids only, no DB connection held | — |
| IT-LS-B17 | Approve Center endpoints: summary counts capped 100, pending sort/search/keyset, canApprove filtering | — |

## N+1 review (required, senior-nestjs-developer rule of 2026-11-16)

Use Prisma query events (`$on('query')`, counts only, no bind values) for inventory and a request-scoped counter on master's internal controller. Each test runs with **1** and with **many** parents and asserts the same budget.

| Endpoint | Inventory DB queries | Master internal calls | Master DB queries | Test |
|---|---|---|---|---|
| purchase-lines/search (1 vs 50 rows) | 0 | 1 | 2 (page + count) | NP-LS-01 |
| GET /load-to-stock/:id (1 vs 200 rows, 200 sources, 1000 photos) | ≤ 4 (header, sources+rows, row_sources, photos) | 1 (`batch`) | 1 | NP-LS-02 |
| list / Daybook / approval pending (1 vs 50) | 2 (page + count where shown) | 0 | 0 | NP-LS-03 |
| create ON (1 vs 200 rows) | ≤ 8, set-based `createMany` per table | 3 (batch, master-data/resolve, numbering) | 1 each | NP-LS-04 |
| apply (OFF create / approve / edit) (1 vs 200 rows) | tx0 ≤ 6, tx1 ≤ 8 (createMany stock, stock_photo, movement; one `UPDATE … FROM (VALUES …)` for rows) | 1 PUT | ≤ 9 (alloc lock, header locks, line locks, one bulk update, delete+insert lines, lock, counter upsert, insert ids, result) | NP-LS-05 |
| photos/from-purchase-line (1 vs 5 photos) | ≤ 3 + 1 insert per **new** file (bounded ≤ 5) | 1 + ≤ 5 streams (bounded, documented exception) | 1 + 1 per stream | NP-LS-06 |
| notifications list (1 vs 20) | 1 | 0 | 0 | NP-LS-07 |

Any growth per row fails the test. Exceptions are only the bounded ≤ 5 photo streams above.

## Regression and reviews

Run the full `backend-api-master` suite (Purchase, Memo Receive counter, Document Setup, Approval Setting, Approve Center) after the master changes; `tsc --noEmit` and ESLint for both workspaces. Then both security reviews (`sec-auditor`, `security-auditor`) once on the same final source revision (BE-LS-012).

## Results — backend implementation (BE-LS-001…013, 2026-11-17)

Working tree on branch `feat/17-11-26-load` (uncommitted, base `4254526`). Disposable PostgreSQL 18.6 (`it-pg`, tmpfs, 127.0.0.1:55432) built by: auth migrations → master migrations → `backend-api-auth/prisma/roles/provision-inventory-authz-reader.sql` → `backend-api-inventory/prisma/roles/provision-inventory-roles.sql` → inventory migration **as `gms_inventory_migrator`**; the inventory service in the ITs runs **as `gms_inventory_app`**; the master side is the real `InventoryInternalController` + services bound to a port (no mocked master).

| Command | Result |
|---|---|
| `backend-api-auth`: `vitest run` (AUTH_TEST + INVENTORY_AUTHZ_TEST URLs) | 26 files passed, 1 skipped; **121 passed**, 7 skipped |
| `backend-api-master`: `vitest run` (PARTNER_TEST URL, fresh DB) | 82 files passed, 1 skipped; **776 passed**, 17 skipped |
| `backend-api-inventory`: `vitest run` (INVENTORY_TEST / APP / AUTHZ URLs) | 5 files, **43 passed** |
| `tsc --noEmit` auth / master / inventory | clean |
| ESLint: master `src` + `test`, inventory `src` + `test`, auth `src` (its `lint` script) | clean (auth `test/license/license-current.test.ts` has a pre-existing unused import, untouched) |
| `prisma migrate deploy` master + inventory on a fresh DB; inventory build `tsc -p tsconfig.build.json` → `dist/main.js`; smoke start: `/health/ready` 200, unauthenticated API 401 | pass |
| `pnpm audit --prod` | no Hono / node-server advisory (hono 4.13.18, @hono/node-server 2.1.7) |

### Case mapping

| Target | Unit | Integration |
|---|---|---|
| auth license endpoint accepts the inventory token (BE-LS-001) | UT-LS-AUTH-01/02 `backend-api-auth/test/license/license-callers.test.ts` | IT-LS-AUTH-01/02 `master-license.http.integration.test.ts`; IT-LS-AUTH-03 `test/permission/inventory-authz-reader.db.integration.test.ts` (privilege query) |
| master migration, rollback script (BE-LS-002) | — | IT-LS-B01 `backend-api-master/test/inventory-internal/inventory-internal.db.integration.test.ts`; IT-AS-B01 updated |
| `issueStockIds` lock + clock after lock (BE-LS-003) | UT-LS-B09 `memo-receive.test.ts` | IT-LS-B08 (Memo Receive + Load in parallel across the Bangkok New Year: 24 ids unique) |
| internal API + `InventoryServiceTokenGuard` (BE-LS-004/013) | UT-LS-B07 `guard.test.ts`, UT-LS-B08 `allocation.test.ts`, UT-LS-B11 `purchase-lines.test.ts` | IT-LS-B02, B03 (master part), B06, B19, photos, token boundary, NP-LS-01/02/05 |
| PURCHASE_IN_USE, Document Setup `external_used_at`, approval types narrowed (BE-LS-005) | UT-LS-B10 `document-setup.service.test.ts`, UT-AS-B07b, router test | IT-LS-B10, IT-LS-B11 |
| inventory scaffold, config, errors, master client, ported auth (BE-LS-006) | UT-LS-B05/B06 + config/errors `test/platform/platform.test.ts` | IT-LS-B15, body caps, health `http-photos-sse.db.integration.test.ts` |
| inventory migration + roles (BE-LS-007) | — | `test/platform/roles.db.integration.test.ts` (app role: stock_movement INSERT/SELECT only, no partner/auth; reader role), IT-LS-B18 |
| approval settings + Approve Center (BE-LS-008) | — | IT-LS-B14, IT-LS-B17 |
| Load to Stock module, stock component, saga, re-drive (BE-LS-009) | UT-LS-B01/B02/B03 `test/load-to-stock/domain.test.ts`, UT-LS-B04 (saga) | IT-LS-B03/B04/B05/B06/B07/B09/B11/B12/B19/B20 `load-to-stock.db.integration.test.ts` |
| notifications + SSE + retention (BE-LS-010) | hub / summary / cursor in `platform.test.ts` | IT-LS-B04 (rows + recipients), IT-LS-B16, NP-LS-07 |
| photos (BE-LS-011) | signature, limiter in `domain.test.ts` | IT-LS-B13, NP-LS-06 |

### N+1 evidence (query events counted, BEGIN/COMMIT excluded; 1 vs many parents, same budget asserted)

| Endpoint | Measured (1 → many) | Budget | Test |
|---|---|---|---|
| master `purchase-lines/loadable/search` (1 → 50 lines) | 2 → 2 statements | 2 | NP-LS-01 |
| master `purchase-lines/batch` (1 → 200) | 1 → 1 | 1 | NP-LS-02 |
| master `PUT load-allocations` (1 → 200 lines, 200 Stock IDs) | 9 → 9; release of 200 = 6 | ≤ 9 | NP-LS-05 |
| inventory `GET /load-to-stock/:id` (1 → 200 rows) | 4 → 4 + 1 master call (`batch`) | ≤ 4 + 1 | NP-LS-02 |
| inventory list / Daybook, Approve Center pending (1 → 50) | 1 → 1 | 2 | NP-LS-03 |
| inventory create ON (1 → 200 rows) | 6 → 6 + 3 master calls (batch, resolve, numbering; company currency from a 60 s copy of `reference`) | ≤ 8 + 3 | NP-LS-04 |
| inventory apply OFF create (1 → 200 rows): tx0 + PUT + tx1 | 14 → 14 (tx0 8, tx1 6) + 1 PUT | tx0 ≤ 6 + tx1 ≤ 8 = 14 total; tx0 has 2 more (advisory number lock + max) and tx1 2 fewer than the plan — total within budget | NP-LS-05 |
| photos/from-purchase-line (2 new → 2 reused) | ≤ 3 → 1, master content streams 2 → 0 | ≤ 3 + 1 per new file | NP-LS-06 |
| notifications list for-me (1 → 20) | 1 → 1 | 1 | NP-LS-07 |

IT-LS-B12 (dev workstation, Windows host, PostgreSQL in Docker): OFF Save of 200 rows end to end **698 ms**, test-process RSS delta 17 MiB. Not a production measurement: idle RSS of the built image and `free -m` on the 4 GB host remain for infra/devops.

### Backend implementation notes (deviations, all inside the approved flow)

1. `stock.load_row_id` is nullable: a row removed from an applied load is deleted from the document while its REVERSED stock keeps its Stock ID and `load_id`. A reversed stock has `pcs = weight = 0` (the CHECK `pcs = on_hand + Σ buckets` would otherwise forbid `on_hand = 0`); the full quantity history is in `stock_movement` (`LOAD_REVERSAL`).
2. `master_sync_op` adds `kind` and stores the desired document of an edit in `payload` (CHECK ≤ 384 KiB instead of 64 KiB) so a refused re-apply leaves document and stock unchanged; `CONFIRMED` is never persisted separately (tx1 moves PREPARED → DONE).
3. Master `purchase-lines/batch` items add `vendorCode` / `vendorName` (the PU vendor snapshots) for the load header snapshot (additive internal field).
4. The inventory migration does not `CREATE SCHEMA`: the roles script creates schema `inventory` owned by `gms_inventory_migrator`, which has no CREATE on the database.
5. Purchase `usedBy` answers the label `"Load to Stock"` (master does not know the load's number).
6. `@hono/node-server` is 2.1.7 (not 1.x) — see INV-20261117-001; `hono` 4.13.18.
7. CSRF follows the contract text: a trusted `Origin`, or no Origin with `Sec-Fetch-Site: same-origin`; cross-site Fetch-Metadata is always refused; master's `x-gms-csrf` marker is not required (sending it is harmless).
8. A DRAFT saved while approval is OFF is applied on that save (ADR-0050 `saveStatus`), op kind `APPLY_DRAFT`.
9. The sweep's "skip when the pool has < 2 idle connections" is not implemented (Prisma's adapter pool exposes no idle count); the sweep is single-flight and bounded to 20 ops/min instead.

Security reviews (`sec-auditor`, `security-auditor`) on this source revision: not run by backend — routed once by the parent.

### Corrective pass 1 — INV-20261117-002 / -003 F1, F2 (owner 2026-11-17 "แก้ F1 F2")

| Finding | Change | Test | Result |
|---|---|---|---|
| F1 photo upload buffered the multipart body before the limiter | `app.ts` takes the `writes` slot (3/process) before `formData()`; `PhotoService.uploadHeld` sniffs 8 bytes and streams the file into storage (no second full copy); 429 `RATE_LIMITED` + `Retry-After: 2` when full; slot released on every path | `http-photos-sse.db.integration.test.ts` "INV-20261117-003 F1" (3 held → 429; 0 in flight after 201, after 415 and after 8 parallel uploads) | pass |
| F2 apply did not re-assert "not in use" | `service.ts` `lockUnused` in tx1 for UPDATE / DELETE; `saga.ts` `SyncHold` → tx1 rolls back, op `STUCK` (`in_use`), load stays SYNCING, caller 409 `LOAD_TO_STOCK_IN_USE`; consumer rule SA-LS-18 in decisions.md | `load-to-stock.db.integration.test.ts` "INV-20261117-003 F2" (stock used between tx0 and tx1 → 409, stock untouched, op STUCK, delete BUSY; release + `sync:redrive` → DONE, stock 6, PU loaded 6) | pass |

Commands (fresh disposable DB, provisioned roles): inventory `vitest run` **45 passed** (5 files); `tsc --noEmit` and ESLint `src` + `test` clean. No master/auth code changed in this pass.

### Dev fix 2026-11-17: photo read crashed the service

Live browser test: after a photo upload + read, the inventory process exited with undici `ERR_INVALID_STATE: ReadableStream is already closed` (the `GET /load-to-stock/photos/{id}` body was a Node `Readable` handed to `Response` as an async iterable; a cancelled image read closed it twice), so every `/api/inventory/*` call answered 502 (Account list and number preview empty). Fix: `Readable.toWeb(file.stream)` in `src/app.ts`. IT-LS-B13 now also cancels a photo read after the first chunk and checks a full read returns the uploaded bytes. Inventory suite 45/45, tsc and ESLint clean; dev container restarted healthy.

Follow-up (same day): the crash recurred after the photo fix, after a normal Approve/Revise flow with no photo cancel. The `undici` frames point at the service's own outbound `fetch` (auth license check, JWKS), not at the photo response. Cause: `AbortSignal.timeout(…)` kept running after a call completed, and 401/403/500 license bodies were never read; when the timer aborted a finished call, undici closed the already-closed body stream and the process exited. Fix: an `AbortController` timer cleared in `finally`, and unread bodies are cancelled (`discardBody`) in `license-client.ts` and `jwks.ts`. New UT: an unread 401/403/500 body is cancelled and the timer never aborts a finished call. Inventory suite 46/46, tsc and ESLint clean. The dev container (Node 24.11, older bundled undici) is more exposed than the production image (Node 24.22.3); if the crash recurs, capture the request log lines right before it.

---

## Phase 2 verification plan (SA revision 2, Proposed)

ADR-0052 D16–D23. Integration tests use a disposable PostgreSQL with both schemas, with the inventory internal routes on a real DB. Every saga case asserts that no HTTP call runs inside an open transaction (client spy + transaction depth).

| ID | Kind | Case | Expected |
|---|---|---|---|
| UT-LS-P2-01 | unit (master) | merge of two sorted pages (Stock IDs unique), one side empty, both > limit | first `limit` in (date DESC, stockId DESC); `nextCursor` = last key; no duplicates or skips across 3 pages |
| UT-LS-P2-02 | unit (master) | acquire/release split for RESERVED, MEMO_OUT, MEMO_OUT_RETURN up/down; H_mid | matches the D19 rules |
| UT-LS-P2-03 | unit (inventory) | hold delta checks incl. SYNCING load, REVERSED stock, MOR down with on-hand short | codes per error-handling |
| IT-LS-P2-01 | integration | `fromStock.list`: 120 memo + 130 own rows with interleaved dates, paging to the end; location `Memo` / `BKK-01`; `q` on lot | stable, complete, ordered; `Memo` skips inventory (spy); lot match |
| IT-LS-P2-02 | integration | inventory stopped / 3 s delay | `ownStock: "UNAVAILABLE"` within 2 s, memo rows returned |
| IT-LS-P2-03 | integration | Quotation save with own stock: new line, raised qty, kept line while inventory down, unknown id | snapshot + lot copied; `exceeds_pending`; kept saves without a call; `REFERENCE_INVALID`; no hold rows |
| IT-LS-P2-04 | integration | Reserve approve (ON) and Memo Out save (OFF) with mixed Memo + own lines | buckets moved, holds = lines, movements appended, `hold_revision` = 1, IDLE |
| IT-LS-P2-05 | integration | two Memo Outs of the same own stock (5 pcs; 4 and 3) approved concurrently | one APPROVED, other `MEMO_OUT_PENDING_SHORT`, on-hand 1, CHECK holds |
| IT-LS-P2-06 | integration | acquire OK, then Memo Stock short in tx1 | compensation releases; stock and doc unchanged; op ABANDONED |
| IT-LS-P2-07 | integration | kill after tx0; after PUT before tx1; after tx1 before release; mid-compensation; then sweep | always consistent: holds = applied lines of the master doc; never double-held; IDLE |
| IT-LS-P2-08 | integration | replay same revision/hash; lower revision; same revision other hash | replayed true; STALE; STALE |
| IT-LS-P2-09 | integration | edit auto-approved Memo Out: stock A 3→5 pcs, remove B, add C | PUT H_mid (A 5, B, C), then H_new (A 5, C); B released after local commit |
| IT-LS-P2-10 | integration | Memo Out Return of own stock, then delete it after the stock was reserved elsewhere | return moves memo_out → on-hand; delete → `MEMO_OUT_RETURN_IN_USE`, nothing changed |
| IT-LS-P2-11 | integration | Load to Stock edit/delete while stock is held; after release | `LOAD_TO_STOCK_IN_USE {stockIds, holders}`; editable after release |
| IT-LS-P2-12 | integration | hold on stock of a SYNCING load; Memo Out Return of a SYNCING Memo Out; write on a SYNCING doc | `RESERVE_BUSY` / `MEMO_OUT_RETURN_BUSY` / `<CODE>_BUSY` |
| IT-LS-P2-13 | integration | internal auth: no token, inventory→master token, right token; path not routable through nginx | 401, 401, 200; nginx 404 |
| IT-LS-P2-14 | integration | migrations: `stock.ref_doc_*` backfill on phase-1 data; `stock_hold` re-key asserts empty; master CHECK rejects both stock ids set | pass; existing loads keep their `lot` (D23) |
| IT-LS-P2-15 | integration | Lot: load row lot trimmed, ≤ 40, empty allowed, > 40 refused; applied edit changes the stock's lot | stored and synced; picker shows it |

### N+1 budgets (phase 2)

| ID | Path | Budget (independent of rows) |
|---|---|---|
| NP-LS-P2-01 | `fromStock.list` page | master 1 query + 1 HTTP; inventory 1 query |
| NP-LS-P2-02 | `stock/batch` (200 ids) | 1 query |
| NP-LS-P2-03 | hold PUT (200 stocks) | ≤ 8 statements |
| NP-LS-P2-04 | master own-stock save | ≤ 1 batch call + ≤ 2 PUTs; master statements as today + 2 (op insert/update) |
| NP-LS-P2-05 | sweep tick | 1 select (≤ 20 due) + each op's own bounded calls |

Measurements before claiming production fit: picker p95 with 5,000 available own stocks and 5,000 Memo Stock rows (target < 300 ms), a 200-stock hold PUT (target < 500 ms), and master RSS delta with the client and sweep running.


## Results — phase 2 backend (BE-LS-P2-01…09, 2026-11-18)

Branch `feat/18-11-26-load-phase2`, uncommitted. SA revision 2 approved by the owner 2026-11-18 ("อนุมัติ UI rev phase 2 + SA rev 2"). Disposable PostgreSQL 18.6 (`it-pg`, same build as phase 1: inventory migrated as `gms_inventory_migrator`, service as `gms_inventory_app`). Cross-service cases run in `backend-api-inventory/test/phase2/own-stock.db.integration.test.ts`: the real inventory internal routes are served on a port with their own `MASTER_INVENTORY_SERVICE_TOKEN`, and the real api-master services (fromStock, Quotation, Reserve, Memo Out, Memo Out Return, hold saga) call them through the real client (wrapped by a spy that can drop an answer before / after the PUT to simulate kills).

| Command | Result |
|---|---|
| `backend-api-master`: `vitest run` (fresh DB) | 83 files passed, 1 skipped; **790 passed**, 17 skipped |
| `backend-api-inventory`: `vitest run` | 7 files, **71 passed** |
| `tsc --noEmit` master / inventory; ESLint `src` + `test` both | clean |
| `prisma migrate deploy` of both new migrations on a fresh DB (inventory as migrator) | pass |

### Case mapping

| Case | Test |
|---|---|
| UT-LS-P2-01 merge, UT-LS-P2-02 split, client (BUSY retry, 5 s timeout, disabled / no token), own-line completion (kept rule), D20 line schemas | master `test/trade-document/own-stock-phase2.test.ts` (13) |
| UT-LS-P2-03 delta checks, hash / normalise, token helpers, D23 lot schema | inventory `test/phase2/holds.test.ts` |
| IT-LS-P2-01…15 | inventory `test/phase2/own-stock.db.integration.test.ts` (one `it` per case; IT-LS-P2-07 adds 07d "compensation lost") |
| UT-AS-B15 (`lockSourceHeaders` reports `syncing`), UT-MOS-03 (open predicate incl. own stock), IT-LS-B18 (stock_hold re-key CHECKs) | updated existing tests |

### N+1 evidence (statements counted by the query hook; BEGIN/COMMIT excluded)

| ID | Path | Measured | Budget |
|---|---|---|---|
| NP-LS-P2-01 | `fromStock.list` page (limit 2, 4 pages over 7 rows) | inventory **1** query per page, **1** HTTP per page; master 1 Memo Stock query | 1 + 1 + 1 |
| NP-LS-P2-02 | `stock/batch` 200 ids | **1** query | 1 |
| NP-LS-P2-03 | hold PUT 200 stocks / release 200 | **7** / **6** statements | ≤ 8 |
| NP-LS-P2-04 | Memo Out create (OFF) with own stock | 1 batch + 2 PUTs (acquire, then the PUT that fills the document number); Reserve approve (ON) = 1 PUT | ≤ 1 + 2 |
| NP-LS-P2-05 | sweep tick | 1 claim UPDATE (≤ 20, `FOR UPDATE SKIP LOCKED`) + 1 bounded purge + each op's own PUT | bounded |

Memo-Stock-only documents take a fast path (no pre-read, no HTTP): the engine transaction gains one header read `FOR UPDATE` and one grouped own-line sum; a document that holds or held our stock is rolled back by `SagaRequired` and re-run through the saga.

### Measurements (D22)

Local (Windows host, it-pg in Docker 1 vCPU / 512 MiB, master in-process): hold PUT of 200 stocks **213 ms** (target < 500 ms); picker p95 over 40 pages × 50 with **5,000** available own stocks **11 ms** (target < 300 ms). Not measured: 5,000 Memo Stock rows (each needs its own Memo Receive line; the Memo Stock side is the unchanged `memoStock.list` query on `memo_stock_pending_all_idx`), master RSS delta (needs the container; estimate stays +10 MiB: one agent of ≤ 4 sockets and a 60 s timer).

### Backend implementation notes (deviations inside the approved flow)

- **Document number on create (S-P2-04):** a create with approval OFF sends the acquire PUT without a number and then a second PUT with the same set and the number, so `holders` always show the number. `hold_revision` is then 2 (not 1) after a create; still ≤ 2 PUTs.
- **Fast path + `SagaRequired`:** writes whose input names no own stock skip the saga; delete / restore / approve always start on the fast path and fall back to the saga only when the document holds (or held) our stock. Consequence: an approve whose Memo Stock is short fails with `<CODE>_PENDING_SHORT` before any inventory call.
- **Refused acquire consumes its revision** (`hold_revision = r`) so the next op uses r+1 (inventory allows gaps).
- **Safety check in tx1:** the applied set after the engine body must be covered by what was acquired (else `<CODE>_BUSY`, e.g. the approval setting flipped between plan and save).
- **Internal validation errors** use the inventory envelope's `422 VALIDATION_ERROR` (contract table says 400); master treats any unexpected refusal as `503 INVENTORY_UNAVAILABLE` and logs it.
- `FieldError` gains optional `params` (master envelope) for `exceeds_pending {availablePcs, availableWeightCt}`.
- Parent-serialized files touched (one line each, report for serialization): `backend-api-master/src/app.module.ts` (provider `InventorySyncSweep`), `backend-api-master/package.json` (script `inventory-sync:redrive`). No package added.

Security reviews (sec-auditor + security-auditor) are routed by the parent on this revision and are not recorded here yet.

## Revision 3 verification plan: Purchase STOCK lines (Proposed)

Unit: loadable quantity (IN_STOCK line, MERGED minus sold part, SOLD = 0, lot line from allocs).
Integration (real PostgreSQL, both services):
- IT-LS-R3-01 PU-5 shape: an approved IN_STOCK line is listed, loads partly then fully in None / Split / Merge, new Stock IDs from the counter, `loaded_*` follows, the line leaves the picker at remaining 0.
- IT-LS-R3-02 MERGED line offers only the IN_STOCK part; SOLD-only line never; allocation PUT over the IN_STOCK bound returns `LOAD_ALLOCATION_EXCEEDS_REMAINING`.
- IT-LS-R3-03 edit / delete of a STOCK-line load returns remaining; Purchase edit/delete refused with `PURCHASE_IN_USE` while loaded; approval ON and OFF; kill between saga steps replays idempotently.
- IT-LS-R3-04 two concurrent loads of the last remaining quantity: one wins.
- IT-LS-R3-05 migration: existing approved STOCK lines become loadable with no data change; check query: applied STOCK lines whose IN_STOCK allocs do not sum to the in-stock quantity (expected 0 rows).
- IT-LS-R3-06 stock lot group: the loaded stock's lot is grouped with other own stock (own-lot-key guard accepts it).
N+1: +1 query for the alloc aggregate, constant for 1 vs 200 lines. Frontend: picker lists STOCK lines like others (no mode change). Both security reviews once on the final revision.

### Results: Revision 3 backend (BE-LS-R3-01/02, 2026-12-24)

- Migration `20261224090000_load_purchase_stock_lines` (master, rollback `prisma/rollback/20261224090000_load_purchase_stock_lines.down.sql`). Disposable PostgreSQL 18.6 (`f1-it-pg`, removed after): master full suite 1181 passed / 24 skipped (DB integrations on), inventory 530 passed / 13 skipped; tsc and eslint clean in both.
- IT-LS-R3-01…05 and the down script in master `inventory-internal.db.integration.test.ts`; inventory end to end (STOCK line NONE / SPLIT / MERGE, edit, delete, MERGED line with sold part, new Stock IDs) in `load-to-stock.db.integration.test.ts`. IT-LS-R3-06: the stock lot comes from the row attributes (no source rule), covered by the same test.
- N+1 (NP-LS-R3): the IN_STOCK sum is a LATERAL aggregate inside the same statement (also in the allocation line lock query): picker 2 statements for 1 or 30 STOCK rows, batch 1, allocation PUT ≤ 9, constant per line count.
- Additive field: `PurchaseLineRef.source` ("MANUAL" | "PURCHASE_ORDER" | "STOCK") on picker/batch rows for the "Memo Stock" tag.
