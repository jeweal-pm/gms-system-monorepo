# Handoff: aging-stock backend → frontend / parent (2026-12-01)

- Feature / revisions: `aging-stock`, UI rev 1 + SA rev 1, approved by the owner 2026-12-01 ([TODO](../../task/todo/aging-stock.md)); [ADR-0061](../../adr/0061-aging-stock-report-and-stored-aging-start.md) Accepted.
- Scope done: BE-AG-001, 002, 003, 005; BE-AG-004 functional tests done, **PF-AG-01…04 deferred by owner 2026-12-01**. BE-AG-006 (sec-auditor + security-auditor) is run by the parent on the combined revision.
- Not committed or pushed. No change to the shared dev database (migrations applied only to a disposable test container). CSRF files untouched.
- Verification: [testing.md § Results](../../apps/backend/inventory/aging-stock/testing.md#results).

## Verified contract (as implemented)

`GET /api/inventory/v1/aging-stock/options` → `{ locations: string[] }` and `GET /api/inventory/v1/aging-stock/rows` → `{ items, total, page, pageSize, asOf }`, exactly as [api-contract](../../apps/backend/inventory/aging-stock/api-contract.md): strict query (`q` ≤ 100, `location` ≤ 40, `from`/`to` `YYYY-MM-DD` on the Load date, `sort` ∈ aging | stockId | loadDate | loadNo | account | stoneCode | balancePcs | balanceWeightCt | amount, `dir` default `desc` for `aging` else `asc`, `page` 1..200, `pageSize` 10/25/50), unknown key → 422 `VALIDATION_ERROR`, `from > to` → 422 on path `to`. Row fields: `stockUuid, stockId, loadId, loadDate, loadNo, account, location, lot, stoneCode, stone, shape, size, color, clarity, cutting, quality, agingStartDate, agingStartKind, agingRestarted, agingDays, balancePcs, balanceWeightCt, priceUnit, price, priceSource, priceRef, amount` (decimals as strings: weight 3, price 4, amount 2). `aging-stock:VIEW` on both routes; `Cache-Control: no-store`; busy/timeout codes `AGING_STOCK_BUSY` / `AGING_STOCK_TIMEOUT` on the shared report guard.

## Deviations from the SA documents (call-outs)

1. **403 body has no `details.required`.** The platform `requireGrant` returns `PERMISSION_DENIED` without details for every report (Stock Card / Stock Value identical); error-handling.md lists `{required:"aging-stock:VIEW"}`. Frontend must key on the code only. Not changed (platform behaviour, outside this scope).
2. **Transfer / Merge/Split document date** is read by a join on the document header inside the existing INSERT (the header is written earlier in the same transaction on every apply path) instead of being passed in the apply context; callers in `stock-transfer-location/` and `merge-split/` are untouched. Same values, no extra statement.
3. **Extra small edits outside the listed files** (needed to compile): `backend-api-inventory/src/platform/auth/principal.ts` (`Menu` type + `"aging-stock"`), `src/app.ts` deps type `agingStock?: { statementTimeoutMs?: number }` beside the one registration line, `prisma/seed/mock-inventory.sql` (sets the two new NOT NULL columns), `test/merge-split/domain.test.ts` (fixture fields).
4. **`runReport` option `noJit`** (guard.ts): Aging Stock transactions run with `set_config('jit','off',true)` in the existing set_config round trip. Stock Card / Stock Value behaviour unchanged.
5. **Amount sort** reads the latest Sale line once per distinct unpriced stone set-based (`DISTINCT ON`) instead of the shared LATERAL probe; same rules (IT-AG-R2 asserts identical rows across both plans). The shared `lastSaleJoin` fragment is used by Stock Value and by the Aging Stock page-first plan.

## Migrations

- Inventory `20261201100000_aging_stock` (columns, set-based backfill in apply order, NOT NULL, 2 CHECKs, `stock_aging_idx`); rollback `backend-api-inventory/prisma/rollback/20261201100000_aging_stock.down.sql`. Run in the one-off migrate job with the service idle.
- Auth `20261201100000_aging_stock_grants` (idempotent copy of the union of VIEW/PRINT/EXCEL of both closing-stock leaves).

## Open items

- PF-AG-01…04 deferred by owner 2026-12-01 (opt-in harness `test/aging-stock/perf.db.integration.test.ts`).
- IT-AG-W4 (Stock Adjustment) and the 200-chain oracle IT-AG-S3 have no dedicated case (see testing.md).
- BE-AG-006 security reviews (parent).
