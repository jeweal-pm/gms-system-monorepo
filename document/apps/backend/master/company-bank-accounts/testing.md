# Testing: company-bank-accounts (SA revision 1, pending-review)

Follow `document/workflow/automated-testing.md`. Master tests in `backend-api-master/test/`
(`company-profile/`, `payable/`, `inventory-internal/`), inventory tests in
`backend-api-inventory/test/receivable/`. Integration tests run against the dev PostgreSQL.

## Unit (UT-CBA-B*)

| ID | Check |
|---|---|
| UT-CBA-B01 | `bankAccounts` schema: strict; 0–20; `id` uuid or null; `plainText(1000)` normalization (CRLF→LF, trailing trim); `OTHER` needs details; absent field allowed |
| UT-CBA-B02 | `BANK_OPTIONS`: codes unique and match `^[A-Z0-9_]{2,20}$`; retired codes excluded from `banks` but resolvable; `OTHER` present |
| UT-CBA-B03 | bankName rule: label per code; `OTHER` → first non-empty details line trimmed, ≤ 100; fallback "Other bank" never reached for valid rows |
| UT-CBA-B04 | List diff planner: create / update changed only / soft-delete omitted / reorder; duplicate id; duplicate (code, details); unknown id; retired code kept on same id, refused on another |
| UT-CBA-B05 | Payable and receivable payment schemas: BANK_TRANSFER requires `bankAccountId`; `bankName` → `not_allowed`; other methods refuse `bankAccountId` (`not_allowed`) |
| UT-CBA-B06 | Snapshot resolver: active → fresh snapshot; deleted + stored id → stored snapshot; deleted + other id / missing → `invalid_reference` |
| UT-CBA-B07 | Company Profile mapper: `bankDetails` / `showBankDetailsOnInvoice` unchanged and still required; `bankAccounts` ordered |

## Integration (IT-CBA-B*)

| ID | Check |
|---|---|
| IT-CBA-B01 | Save profile with 3 accounts → get returns them in order; version +1 once; edit one, remove one, add one → soft-deleted row has `deleted_at/by`, others unchanged rows not rewritten |
| IT-CBA-B02 | Save without `bankAccounts` leaves the list unchanged; `[]` removes all; first create (`expectedVersion: null`) with accounts |
| IT-CBA-B03 | 21 entries refused; stale version → `CONFLICT` with no list change; concurrent saves → one wins |
| IT-CBA-B04 | `printContext.get` and `bankDetails` output byte-identical before/after (owner decision 2026-12-08); existing company-profile and export-print suites green |
| IT-CBA-B05 | `payable.options` returns active accounts only; Payable create with an account stores id + snapshot; after the account is edited, `payable.get` still shows the old snapshot; after it is removed, update keeping the same id succeeds with the stored snapshot; a different deleted id → `PAYABLE_REFERENCE_INVALID` |
| IT-CBA-B06 | Legacy payable row (free text, null id) reads unchanged; re-save without an account id → `required` |
| IT-CBA-B07 | Master internal `receivable/reference` includes `bankAccounts`; `receivable/prepare?bankAccountId=` returns active/deleted/null correctly; query count +1 each |
| IT-CBA-B08 | Inventory receivable create/update mirror IT-CBA-B05/B06 through the master client (stub and real dev master); master timeout → 503, nothing written |
| IT-CBA-B09 | Migrations apply on a copy of dev data with existing BANK_TRANSFER rows (CHECK validates); rollback scripts run cleanly while no payment references an account |
| IT-CBA-B10 | Permissions: company-profile VIEW/EDIT + CSRF; payable/receivable VIEW sees options without company-profile grants; no `showOnInvoice` in payable/receivable outputs |
| IT-CBA-B11 | Query budgets: profile get +1 statement; save ≤ +24; payable options +1 (parallel); payable save +1; reference +1; prepare +1 |

## Measurements

- M-CBA-01: p95 `companyProfile.save` with 20 accounts < 150 ms on the production host.

## Implementation evidence (backend, 2026-12-09, BE-CBA-001…009)

Disposable PostgreSQL 18.6 (`cba-it-pg`, `127.0.0.1:5433`, tmpfs, removed after the run): `auth`/`public` structure copied
schema-only from dev (read-only dump), then every master and inventory migration incl. `20261208090000_company_bank_account`
and `20261208100000_receivable_bank_account` applied with `prisma migrate deploy`. `prisma migrate diff` shows no drift for
the new table / columns / index. Security audits waived by the owner for this task.

| Check | File | Result |
|---|---|---|
| UT-CBA-B01…B04, B06 | `backend-api-master/test/company-profile/bank-accounts.test.ts` | pass |
| UT-CBA-B05 (master) | `backend-api-master/test/payable/payable.schemas.test.ts`, `payable-router.test.ts` | pass |
| UT-CBA-B07 + service | `backend-api-master/test/company-profile/company-profile.service.test.ts` | pass |
| IT-CBA-B10 (tRPC field errors, EDIT + CSRF) | `backend-api-master/test/master/router.test.ts` | pass |
| IT-CBA-B01…B07, B09, B11 (master) | `backend-api-master/test/company-profile/company-bank-accounts.db.integration.test.ts` | 8/8 |
| UT-CBA-B05/B06 (inventory), options passthrough | `backend-api-inventory/test/receivable/bank-account.test.ts` | pass |
| IT-CBA-B08…B11 (inventory, real master internal API) | `backend-api-inventory/test/receivable/receivable.db.integration.test.ts` | pass |
| Full master suite (DB opt-in on) | `vitest run` | 1132 passed, 24 skipped (own opt-in gates) |
| Full inventory suite (DB opt-in on) | `vitest run` | 445 passed, 13 skipped; 2 stock-value 5 s timeouts under host load (unrelated module), 45/45 when run alone |
| tsc / ESLint master + inventory | | clean |

### N+1 review (Prisma query events; BEGIN / COMMIT excluded)

| Endpoint | Data access | 1 row | many rows | Result |
|---|---|---|---|---|
| `companyProfile.get` | profile row ∥ active accounts (`company_bank_account_active_idx`) | 2 (1 account) | 2 (20 accounts) | constant, +1 |
| `companyProfile.save` | existing reads + guarded update; list: active read, ≤ 1 soft-delete `updateMany`, ≤ 1 `UPDATE … FROM (VALUES …)`, ≤ 1 `createMany`, final read | 4 list statements (1 new, 20 deleted) | 3 list statements (20 rewritten) | constant (≤ +5), no per-row statement |
| `removeLogo` / logo PUT | + 1 active-accounts read in the transaction | — | — | +1 |
| `payable.options` | + 1 parallel accounts read | same total | same total (20) | +1 |
| `payable.create/update` | + 1 PK read of the account; + 1 stored-payment read only when the account is deleted on update | — | ≤ 1 BANK_TRANSFER per document | ≤ +2 |
| `payable.get` | payment columns added to the existing statement | 4 | 4 | unchanged |
| internal `receivable/reference` | + 1 parallel accounts read | 4 | 4 | +1 |
| internal `receivable/prepare` | + 1 PK read only with `bankAccountId` | 2 / 3 | — | +1 |
| inventory `GET /receivable/options` | passthrough of master reference | 1 + 1 master call | — | unchanged |
| inventory `POST/PUT /receivable` | prepare carries `bankAccountId`; + 1 stored-payment read only for an inactive account on update | BANK_TRANSFER save = cash save statements | — | unchanged master calls |
| inventory `GET /receivable/{id}` | columns added to the payments statement | 3 | 3 | unchanged |

## Implementation evidence: revision 2, free-text bank name (backend, 2026-12-11, BE-CBA-010)

Owner-directed (2026-12-10), audits waived by the owner. Disposable PostgreSQL 18.6 (`cba2-it-pg`, `127.0.0.1:5433`,
tmpfs, removed after the run). `auth`/`public` schema were copied schema-only from dev with a read-only dump. Every master
and inventory migration, including `20261210090000_company_bank_account_free_text`, was applied with `prisma migrate deploy`.
`prisma migrate diff` shows no drift for `company_bank_account`. **Not applied to dev.**

| Check | File | Result |
|---|---|---|
| UT-CBA-B01 (bankName required / too_long / trim, details optional, case-insensitive duplicate, `bankCode` refused), B03 mappers, B04 planner, B06 snapshot | `backend-api-master/test/company-profile/bank-accounts.test.ts` | pass |
| UT-CBA-B07 (`options` without `banks`) | `backend-api-master/test/company-profile/company-profile.service.test.ts` | pass |
| IT-CBA-B10 tRPC field errors (`bankAccounts.N.bankName` required / too_long, `…accountDetails` duplicate) | `backend-api-master/test/master/router.test.ts` | pass |
| IT-CBA-B09 rev 2: column shape, `name_check` validated, down script (name → code) and up script (backfill incl. OTHER first line), blank name refused, both inside a rolled-back transaction; IT-CBA-B01…B07, B11 with names | `backend-api-master/test/company-profile/company-bank-accounts.db.integration.test.ts` | 9/9 |
| Inventory options shape `{id, bankName, accountDetails}` (drops a rev 1 `bankCode`), snapshot rule | `backend-api-inventory/test/receivable/bank-account.test.ts` | pass |
| IT-CBA-B08 (real master, rename in master → fresh snapshot on re-save, stored snapshot kept when removed) | `backend-api-inventory/test/receivable/receivable.db.integration.test.ts` | pass |
| Full master suite (DB opt-in on) | `vitest run` | 112 files passed, 3 skipped; 1130 tests passed, 24 skipped |
| Full inventory suite (DB opt-in on) | `vitest run` | 33 files passed, 4 skipped; 447 tests passed, 13 skipped |
| tsc / ESLint master + inventory | | clean |

N+1 review (rev 2): statement counts are unchanged from revision 1 (IT-CBA-B11 assertions are the same and passing). The
list save is still set-based: one soft delete, one `UPDATE … FROM (VALUES …)` that now also sets `bank_name` and clears
`bank_code`, and one `createMany`. Options, reference and prepare each do one indexed read of 20 rows or fewer. No
endpoint gained a query.
