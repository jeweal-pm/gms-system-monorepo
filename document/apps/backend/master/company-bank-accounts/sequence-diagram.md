# Sequences: company-bank-accounts (SA revision 1, pending-review)

Main user flow: `document/diagram/company-bank-accounts-flow.md` (ui-spec, if created). No gateway:
Nginx routes `/api/trpc/master` to api-master and `/api/inventory/*` to api-inventory.

## 1. Company Profile save with the bank account list

```mermaid
sequenceDiagram
  actor U as Owner (company-profile:EDIT)
  participant UI as Frontend Company Profile
  participant N as Nginx
  participant M as backend-api-master (companyProfile)
  participant DB as PostgreSQL partner

  UI->>N: companyProfile.get / options
  N->>M: tRPC (session, VIEW)
  M->>DB: company_profile id=1; company_bank_account active ORDER BY position, id
  M-->>UI: profile{..., bankDetails (unchanged), bankAccounts[]}, options{..., banks[]}
  U->>UI: add / edit / remove / reorder accounts, Save
  UI->>N: companyProfile.save {fields, expectedVersion, bankAccounts[]} + CSRF
  N->>M: tRPC (EDIT, CSRF)
  M->>M: Zod (strict, ≤ 20, plainText ≤ 1,000)
  M->>DB: BEGIN; SELECT company_profile FOR UPDATE; check version
  alt stale version
    M-->>UI: 409 CONFLICT (reload dialog)
  else valid
    M->>DB: SELECT active accounts (≤ 20)
    alt unknown id / code / duplicate / OTHER without details
      M->>DB: ROLLBACK
      M-->>UI: 400 VALIDATION_ERROR fieldErrors bankAccounts.N.*
    else ok
      M->>DB: UPDATE company_profile (fields, version+1)
      M->>DB: UPDATE omitted SET deleted_at/by; UPDATE changed rows; INSERT new rows (uuidV7)
      M->>DB: COMMIT
      M-->>UI: profile{..., version, bankAccounts[]}
    end
  end
  Note over M,DB: DB unavailable → 503 PARTNER_UNAVAILABLE (existing mapping)
```

## 2. Payable save with a bank account

```mermaid
sequenceDiagram
  actor U as User (payable:ADD/EDIT)
  participant UI as Frontend Payable
  participant N as Nginx
  participant M as backend-api-master (payable)
  participant DB as PostgreSQL partner

  UI->>N: payable.options {vendorId?}
  N->>M: tRPC (payable:VIEW)
  M->>DB: vendors, company currency, approval, numbering, active bank accounts (parallel)
  M-->>UI: {..., bankAccounts[]}
  U->>UI: BANK_TRANSFER: pick account, paid at, slip
  UI->>N: payable.create/update {payments:[{method: BANK_TRANSFER, bankAccountId, ...}]} + CSRF
  N->>M: tRPC
  M->>DB: BEGIN; existing locks (payable header, purchases)
  M->>DB: SELECT company_bank_account WHERE id = bankAccountId
  alt missing, or deleted and not the stored id of this payable
    M-->>UI: PAYABLE_REFERENCE_INVALID payments.N.bankAccountId invalid_reference
  else active
    M->>DB: INSERT payable_payment (bank_account_id, bank_name = label, bank_account_details = details)
  else deleted but stored id
    M->>DB: INSERT payable_payment keeping the stored snapshot
  end
  M->>DB: COMMIT
  M-->>UI: {id, version, ...}
```

## 3. Receivable save with a bank account (cross-service read)

```mermaid
sequenceDiagram
  actor U as User (receivable:ADD/EDIT)
  participant UI as Frontend Receivable
  participant N as Nginx
  participant I as backend-api-inventory (receivable)
  participant M as backend-api-master (internal, service token)
  participant PDB as PostgreSQL partner
  participant IDB as PostgreSQL inventory

  UI->>N: GET /receivable/options
  N->>I: REST (receivable:VIEW)
  I->>M: GET receivable/reference
  M->>PDB: customers, company currency, numbering, active bank accounts
  M-->>I: {..., bankAccounts[]}
  I-->>UI: {..., bankAccounts[]}
  UI->>N: POST/PUT /receivable {payments:[{BANK_TRANSFER, bankAccountId}]} + CSRF
  N->>I: REST
  I->>M: GET receivable/prepare?customerId&bankAccountId
  M->>PDB: customer; company currency; account by id (incl. deleted)
  M-->>I: {customer, companyCurrency, bankAccount{..., active} | null}
  alt master unavailable / timeout
    I-->>UI: 503 (existing master-unavailable mapping, nothing written)
  else account null, or inactive and not the stored id
    I-->>UI: RECEIVABLE_REFERENCE_INVALID payments.N.bankAccountId
  else ok
    I->>IDB: BEGIN; existing locks; INSERT receivable_payment (id + snapshot); COMMIT
    I-->>UI: {id, version, ...}
  end
```

Printing (`printContext.get`) and the Company Profile Bank Details text are not part of these flows
(owner decision 2026-12-08).
