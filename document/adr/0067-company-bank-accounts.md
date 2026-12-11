# ADR-0067: Company bank accounts in Company Profile, referenced by Payable and Receivable payments

- Status: Accepted (owner 2026-12-08)
- Date: 2026-12-08
- Feature / source UI revision: `company-bank-accounts` / UI revision 1 (owner request 2026-12-08; prototype "Select Bank – Option B (inline cards)"; ui-spec in progress)
- SA revision: 1 (`pending-review`)
- Deciders: owner (developer-07-jeweal); approval pending
- Approval evidence: none
- Supersedes / related ADRs: amends [ADR-0021](0021-company-profile-in-partner-service.md) (company profile, additive; module now in `backend-api-master`, schema `partner`), [ADR-0061](0061-payable-document.md) (payable payments: `bankAccountId` was listed as a future additive input), [ADR-0062](0062-receivable-document.md) (receivable payments, master internal API D9); [ADR-0066](0066-client-side-export-print-pdfmake-excel.md) unchanged (owner 2026-12-08); related [ADR-0031](0031-private-master-authorization-boundary.md), [ADR-0050](0050-approval-setting-draft-send-to-approve.md)

## Context

The owner (2026-12-08) asked for a "Select Bank" list in Company Profile, after Company
Currency: several company bank accounts, each a bank (select), account details (multi-line
text) and a "Show on invoice" flag. The prototype's "Set as default account" flag was removed by
the owner. The list feeds the Bank field of the Bank / Mobile Transfer payment method in Payable
(`backend-api-master`, `partner.payable_payment.bank_name`) and Receivable
(`backend-api-inventory`, `inventory.receivable_payment.bank_name`), which today is free text
(`bankName`, 1–100 characters, e.g. "KBank").

Current state (checkout 2026-12-08):

- Company Profile is one row (`partner.company_profile`, `id = 1`) owned by the `company-profile`
  module of `backend-api-master`; it has `bank_details TEXT` (plain text ≤ 5,000, SA-CP-13) and
  `show_bank_details_on_invoice`. Saves are whole replacements with optimistic `version`
  (SA-CP-08). tRPC `companyProfile.get/options/save/removeLogo` + logo REST.
- `printContext.get` (ADR-0066) returns `company.bankDetails` ("" unless the flag is on).
- Payable: `payable.options` (payable:VIEW) returns vendors + company currency. Payments: ≤ 4,
  one per method, so a document has **at most one** BANK_TRANSFER payment.
- Receivable: inventory `GET /receivable/options` proxies master internal
  `GET receivable/reference`; saves read master `GET receivable/prepare` before the inventory
  transaction (ADR-0062 D9). Inventory never reads `partner` tables.
- No bank master or bank list exists in code (search 2026-12-08); the prototype uses a fixed list
  of seven Thai banks.

Frontend TODO: [company-bank-accounts](../task/todo/company-bank-accounts.md). SA bundle:
[document/apps/backend/master/company-bank-accounts/](../apps/backend/master/company-bank-accounts/decisions.md).

## Decision

1. **Owner and storage.** `backend-api-master`, module `company-profile`, new table
   `partner.company_bank_account` (UUID id, `position` 1–20, `bank_code`, `account_details`
   ≤ 1,000 plain text, `show_on_invoice`, audit columns, soft delete). At most **20 active**
   accounts. No own version: the list is guarded by `company_profile.version`.
   [database diagram](../apps/backend/master/company-bank-accounts/database-diagram.md).
2. **Bank list is a fixed code list** in master reference data (`BANK_OPTIONS`, code + English
   name), append-only; a retired code stays resolvable and stays valid on an account that already
   has it. `OTHER` ("Other bank") requires account details (bank name written there). Returned by
   `companyProfile.options.banks`. No bank master table.
3. **API: part of the existing Company Profile save.** `companyProfile.save` gains optional
   `bankAccounts` (whole ordered list, 0–20; absent = unchanged), saved in the same transaction
   and version bump; `companyProfile.get` (and every procedure returning the profile) returns
   `profile.bankAccounts`. No new procedures for the list.
4. **Readers.** `payable.options` (payable:VIEW) and inventory `GET /receivable/options`
   (receivable:VIEW, through master `receivable/reference`) return the active accounts
   (`id, bankCode, bankName, accountDetails`). No company-profile grant is needed or given.
5. **Payment reference = id + snapshot.** BANK_TRANSFER input changes from free `bankName` to
   `bankAccountId`. Rows store `bank_account_id` plus snapshots `bank_name` (bank label; for
   `OTHER` the first non-empty details line) and `bank_account_details`. Later edits/deletes of
   the account never change saved documents. Existing free-text rows stay readable
   (`bankAccountId: null`). Payable validates in its write transaction (same DB, FK); inventory
   validates through `receivable/prepare?bankAccountId=` before its transaction (no cross-schema
   read, no FK). A soft-deleted account is accepted only when it is the one already stored on that
   document's payment (stored snapshot kept).
6. **Owner decision 2026-12-08: the list is additive.** The existing Company Profile Bank Details
   text (`bank_details`) and its "show on invoice" flag keep their schema and API unchanged, and
   ADR-0066 `printContext.company.bankDetails` / `showBankDetailsOnInvoice` are unchanged. No data
   copy. The list's only consumer is the Payable/Receivable BANK_TRANSFER Bank selection; the
   per-account `show_on_invoice` flag is stored and returned only (no print effect in this
   revision).
7. **Migrations** with rollback scripts: master `20261208090000_company_bank_account`, inventory
   `20261208100000_receivable_bank_account` (expand only, no backfill).

## Alternatives

- **Separate list procedures** (`companyBankAccount.list/create/update/delete`): more endpoints,
  per-row concurrency and a second Save button; rejected — the page has one Save and one version.
- **JSONB array column on `company_profile`**: no stable ids for payment references, harder
  validation; rejected.
- **Bank master table with its own Setup page**: owner asked for a select, not a maintained
  master; adds a page and permission. Can be added later behind the same `bankCode`.
- **Snapshot only (no id)** in payments: loses the link for reporting; **id only**: history would
  change when an account is edited. Both rejected in favour of id + snapshot.
- **Inventory reads `partner.company_bank_account` directly**: violates ADR-0027 ownership;
  rejected. **Hard delete** of accounts: breaks the payable FK and the "keep stored account on
  edit" rule; rejected.
- **Replace the Bank Details textarea with the list as the invoice source** (derive
  `printContext.bankDetails` from flagged accounts): rejected by the owner 2026-12-08.

## Consequences and capacity

- Breaking input change for Payable/Receivable BANK_TRANSFER (`bankName` → `bankAccountId`):
  frontend, master and inventory release together. Company Profile save stays compatible
  (optional fields). A BANK_TRANSFER payment cannot be saved until at least one account exists.
- Rollback: down scripts drop the new columns/table; safe while no payment references an account,
  afterwards forward-fix only (snapshots in `bank_name` stay readable after rollback).
- Capacity: ≤ 20 active rows (soft-deleted rows only grow by owner edits); a save adds ≤ 24
  statements inside the existing one-row-locked transaction; options/prepare add one indexed read
  of ≤ 20 rows; print payload unchanged. No new container, cache, package, pool or
  job; no infra or devops change. Fits the 4 GB / 2 vCPU host unchanged.

## Acceptance and approval

Covers: this ADR, [decisions](../apps/backend/master/company-bank-accounts/decisions.md),
[api-contract](../apps/backend/master/company-bank-accounts/api-contract.md),
[database-diagram](../apps/backend/master/company-bank-accounts/database-diagram.md),
[sequence-diagram](../apps/backend/master/company-bank-accounts/sequence-diagram.md),
[authorization](../apps/backend/master/company-bank-accounts/authorization.md),
[error-handling](../apps/backend/master/company-bank-accounts/error-handling.md),
[testing](../apps/backend/master/company-bank-accounts/testing.md) and the Backend items of the
[central TODO](../task/todo/company-bank-accounts.md). No package. Checks: testing.md UT/IT-CBA.
Keep Proposed until the owner approves this revision.

## Amendment: Revision 2, owner 2026-12-10: free-text bank name

- Authority: owner chat 2026-12-10 "ให้ component Bank ใช้เป็น textfield ธรรมดาแทน"; on follow-up the
  owner chose a free-typed bank name with **no fixed list**. Owner-directed change of SA-CBA-03 /
  Q-CBA-SA-02 / Q-CBA-SA-05; no new approval loop. Security audits waived by the owner.
- **Supersedes SA-CBA-03** (fixed `BANK_OPTIONS` code list) and the `OTHER` rule: each account stores
  `bank_name VARCHAR(100)` (trimmed, 1–100 characters, CHECK `btrim(bank_name) <> ''`).
  `BANK_OPTIONS` is removed from api-master; `companyProfile.options` no longer returns `banks`.
- Contract: `bankAccounts[]` input/output carry `bankName` instead of `bankCode`
  (`bankAccounts.N.bankName` / `required` | `too_long`); `accountDetails` optional ("" allowed, may be
  omitted); duplicate = same `bankName` (case-insensitive) + identical normalized details
  → `bankAccounts.N.accountDetails` / `duplicate`. Picker options (`payable.options`, inventory
  `GET /receivable/options`, master internal `receivable/reference` / `receivable/prepare`) are
  `{id, bankName, accountDetails}` (no `bankCode`). Payment snapshot `bank_name` = the account's stored
  `bank_name`. Id + snapshot rule (SA-CBA-07/08) unchanged; inventory schema unchanged.
- Migration (additive, master only): `20261210090000_company_bank_account_free_text` adds `bank_name`
  (backfilled from the rev 1 label / OTHER first details line), drops `company_bank_account_code_check`
  and `company_bank_account_other_check`, makes `bank_code` **nullable and unused for one release**
  (column comment; cleared on update, NULL on insert; a later migration drops it). Rollback
  `prisma/rollback/20261210090000_company_bank_account_free_text.down.sql` maps names back to codes
  (unknown name → `OTHER` with the name as first details line). The applied rev 1 migration is not edited.
- Release: master migration + master + inventory + frontend together (`bankCode` → `bankName` is
  breaking for the Company Profile list and the pickers). Capacity unchanged.
