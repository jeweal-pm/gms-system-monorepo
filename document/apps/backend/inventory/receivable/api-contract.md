# API contract: receivable (SA revision 1, 2026-12-02, pending-review)

REST on `backend-api-inventory`, public base `/api/inventory/v1` (browser → same-origin → Nginx `^~ /api/inventory/` → `backend-api-inventory:3301`; no gateway). Consumer: [task/todo/receivable.md](../../../../task/todo/receivable.md) FE-RC items (mapping in the Backend section). Decisions: [decisions.md](decisions.md). Baseline: [Payable api-contract](../../master/payable/api-contract.md) — types, rules and the settle rule are the same with Purchase → Sale, vendor → customer, paid → received.

Money travels as strings with ≤ 2 decimals (`^\d{1,16}(\.\d{1,2})?$`); rates as strings with ≤ 6 decimals. All amounts are in the **company currency** unless the name ends in `Doc` (sale currency). Every response is `Cache-Control: no-store`. Mutations pass the platform session + CSRF (Origin / `Sec-Fetch-Site`) middleware; JSON bodies ≤ 256 KiB.

## Types

```ts
type Money = string;
type Rate = string;                                    // company units per 1 sale-currency unit
type PaymentMethod = "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER";
type ReceivableStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";

type ReceivableLineInput = {
  saleId: string;                                      // uuid, distinct within the receivable
  receivedAmount: Money;                               // company currency, > 0, ≤ outstanding (company)
  remark: string;                                      // ≤ 250, "" allowed
};
type ReceivablePaymentInput =                          // 1..4, each method at most once
  | { method: "BANK_TRANSFER"; amount: Money; bankName: string /* trimmed 1..100: bank that received */; paidAt: string /* ISO date-time with offset */; slipFileId: string | null }
  | { method: "CASH"; amount: Money }
  | { method: "CARD"; amount: Money; note: string /* ≤ 200 */ }
  | { method: "OTHER"; amount: Money; note: string /* trimmed 1..200, "Describe" */ };
type ReceivableInput = {
  docDate: string;                                     // YYYY-MM-DD
  customerId: string;
  ref: string;                                         // ≤ 100
  documentNote: string;                                // ≤ 500 (UI 250)
  lines: ReceivableLineInput[];                        // 1..50
  payments: ReceivablePaymentInput[];                  // Σ amount = Σ lines.receivedAmount
};                                                     // no currency input: the server stores the company currency

type ReceivableLine = ReceivableLineInput & {
  id: string; position: number;
  receivedAmountDoc: Money;                            // sale currency (server-computed)
  sale: { id: string; docNo: string; docDate: string; dueDate: string;
          currency: string; rate: Rate; grandTotalDoc: Money;
          outstandingNow: Money };                     // company currency: what this line may be raised to on edit
};
type ReceivablePayment = {
  id: string; position: number; method: PaymentMethod; amount: Money;
  bankName: string | null; paidAt: string | null; note: string;
  slip: { fileId: string; contentType: "image/jpeg" | "image/png"; sizeBytes: number; url: string } | null; // url = /api/inventory/v1/receivable/slips/{fileId}
};
type Flow = {                                          // same shape as Sale / Payable
  status: ReceivableStatus; autoApproved: boolean; revisionCount: 0 | 1;
  canEdit: boolean; canDelete: boolean; canSubmit: boolean; canRestore: false;
  usedBy: null;                                        // a receivable is never "used"
  review: { action: "REVISE" | "REJECT"; note: string; at: string; byName: string | null } | null;
};
type Receivable = Omit<ReceivableInput, "lines" | "payments"> & {
  id: string; docNo: string; version: number; currency: string;
  customer: { id: string; code: string; name: string };
  grandTotal: Money; lineCount: number; flow: Flow;
  lines: ReceivableLine[]; payments: ReceivablePayment[];
  submittedAt: string | null; submittedByName: string | null; approvedAt: string | null;
  createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
  deletedAt: string | null; deletedBy: string | null;
};
```

## Endpoints

Static paths are registered before `/receivable/:id`; a non-uuid `:id` → `404 RECEIVABLE_NOT_FOUND`.

| Method + path | Permission | Request | Response |
|---|---|---|---|
| `GET /receivable/options` | receivable VIEW | query `customerId?` (keep an inactive stored customer) | `{customers: {id, code, name, active}[], companyCurrency, requireApproval, numbering: {configured}}` |
| `GET /receivable/next-number` | VIEW | query `docDate` | `{docNo}` (preview, key `receivable`) |
| `GET /receivable/outstanding` | VIEW | see [picker](#outstanding-picker) | `{items, nextCursor, total}` |
| `GET /receivable` | VIEW | query `q? ≤ 100, customerId?, status?, from?, to?, deleted? ("true"\|"false"), cursor?, limit? ≤ 50` | `{items: {id, docNo, docDate, customerName, currency, grandTotal, lineCount, status, reviewAction, reviewNote, updatedAt, deletedAt}[], nextCursor, total}` |
| `GET /receivable/{id}` | VIEW, or `canApprove` for PENDING_APPROVAL | — | `Receivable` |
| `POST /receivable` | ADD | `ReceivableInput` | `201 {id, docNo, version, status, grandTotal}` |
| `PUT /receivable/{id}` | EDIT | `{expectedVersion} & ReceivableInput` | `{id, version, status, grandTotal}` |
| `POST /receivable/{id}/submit` | ADD or EDIT | `{expectedVersion}` | `{id, version, status: "PENDING_APPROVAL", submittedAt}` |
| `POST /receivable/{id}/approve` | APPROVE (+ VIEW) | `{expectedVersion}` | `{id, version, status: "APPROVED"}` |
| `POST /receivable/{id}/request-revision` | APPROVE | `{expectedVersion, note /* trimmed 1..500 */}` | `{id, version, status: "REVISION_REQUESTED"}` |
| `POST /receivable/{id}/reject` | APPROVE | `{expectedVersion, reason /* trimmed 1..500 */}` | `{id, version, status: "REJECTED"}` |
| `POST /receivable/{id}/delete` | DELETE | `{expectedVersion}` | `{id, version, status}` |
| `POST /receivable/slips` | ADD or EDIT | `multipart/form-data`, field `file`, JPEG/PNG 1 B…5 MiB | `201 {id}` |
| `GET /receivable/slips/{id}` | VIEW, or `canApprove` when linked to a PENDING_APPROVAL receivable; unlinked → uploader only | — | image stream, `Content-Type`, `Content-Length`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `no-store` |

There is **no** `/restore` route (SQ-RC-10). `status` from create / update: `DRAFT` (ON), `APPROVED` (OFF, `autoApproved`), or `REVISION_REQUESTED`.

### Status machine and reservation

Identical to [Payable](../../master/payable/api-contract.md#status-machine). Sale counters (sale currency): DRAFT, REJECTED, deleted → none; PENDING_APPROVAL, REVISION_REQUESTED → `receivable_reserved_amount`; APPROVED → `received_amount`.

### Input rules (strict zod; the server re-checks everything)

As Payable with field names `saleId` / `receivedAmount` (`lines.N.saleId` / `duplicate`, `lines.N.receivedAmount` / `required` | `too_small`), payments rules unchanged, balance `{path: "payments", code: "short" | "over", params: {difference}}`. Server, inside the transaction under the sale locks: customer from master `prepare` (exists, active or the stored one), slip a ready `receivable.slip` uploaded by the caller and not linked to another payment (else `400 RECEIVABLE_SLIP_INVALID`, `payments.N.slipFileId`), each Sale per SA-RC-04 (codes `not_found`, `not_approved`, `deleted`, `other_customer`, `sync_pending`, `rate_missing`) and the amounts per the conversion rule.

### Conversion and settle rule

As Payable: `rate = 1` if sale currency = receivable currency else `sale.exchange_rate`; `availDoc = grand_total − received_amount − receivable_reserved_amount (+ own holding)`; `availCompany = round_half_up(availDoc × rate, 2)`; `receivedAmount = availCompany` → `receivedAmountDoc = availDoc`; else `round_half_up(receivedAmount ÷ rate, 2)`, > 0 and ≤ `availDoc`.

## Outstanding picker

```ts
type ReceivableOutstandingQuery = {
  customerId: string;
  q?: string;                                          // sale doc no or ref, ≤ 100
  from?: string; to?: string;                          // Sale Doc Date, ≤ 366 days
  sort?: "docDate" | "dueDate" | "docNo" | "grandTotal" | "outstanding"; dir?: "asc" | "desc";
  receivableId?: string;                               // edit: add back this receivable's own holding
  cursor?: string; limit?: number;                     // ≤ 50, default 50
};
type ReceivableOutstandingRow = {
  saleId: string; docNo: string; docDate: string; dueDate: string; ref: string;
  currency: string; rate: Rate;
  grandTotalDoc: Money; outstandingDoc: Money;         // sale currency
  grandTotal: Money; outstanding: Money;               // company currency; Received cap
};
```

Base set SA-RC-04 on `sale_receivable_open_idx` and `sync_state = 'IDLE'`; with `receivableId`, also the Sales already on that receivable. Cursor base64url JSON `{s, v, i, k: 2}`, strictly decoded (`VALIDATION_ERROR cursor` / `invalid`). `total` = one count with the same filters.

## Approve Center, Approval Setup, notifications (inventory endpoints, existing)

- `GET /approval-settings` lists `receivable` (6 inventory items); `PUT /approval-settings/receivable` (approval-setup EDIT) as the others; OFF refused while pending / revision receivables exist (`APPROVAL_SETTING_HAS_WAITING`).
- `GET /approval/summary` items add `{type: "receivable", count}` for approvers while ON.
- `GET /approval/pending?type=receivable&q&sort&dir&cursor&limit` → `{items: {id, docNo, version, docDate, partyName, submittedAt, submittedByName, totalPcs: 0, totalWeightCt: "0.000", value, currency, revisionCount, lineCount, dueDate: null}[], nextCursor}` (`lineCount` and `dueDate: null` are receivable-only additions, as the Payable payment row shape); `qty` sorts by line count; `q` matches doc no, customer name, ref and sale doc nos.
- Notifications: `documentType: "receivable"` for `approval.pending`, `document.approved`, `document.rejected`, `document.revision_requested`; summary `{partyName: customer, amount: grandTotal, currency}`; existing inventory feed and SSE stream (ids only).

## Sale contract changes (additive)

- `GET /sale/{id}` and `GET /sale` items: `receivedAmount`, `receivableReservedAmount`, `outstandingAmount` (sale currency).
- `GET /sale/{id}` `flow.usedBy`: receivable doc no or null; `canEdit` / `canDelete` false when set.
- `PUT /sale/{id}` and `POST /sale/{id}/delete` of an auto-approved Sale referenced by a live non-rejected receivable → `409 SALE_IN_USE {usedBy: "REGMS2609001"}` (the existing master-refusal variant keeps `{stockIds}`).

## Master internal API (inventory → master, service token)

| Route | Response |
|---|---|
| `GET /internal/v1/inventory/receivable/reference?includeCustomerId=` | `{customers: {id, code, name, active}[], companyCurrency: string \| null, numbering: {configured: boolean}}` |
| `GET /internal/v1/inventory/receivable/prepare?customerId=` | `{customer: {id, code, name, active} \| null, companyCurrency: string \| null}` |
| `POST /internal/v1/inventory/document-numbering/resolve` | existing; `transactionKey` allow-list gains `receivable` |

## Compatibility

All changes are additive: new routes, new optional Sale output fields, a new `SALE_IN_USE` detail variant, one more approval type / notification document type. Existing clients ignore unknown fields; the frontend Approval Setup / Approve Center registries need the `receivable` entry (FE items).

## Revision note: pending-row `version` (INV-20261120-001 F1)

Additive field approved by the owner 2026-12-16: each `GET /approval/pending` item carries the document's `version` (optimistic lock, as master's pending rows). The Approve Center sends it as `expectedVersion` on approve / reject / request-revision, so a document changed after the list was read returns `409 VERSION_CONFLICT` instead of being acted on unseen.
