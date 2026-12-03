# Handoff: os-payable backend → frontend / parent (2026-12-03)

- Feature / revisions: `os-payable`, UI rev 1 + SA rev 1, approved by the owner 2026-12-03 ([TODO](../../task/todo/os-payable.md)); [ADR-0064](../../adr/0064-os-payable-report.md) Accepted.
- Scope done: BE-OP-001…004; BE-OP-005 verification (suites, N+1 review, PF-OP-01…05) recorded in [testing.md § Evidence](../../apps/backend/master/os-payable/testing.md#evidence). `sec-auditor` + `security-auditor` on this source revision are the parent's (not run here).
- Not committed or pushed. No change to the shared dev database: the migration was applied only to a disposable PostgreSQL 18.6 container (`f1-osp-pg`, tmpfs, 127.0.0.1:55447; databases `f1_system` and `f1_perf`). CSRF files untouched. No frontend file edited.

## Verified contract (as implemented — identical to the api-contract)

Master tRPC queries on `/api/master/trpc` (existing `masterTrpc` client; types inferred from `MasterRouter`):

| Procedure | Input | Output |
|---|---|---|
| `osPayable.options` | none (`{}` tolerated, any key refused) | `{ companyCurrency: string \| null, vendors: { id, code, name }[] }` (≤ 1,000, name order) |
| `osPayable.rows` | `{ q?, vendorIds?: string[], status?, from?, to?, sort?, dir?, page?, pageSize? }` | `{ items: OsPayableRow[], total, page, pageSize, summary }` |
| `osPayable.payables` | `{ purchaseIds: string[] }` (1..25 uuids) | `{ items: { purchaseId, payables: { payableId, docNo, docDate, status, paidAmount, paidAmountDoc, remark }[], truncated }[] }` |

- Defaults: `status` `notSettled`, `sort` `dueDate`, `dir` `desc` for `docDate` else `asc`, `page` 1, `pageSize` 25. Bounds: `q` trimmed ≤ 100 (blank = absent), `vendorIds` ≤ 50 (`[]` = absent), dates `YYYY-MM-DD` with span ≤ 366 days, `page` 1..200, `pageSize` 10 | 25 | 50. Arrays are de-duplicated and lower-cased.
- Row fields: `purchaseId, docNo, docDate, dueDate, ref, overdueDays, status, vendorId, vendorCode, vendorName, lineCount, firstStoneCode, extraStoneCodes, currency, rate, amountDoc, paidDoc, pendingDoc, balanceDoc, amount, balance, paid, pending, payableCount` — no `syncPending`. Money 2 dp strings, `rate` 6 dp or `null`; company values `null` without a rate.
- Summary: `asOf, companyCurrency, counts { notSettled, overdue, open, dueIn7Days }` (status filter not applied), `totals { amount, paid, pending, balance }` and `excludedNoRate` (status filter applied).
- Errors (`data.domainCode`): `UNAUTHENTICATED` (401), `PERMISSION_DENIED` / `LICENSE_REQUIRED` (403), `VALIDATION_ERROR` (400, `data.fieldErrors[{path, code}]`: `q` `too_big`; `vendorIds` / `purchaseIds` `invalid` / `too_many`; `purchaseIds` `required`; `to` `before_from` / `range_too_long`; unknown key → path `(root)` `unrecognized_keys`; other fields use zod codes on their path), `OS_PAYABLE_BUSY` (503, `data.details.retryAfterSeconds: 2`), `OS_PAYABLE_TIMEOUT` (503, `data.details.limitSeconds: 5`), `AUTHORIZATION_UNAVAILABLE`, `DEPENDENCY_UNAVAILABLE` (503).
- Permission: `outstanding-payable:VIEW` on every procedure, checked before validation and before any query. `purchase:VIEW`, `payable:VIEW` / `APPROVE` and `purchase-outstanding:VIEW` do not grant it.

## Deviations / call-outs

1. **None in the contract.** Fields, inputs, codes and defaults are as in the api-contract.
2. Unknown-key validation errors carry the path `(root)`. This is the existing master `zodFieldErrors` behaviour, and the contract does not name a path for that case.
3. Array type errors (an array item that is not a string, or a value that is not an array) are reported at array level as `invalid`, so no per-item paths like `vendorIds.0` appear.
4. `OsPayableService` takes optional `{ guard, db, statementTimeoutMs }` for tests and is constructed by default in `createMasterRouter`. `app.module.ts` and `main.ts` are unchanged.
5. Frontend note from the architecture: do not tRPC-batch `payables` together with `options` + `rows`. Each procedure takes one of the 2 guard slots.

## Files

- New: `backend-api-master/src/common/report-guard.ts`, `src/os-payable/os-payable.schemas.ts`, `src/os-payable/os-payable.service.ts`, `prisma/migrations/20261203100000_os_payable/migration.sql`, `prisma/rollback/20261203100000_os_payable.down.sql`, `test/os-payable/{os-payable.schemas,os-payable.service,report-guard,os-payable-router}.test.ts`, `test/os-payable/os-payable.db.integration.test.ts`, `test/os-payable/os-payable.perf.db.integration.test.ts` (opt-in `PARTNER_PERF_DATABASE_URL`, database `f1_perf`).
- Changed: `prisma/schema.prisma` (one `@@index … where: raw(…)` on `Purchase`), `src/master/router.ts` (imports, `osPayable` service default, `osPayable` router), `src/master/authorization.ts` (`MasterMenu` + `"outstanding-payable"`), `src/common/errors.ts` (2 messages).

## Migration

- `20261203100000_os_payable`: `CREATE INDEX purchase_os_payable_idx ON partner.purchase (doc_date DESC, id DESC) WHERE status = 'APPROVED' AND deleted_at IS NULL AND paid_amount < grand_total`. No backfill. Build time was 102 ms on 200,000 Purchases (808 kB). `prisma migrate diff` shows no difference for this index. The diff output does contain older, unrelated SQL-only index and FK lines.
- Rollback: `prisma/rollback/20261203100000_os_payable.down.sql` (`DROP INDEX IF EXISTS`). After the rollback, delete the `_prisma_migrations` row. IT-OP-B12 verifies that the rollback drops only this index.
- Run it in the authorized one-off migrate job. It was not applied to the dev DB.

## Open items

- BE-OP-005: the parent's security reviews on this source revision.
- Dev DB migration and live smoke test through nginx: not done (not authorized here).
