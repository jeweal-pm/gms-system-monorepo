# SA decisions: company-bank-accounts (backend-api-master + backend-api-inventory)

- Feature ID / SA revision: `company-bank-accounts` / SA 1 — **pending-review** (2026-12-08)
- Source UI revision: 1 (ui-spec in progress; [central TODO](../../../../task/todo/company-bank-accounts.md))
- Owner request (2026-12-08, request, not approval): "Select Bank" list in Company Profile after
  Company Currency; each entry = bank (select) + account details (multi-line) + "Show on invoice";
  **no default-account flag** (owner removed it); the list feeds the Bank field of Bank / Mobile
  Transfer in Payable and Receivable (today free text). Prototype: "Select Bank – Option B (inline
  cards)" (seven Thai banks, inline cards, add/remove).
- **Owner decision (2026-12-08, relayed by the coordinator):** keep the existing Company Profile
  Bank Details text field and its "show on invoice" flag exactly as they are — no change to their
  schema, API or ADR-0066 `printContext.bankDetails`. The bank account list is **additive**; its
  only consumer is the Bank selection of Payable and Receivable payments (SA-CBA-09). This is a
  scope decision; it is not approval of this SA revision.
- ADR: [ADR-0067](../../../../adr/0067-company-bank-accounts.md) (Proposed)
- Bundle: this file, [api-contract](api-contract.md), [database-diagram](database-diagram.md),
  [sequence-diagram](sequence-diagram.md), [authorization](authorization.md),
  [error-handling](error-handling.md), [testing](testing.md). Main user flow:
  `document/diagram/company-bank-accounts-flow.md` (ui-spec, if created).
- Reused unchanged: company-profile SA rev 3 (SA-CP-01…18, incl. `bankDetails` /
  `showBankDetailsOnInvoice`), export-print SA rev 1 / ADR-0066 (**fully unchanged**, incl.
  `printContext`), payable SA rev 2 and receivable SA rev 1 except the BANK_TRANSFER fields,
  ADR-0031 authorization order, ADR-0050 approval flow.
- Approval: **approved** — owner chat 2026-12-08 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0067; all defaults Q-CBA-01…17 and Q-CBA-SA-01…07 accepted; owner decision: existing Bank Details field kept). Approving "company-bank-accounts SA revision 1" approves every file above,
  ADR-0067 and the Backend items of the central TODO; owner questions not answered take their
  defaults.

## Architecture (service checklist)

| Topic | Decision |
|---|---|
| Owning domain | Company Profile module of `backend-api-master` (code `src/company-profile/`, schema `partner`). Historic docs live in [`partner/company-profile`](../../partner/company-profile/decisions.md); the module now runs in api-master with the partner schema. |
| Public boundary | Existing master tRPC (`/api/trpc/master` via Nginx): `companyProfile.*`, `payable.*`. Inventory Hono REST `/receivable/*`. Master internal REST for inventory (`receivable/reference`, `receivable/prepare`, service token). No gateway. `printContext.get` unchanged. |
| Cross-service | Inventory → master `receivable/reference` and `receivable/prepare` only (existing calls, extended additively). No new call, no cross-schema read/FK, no shared transaction. |
| Transactions | Company Profile save: one master transaction (profile row `FOR UPDATE`, list replace). Payable save: account read inside the existing payable write transaction. Receivable save: master prepare read before the inventory transaction (existing pattern; no lock). |
| Timeouts/retry | Existing master client timeouts/retries for read calls (ADR-0062 D9); writes are not retried. |
| Containers / infra / devops | None changed. No infra or devops bundle. |
| Dependencies | **No new package** (Zod, Prisma, `uuidV7` from `@gms/storage` already installed). `tech-stack.md` unchanged. |
| Capacity | ≤ 20 active accounts; each read ≤ 20 rows by index; save ≤ 24 extra statements in one transaction; no print payload change. 4 GB / 2 vCPU budget unchanged. |

## Decisions (approve "as written", or name an ID to change it)

| ID | Decision | Why / alternatives |
|---|---|---|
| SA-CBA-01 | **Table `partner.company_bank_account`** in api-master: `id UUID` (uuidV7), `company_profile_id SMALLINT = 1` FK, `position 1..20`, `bank_code`, `account_details VARCHAR(1000)` plain text, `show_on_invoice`, `created_*`, `updated_*`, `deleted_at/by`. Bounds: ≤ **20 active** accounts; details ≤ **1,000** characters after normalization (CRLF→LF, trailing whitespace trimmed, same `plainText` rule as SA-CP-13). | Child of the single profile row; ids needed for payment references. JSONB column rejected (no stable ids). |
| SA-CBA-02 | **Soft delete.** Removing an account from the list sets `deleted_at/by`; rows are never hard-deleted. Reads return active rows ordered by `(position, id)`. No per-row version. | Payable FK and the "keep stored account on edit" rule (SA-CBA-08). Deleted rows grow only with owner edits. |
| SA-CBA-03 | **Bank list is a fixed, append-only code list** `BANK_OPTIONS` in `backend-api-master/src/common/reference-data.ts` (Q-CBA-SA-02 default list), returned by `companyProfile.options.banks`. A code may be retired (hidden from `banks`) but never removed; an account keeping its retired code stays valid. `OTHER` = "Other bank" and requires non-empty account details. | No bank master exists; owner asked only for a select. A bank master page can later back the same codes. |
| SA-CBA-04 | **Save with the profile.** `companyProfile.save` input gains optional `bankAccounts: {id: uuid \| null, bankCode, accountDetails, showOnInvoice}[]` (0–20, array order = position). Absent → list unchanged; `[]` → all removed. Same transaction, same `expectedVersion` check, one `version` +1. Ids must be active accounts; `id: null` creates. Duplicate ids, and two entries with the same bank code and identical details, are refused. | One Save button, one optimistic version (SA-CP-08); no new procedures. Optional field keeps old clients compatible during rollout. |
| SA-CBA-05 | **Profile output.** `profile.bankAccounts: CompanyBankAccount[]` (active, ordered) on `companyProfile.get`, `save`, `removeLogo` and the logo PUT result (additive). Every existing field, including `bankDetails` and `showBankDetailsOnInvoice`, keeps its current schema, validation and required status. | Additive only (owner decision 2026-12-08). |
| SA-CBA-06 | **Readers without company-profile grants.** `payable.options` (payable:VIEW) and inventory `GET /receivable/options` (receivable:VIEW) add `bankAccounts: {id, bankCode, bankName, accountDetails}[]` (active, ordered, ≤ 20). Inventory gets them from master `GET receivable/reference` (additive). | Payable/Receivable users need the picker; VIEW on the consuming page is sufficient (Q-CBA-SA-04). |
| SA-CBA-07 | **Payment stores id + snapshot.** BANK_TRANSFER input: `bankAccountId: uuid` replaces `bankName` (`bankName` → `not_allowed`). Columns added: `bank_account_id UUID NULL`, `bank_account_details VARCHAR(1000) NULL`; `bank_name` keeps holding the bank snapshot = bank label, or for `OTHER` the first non-empty details line (≤ 100). Output adds `bankAccountId`, `bankAccountDetails` (null for legacy rows); `bankName` unchanged. Payable: FK to `partner.company_bank_account` (RESTRICT). Receivable: no FK (other service). | History never changes after account edits/deletes; legacy free-text rows stay readable. ADR-0061 already reserved `bankAccountId` as an additive input. |
| SA-CBA-08 | **Validation of the account.** It must be active, **or** equal the `bank_account_id` already stored on the same document's BANK_TRANSFER payment (then the stored snapshot is kept, not refreshed). Otherwise the snapshot is taken from the current account at every save. Legacy rows (`bank_account_id` NULL) must pick an account when re-saved. Payable: one PK read in the write transaction. Receivable: master `GET receivable/prepare?customerId=&bankAccountId=` returns `bankAccount` (incl. `active`) before the inventory transaction. A document has ≤ 1 BANK_TRANSFER payment (method unique), so ≤ 1 lookup. Approve/reject/revise/submit do not re-validate (snapshot used). | Mirrors the inactive-customer rule (SA-RC-09/10). Race with a concurrent delete is harmless (soft delete + snapshot). |
| SA-CBA-09 | **Owner decision 2026-12-08 — Company Profile Bank Details and printing unchanged.** `company_profile.bank_details`, `show_bank_details_on_invoice`, their API fields (`bankDetails`, `showBankDetailsOnInvoice`, required as today) and ADR-0066 `printContext.company.bankDetails` / `showBankDetailsOnInvoice` stay exactly as they are. No data copy between them and the list. The account list's only consumer is the Payable/Receivable BANK_TRANSFER Bank selection. The per-account `show_on_invoice` flag (owner request) is stored, edited and returned by `companyProfile.get` only; nothing prints or filters by it in this revision (Q-CBA-SA-01). | Owner decision; recorded as a decision, not an open question. |
| SA-CBA-10 | **Migrations** (expand only, rollback scripts): master `20261208090000_company_bank_account` (table, index, payable_payment columns + CHECK `NOT VALID` → `VALIDATE`); inventory `20261208100000_receivable_bank_account` (columns + CHECK). Down scripts under `prisma/rollback/`. No backfill. | Repository convention. |
| SA-CBA-11 | **Release:** master, inventory and frontend together (BANK_TRANSFER input is breaking). Master migration first, then inventory. Company Profile part is compatible on its own. | Monorepo single release (precedent SA-CP-18). |
| SA-CBA-12 | **Unchanged:** `printContext` (ADR-0066), Company Profile Bank Details, O/S Payable / O/S Receivable reports, Approve Center rows, notifications, Purchase/Sale, auth catalog (no new menu key or action), Nginx, Docker. Payable/Receivable `get`/`printDetail` return the payment snapshot fields additively. | Scope control. |

## Owner questions (defaults apply if not answered)

| ID | Question | Default |
|---|---|---|
| Q-CBA-SA-01 | The per-account "Show on invoice" flag has no consumer now (the Bank Details text stays the invoice source). Keep it? | Keep: stored, editable, returned by `companyProfile.get`; no print or picker effect until a later revision decides otherwise. |
| Q-CBA-SA-02 | Bank options list? (UI Q-CBA-03) | The prototype's seven: `BBL` Bangkok Bank, `KBANK` Kasikornbank, `SCB` Siam Commercial Bank, `KTB` Krungthai Bank, `BAY` Krungsri (Bank of Ayudhya), `TTB` TMBThanachart Bank, `UOB` UOB Thailand — plus `OTHER` Other bank (bank name written in details) for foreign/other banks. English names only. More codes (e.g. CIMBT, KKP, TISCO, LHB, ICBCT, GSB, BAAC, GHB) can be appended in a later release without a migration. |
| Q-CBA-SA-03 | Maximum accounts and details length? | 20 accounts; 1,000 characters per details. |
| Q-CBA-SA-04 | May every user with Payable VIEW / Receivable VIEW see the company account details in the picker? | Yes (the company's own receiving/paying accounts; already shared with partners). |
| Q-CBA-SA-05 | Is Account details required? | Optional, except required for `OTHER`. Same bank twice allowed when details differ. |
| Q-CBA-SA-06 | Legacy free-text Bank on existing Payable/Receivable drafts: when re-saved, must the user pick an account? | Yes; viewing/printing keeps the old text. No free-text fallback for new saves (no accounts → Bank Transfer cannot be saved; UI points to Company Profile). |
| Q-CBA-SA-07 | Same account list for the Payable and Receivable pickers? | Yes, all active accounts in both. |

## Revision 2 (owner 2026-12-10): free-text bank name

Owner chat 2026-12-10 "ให้ component Bank ใช้เป็น textfield ธรรมดาแทน"; follow-up answer: free-typed
bank name, no fixed list. Owner-directed; no new approval loop. See
[ADR-0067 amendment](../../../../adr/0067-company-bank-accounts.md#amendment-revision-2-owner-2026-12-10-free-text-bank-name).

| ID | Revision 2 change |
|---|---|
| SA-CBA-01 (amended) | Column `bank_name VARCHAR(100) NOT NULL DEFAULT ''` + CHECK `company_bank_account_name_check` (`btrim(bank_name) <> ''`). `bank_code` nullable, deprecated, not read or written (one release), then dropped. |
| SA-CBA-03 (**superseded**) | No bank list. `BANK_OPTIONS` removed; `companyProfile.options` has no `banks`. |
| SA-CBA-04 (amended) | Entry `{id, bankName, accountDetails?, showOnInvoice}`; `bankName` trimmed 1–100; `accountDetails` optional; duplicate = same name (case-insensitive) + identical details. No `unknown` / `OTHER` rules. |
| SA-CBA-06 (amended) | Picker option `{id, bankName, accountDetails}`. |
| SA-CBA-07 (amended) | Snapshot `bank_name` = the account's stored `bank_name`. |
| SA-CBA-10 (amended) | + master migration `20261210090000_company_bank_account_free_text` (additive, backfill, rollback script). Inventory: no migration. |
| Q-CBA-SA-02 / Q-CBA-SA-05 | Answered by the owner 2026-12-10: free-typed name; details optional for every account. |
