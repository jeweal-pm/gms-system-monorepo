# INV-20261204-002 — End-to-end chain manual-test findings (E-1…E-7)

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-04 (pass 1; E-1, E-2, E-3 stone code, E-4 empty text, E-5, E-6, E-7 fixed); both pre-handoff reviews clear on `9552e274048e9410`; E-3 Stock ID display and E-4 Stock ID search closed as by design (ADR-0055 D9, Q-LOT-10/10a; owner 2026-12-04 "คงไว้ตามเดิม แล้วปิด E-3 และ E-4 ส่วน Stock ID ว่าเป็นไปตามที่ออกแบบไว้")
- Owner: frontend (E-1…E-7 UI/wording); backend-api-inventory only where a finding needs an additive read field / search key (E-3 Stock ID on sale rows, E-4 Stock ID search, E-6 "used in" document type + number)
- Priority: E-2 first (medium), then E-1, E-3…E-7 (low)
- Auditor / mode / run ID: manual-tester, customer-perspective end-to-end UI run through the dev app (headless Chrome), 2026-12-04
- Date and audit scope: 2026-12-04; Purchase → Load to Stock → Stock Card / Stock Value / Aging Stock → Sale → Receivable → O/S Receivable; Purchase → Payable → O/S Payable; "in use" locks
- Source commit, dirty paths, and relevant content hashes: branch `fix/04-12-26-inv` at origin/dev `d7c6759` plus uncommitted INV-20261204-001 work
- Related ticket / root-cause fingerprint: report [2026-12-04-e2e-chain](../../testing/user-check/2026-12-04-e2e-chain.md); earlier known item E-1 listed out of scope in [INV-20261204-001](INV-20261204-001-settlement-manual-test-findings.md)
- Category: hardening (functional/wording defects found by manual testing; no data was changed wrongly; no security impact)
- Verdict: not-applicable

## Evidence and impact

Reproduction steps and screenshots are in the report. All quantities, weights and money carried correctly through the chain.

| ID | Finding | Impact |
|---|---|---|
| E-2 | A Sale / Purchase save refused because the document became in use (409) leaves the page read-only but showing the **unsaved** edited values until reload; on Purchase no message was seen | **Medium** — user believes an unsaved change was kept |
| E-1 | Sale approve confirm says "Its 0 items are recorded as sold" (stock is reduced correctly) | Low, wording |
| E-3 | Sale row picked From Stock shows Stone code "—" and empty Stock ID before Save; Stock ID never shown on the sale | Low |
| E-4 | Sale › From Stock search does not match a Stock ID; empty result says "No stock with anything available." instead of "no match" | Low |
| E-5 | Stock Value Unit column shows "—" where Aging Stock shows "/ct" | Low |
| E-6 | "In use" notes differ: Sale "Used in 6" (no type), Purchase "Used in Load to Stock" (no number), Load to Stock names neither | Low |
| E-7 | Payable approve confirm: "Its 1 purchase payment reduce the purchases' outstanding…" (grammar / plural) | Low, cosmetic |

## Proposed work

- Allowed code scope: frontend `frontend/src/features/{sale,purchase,load-to-stock,approve-center,stock-value,payable,receivable,settlement}/**` and shared components they use (regression-tested); backend-api-inventory additive read/search only (Stock ID search key for the sale stock picker, Stock ID on sale rows, document type + number in the in-use detail) and backend-api-master additive in-use detail for Purchase if needed. No schema migration, no write-path or business-rule change.
- Suggested remediation: E-2 on an in-use refusal, discard the edit and reload the stored document (or keep the form open with a persistent error) and always show the refusal message; E-1 count the sale's rows/items correctly in the confirm; E-3 show stone code and Stock ID from the picked stock; E-4 add Stock ID to the search and use a "No stock matches …" empty message; E-5 show the price unit; E-6 one wording "Used in <Type> <No.>"; E-7 singular/plural wording.
- SA design / contract / flow / dependency change needed: none expected (additive read fields only); escalate to SA if a finding needs more.
- Acceptance criteria: each E-n reproduction no longer reproduces; unit/integration tests cover each change; existing suites pass.
- Safe verification plan: frontend vitest, tsc, ESLint; backend unit/integration tests for any touched service (disposable PG only); optional manual-tester re-run.

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: owner chat 2026-12-04 "เปิด INV ใบเดียวแล้วแก้ E-1 ถึง E-7 รวมกัน โดยทำ E-2 ก่อน"
- Approval date: 2026-12-04
- Separate approved SA bundle/revision, if required: not required (additive)

## Implementation and resolution

Apply [bounded remediation](../../workflow/remediation.md).

- Selected work ID / root-cause fingerprint: E-1…E-7 of the 2026-12-04 end-to-end manual test
- Corrective pass limit: 3 (initial fix included)
- Passes allocated: 1
- Active pass: 1
- User-authorized extension and new limit: none
- Stop reason / missing prerequisite: none
- Reopen evidence and explicit selection: none

| Pass | Owner(s) / input revision or hash | Causal hypothesis / new evidence | Meaningful change | Authorized verification / result / failure signature | Next fact or terminal decision |
|---|---|---|---|---|---|
| 1 | frontend (+ backend-api-inventory additive read) / `d7c6759` + working tree of `fix/04-12-26-inv` (incl. uncommitted INV-20261204-001 work) | **E-2** a refused write calls `reload` = `setMode("view")` + refetch; the page remounts only on a new server `version` (key `id:version`), and a 409 `<CODE>_IN_USE` leaves the version unchanged, so the form keeps the unsaved edit read-only; the refusal toast auto-closes after 3 s (likely why the Purchase message was missed). Same code path in DocumentForm (Sale, Purchase, all trade documents), Load to Stock, Payable, Receivable. **E-1** `GET /approval/pending?type=sale` has no `lineCount` (contract omits it) → `toPendingItem` defaults 0 → "0 items are". **E-3** `lotToSaleLine` never copied the lot's `stoneCode`. **E-4** the shared lot dialog showed the page's "nothing available" text for an empty *search* result. **E-5** stock-value api-contract sends `unit` (CT/PCS); the frontend schema read `priceUnit` (Aging's key) → always null → "—". **E-6** `usedBy` carries only the number; the UI printed it bare; Load holders listed reserve / memo-out / stock-adjustment holds only, never a Sale that consumed the load's stock. **E-7** hard-coded "reduce the purchases'" for any count. | **E-2** new `trade-document/refusal.ts` (`useDocumentToast`: refusal toasts stay until closed; `showStoredCopy`: reset to the stored copy, then view mode) used by DocumentForm, LoadToStockPage, PayablePage, ReceivablePage for every refused reload (flow codes, deleted, LS in use). **E-1** inventory Sale pending rows add `lineCount` (additive); `items()` reads "items are" for an unknown count. **E-3** stone code copied onto the picked row (not sent; server unchanged). **E-4** "No stock matches your search." when a search / date filter matches nothing. **E-5** stock-value schemas read `unit` into `priceUnit`. **E-6** `usedByText`: Sale → "Receivable N", Purchase → "Payable N" or "Load to Stock"; Load holders "Type No." and `Used in … · Read-only`; inventory `holders` (load detail + `LOAD_TO_STOCK_IN_USE`) add `sale` from `sale_line_alloc` (additive, indexed). **E-7** singular / plural for Payable and Receivable. | Frontend `vitest run` 203 files / 1857 passed; `tsc --noEmit` clean for src + test (stale generated `.next/types` errors only, pre-existing); ESLint 0 errors (2 pre-existing warnings in `auth/login-form.tsx`). Inventory `tsc --noEmit` clean, ESLint clean, `vitest run` on a disposable PostgreSQL 18.6 (tmpfs, 127.0.0.1:55433, 768 MB / 1 CPU, removed after): 28 files / 357 passed, 4 files / 11 skipped (opt-in perf); affected Sale / own-stock / Load to Stock / Stock Adjustment DB suites 11 files / 98 passed. | Pass succeeded for the fixed parts; E-3 Stock ID display and E-4 Stock ID search **not implemented**: they contradict owner decisions Q-LOT-10 / Q-LOT-10a (ADR-0055 D9: no Stock ID in lot pickers / lot lines, not searchable; Q3 keeps a Sale lot line at `""`). Needs an SA design revision and owner approval before code; no further pass on them. Security reviews pending (parent). |

- Assigned owner and start date: frontend (+ backend additive), 2026-12-04, branch `fix/04-12-26-inv`
- Changed files / implementation revision (pass 1, working tree on `d7c6759`):
  - frontend src: `features/trade-document/refusal.ts` (new), `trade-document/document-form.tsx`, `trade-document/approval-flow.tsx`, `trade-document/flow-status.ts`, `trade-document/memo-stock-modal.tsx`, `load-to-stock/api.ts`, `load-to-stock/components/LoadToStockPage.tsx`, `payable/components/PayablePage.tsx`, `receivable/components/ReceivablePage.tsx` (E-2 lines only; INV-20261204-001 edits in these files predate this pass), `approve-center/menus.ts`, `sale/form.ts`, `stock-value/types.ts`
  - frontend tests: new `test/trade-document/refusal.test.ts` (UT-E2-01/02), `test/trade-document/refusal.integration.test.ts` (IT-E2-01/02: real master tRPC link and inventory REST client, shared flow hook, real react-hook-form store), `test/stock-value/unit.integration.test.ts` (IT-E5); updated `approve-center/menus.test.ts` (UT-AP-01b), `sale/sale-platform.integration.test.ts` (E-1), `sale/sale-form.test.ts` (E-3), `trade-document/own-stock.integration.test.ts` (E-4, E-6 Load), `stock-value/api.test.ts` (E-5), `payable/approval.test.ts`, `receivable/receivable-page.integration.test.ts`, `purchase/purchase-page.integration.test.ts`, `trade-document/approval-flow.test.ts` (E-6 / E-7 wording)
  - backend-api-inventory: `src/modules/sale/read.ts` (pending `lineCount`), `src/modules/load-to-stock/read.ts` and `src/modules/stock/holds.ts` (`sale` holders); tests `test/sale/sale.db.integration.test.ts`, `test/sale/own-stock.db.integration.test.ts`
  - No migration, write path, business rule, manifest, lockfile or Docker change. Contract docs not edited: Sale pending `lineCount` and holder type `sale` are additive fields for SA to record in the sale / load-to-stock api-contracts.
- Checks performed, results, and limitations: see the pass-1 row. Limitation: the frontend runner has no DOM environment (`environment: "node"`, no testing-library), so the page click path Edit → Save → 409 is covered through the shared refusal module and flow hook with a real form store, not by clicking the rendered page; a manual-tester re-run of report E-2 is the remaining end-to-end check. Dev containers `f1-system-frontend-1` and `f1-system-backend-api-inventory-1` restarted (healthy).
- Follow-up auditor and verification evidence: sec-auditor clear on 9552e274048e9410 (focused pre-handoff, read-only, 2026-12-04; pass-1 changes only). Load detail (`requireGrant load-to-stock VIEW`) and `LOAD_TO_STOCK_IN_USE` holders gain only `{documentType:"sale", documentNo}` (≤ 5, parameterised `$queryRaw`, uses `stock_load_idx` + `sale_line_alloc_own_stock_idx`); no Stock IDs, quantities, customer or per-line allocations are returned, so ADR-0055 D9 is kept; the pre-existing `stockIds` in the 409 are unchanged. The Sale doc number joins the reserve / memo-out / stock-adjustment numbers already shown to load-to-stock viewers (same SA rev 2 pattern); SA should record type `sale` in the load-to-stock contract. Sale pending `lineCount` is a column of the same row behind `canApprove(sale)`. Frontend `refusal.ts`, `usedByText`, holder labels and toasts render as React text only (no HTML sink, URL or storage). Limits: static review; no live request run. | security-auditor (focused pre-handoff, read-only, 2026-12-04) on the same revision `9552e274048e9410`, pass-1 E-1…E-7 changes only: **clear, no ticket**. Independent evidence: `sale` holders (`load-to-stock/read.ts` getDetail, `stock/holds.ts` loadHolders) return only a constant type + Sale `doc_no`, never allocation ids / Stock IDs (ADR-0055 D9 unaffected); same exposure class as the existing reserve / memo-out / stock-adjustment holders behind `requireGrant(load-to-stock, VIEW)` (`app.ts:211`) or the EDIT-guarded writes raising `LOAD_TO_STOCK_IN_USE` (`service.ts:211/298/415`); tagged-template parameters only, `LIMIT 5`, PK/FK joins with `sale_line_alloc_own_stock_idx`. Sale pending `lineCount` reads the existing NOT NULL `line_count` on the PENDING_APPROVAL-scoped, cursor-limited query. Frontend: holder / `usedBy` / refusal strings render as React text (`Toast` `{message}`; no `dangerouslySetInnerHTML` in `frontend/src/features`); `showStoredCopy` resets the form to the stored detail including its `version`, only on `saved?.id` refetch paths (`approval-flow.tsx:93,102`), deleted outcomes, or `detail`-gated LS in-use, so a later save cannot carry the discarded edit or a stale version; stock-value `unit`→`priceUnit` and Sale `stoneCode` are display-only. Pre-existing, unchanged and out of scope: `LOAD_TO_STOCK_IN_USE` details also carry `stockIds` (≤ 20). Limits: static review; no tests run by this auditor; no live services contacted; Load VIEW seeing a Sale document number is a permission/product question, not a vulnerability.
- Remaining risk or reopened validation gap: E-3 Stock ID on Sale rows and E-4 Stock ID search closed as by design (owner 2026-12-04; ADR-0055 D9 unchanged). Purchase "Used in Load to Stock" still has no load number (master does not store it; needs master→inventory lookup, out of scope). New additive fields (Sale pending `lineCount`, load holder type `sale`) still to be recorded by SA in the sale / load-to-stock api-contract docs. No browser re-run of E-1…E-7 yet (manual-tester recommended).
- Completion report under document/task/done/:
- Final status / date: resolved, 2026-12-04 (E-3/E-4 Stock ID parts closed as by design)
