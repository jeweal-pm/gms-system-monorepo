# API contract: payable (SA revision 2, 2026-12-01, APPROVED)

Typed tRPC router `payable` on the master router (`/api/master/trpc`, same-origin proxy → Nginx → `api-master:3201`) plus one binary route for slips. Consumer: [task/todo/payable.md](../../../../task/todo/payable.md) FE-PA items (mapping in the BE section). Decisions: [decisions.md](decisions.md). Money travels as strings with ≤ 2 decimals (`^\d{1,16}(\.\d{1,2})?$`); rates as strings with ≤ 6 decimals. Decimal Setup affects display only (ADR-0040). All payable amounts are in the **company currency** unless the name ends in `Doc` (purchase currency).

## Types

```ts
type Money = string;                                   // "40800.00"
type Rate = string;                                    // "35.250000" — company units per 1 purchase-currency unit
type PaymentMethod = "BANK_TRANSFER" | "CASH" | "CARD" | "OTHER";
type PayableStatus = "DRAFT" | "PENDING_APPROVAL" | "REVISION_REQUESTED" | "APPROVED" | "REJECTED";

type PayableLineInput = {
  purchaseId: string;                                  // uuid, distinct within the payable
  paidAmount: Money;                                   // company currency, > 0, ≤ outstanding (company)
  remark: string;                                      // ≤ 250, "" allowed
};
type PayablePaymentInput =                             // ≤ 4, each method at most once
  | { method: "BANK_TRANSFER"; amount: Money; bankName: string /* trimmed 1..100 */; paidAt: string /* ISO date-time with offset */; slipFileId: string | null }
  | { method: "CASH"; amount: Money }
  | { method: "CARD"; amount: Money; note: string /* ≤ 200, "" allowed */ }
  | { method: "OTHER"; amount: Money; note: string /* trimmed 1..200, "Describe" */ };
type PayableInput = {
  docDate: string;                                     // YYYY-MM-DD
  vendorId: string;
  ref: string;                                         // ≤ 100
  documentNote: string;                                // ≤ 500 (UI 250)
  lines: PayableLineInput[];                           // 1..50
  payments: PayablePaymentInput[];                     // 1..4, Σ amount = Σ lines.paidAmount
};                                                     // no currency input: the server stores the company currency

type PayableLine = PayableLineInput & {
  id: string; position: number;
  paidAmountDoc: Money;                                // purchase currency (server-computed)
  purchase: { id: string; docNo: string; docDate: string; dueDate: string;
              currency: string; rate: Rate;            // stored line rate (1 for the company currency)
              grandTotalDoc: Money;
              outstandingNow: Money };                 // company currency: what this line may be raised to on edit
};
type PayablePayment = {
  id: string; position: number; method: PaymentMethod; amount: Money;
  bankName: string | null; paidAt: string | null; note: string;
  slip: { fileId: string; contentType: "image/jpeg" | "image/png"; sizeBytes: number; url: string } | null;
};
type Flow = {                                          // ADR-0050 shared block (approval-flow.ts)
  status: PayableStatus; autoApproved: boolean; revisionCount: 0 | 1;
  canEdit: boolean; canDelete: boolean; canSubmit: boolean;
  usedBy: null;                                        // a payable is never "used"
  review: { action: "REVISE" | "REJECT"; note: string; at: string; byName: string | null } | null;
};
type Payable = Omit<PayableInput, "lines" | "payments"> & {
  id: string; docNo: string; version: number; currency: string; // company currency stored at create
  vendor: { id: string; code: string; name: string };
  grandTotal: Money; lineCount: number;
  flow: Flow;
  lines: PayableLine[]; payments: PayablePayment[];
  submittedAt: string | null; submittedByName: string | null; approvedAt: string | null;
  createdAt: string; createdBy: string; updatedAt: string; updatedBy: string;
  deletedAt: string | null; deletedBy: string | null;
};
```

## Procedures

| Procedure | Kind | Permission | Input | Output |
|---|---|---|---|---|
| `payable.list` | query | payable VIEW | `{q?, vendorId?, from?, to?, deleted?: boolean, cursor?, limit? ≤ 50}` | `{items: {id, docNo, docDate, vendorName, currency, grandTotal, lineCount, status, reviewAction, reviewNote, updatedAt, deletedAt}[], nextCursor, total}` |
| `payable.get` | query | payable VIEW, or `canApprove` for a PENDING_APPROVAL payable (`viewOrApprover`) | `{id}` | `Payable` |
| `payable.nextNumber` | query | payable VIEW | `{docDate}` | `{docNo}` (preview; Document Setup key `payable`) |
| `payable.options` | query | payable VIEW | `{vendorId?}` | `{vendors: {id, code, name}[] (≤ 1,000 active), companyCurrency, requireApproval, numbering: {configured}}` |
| `payable.outstanding` | query | payable VIEW | see [Outstanding picker](#outstanding-picker) | `{items, nextCursor, total}` |
| `payable.create` | mutation | payable ADD + CSRF | `PayableInput` | `{id, docNo, version, status, grandTotal}` |
| `payable.update` | mutation | payable EDIT + CSRF | `{id, expectedVersion} & PayableInput` | `{id, version, status, grandTotal}` |
| `payable.delete` | mutation | payable DELETE + CSRF | `{id, expectedVersion}` | `{ok: true}` |
| `payable.submit` | mutation | payable ADD or EDIT + CSRF | `{id, expectedVersion}` | `{id, version, status: "PENDING_APPROVAL", submittedAt}` |
| `payable.approve` | mutation | `canApprove` (`payable:APPROVE`) + CSRF | `{id, expectedVersion}` | `{id, version, status: "APPROVED"}` |
| `payable.reject` | mutation | `canApprove` + CSRF | `{id, expectedVersion, reason /* trimmed 1..500 */}` | `{id, version, status: "REJECTED"}` |
| `payable.requestRevision` | mutation | `canApprove` + CSRF | `{id, expectedVersion, note /* trimmed 1..500 */}` | `{id, version, status: "REVISION_REQUESTED"}` |

`status` returned by create / update: `DRAFT` (approval ON), `APPROVED` (approval OFF, `autoApproved`), or `REVISION_REQUESTED` (update of a sent-back payable).

### Status machine

```
approval ON:  create ─► DRAFT ─submit─► PENDING_APPROVAL ─approve─► APPROVED (read-only)
                (edit/delete)               │ (locked)   ─reject──► REJECTED (final)
              REVISION_REQUESTED ◄─requestRevision (once)
                (edit/delete; submit ─► PENDING_APPROVAL; then approve or reject only)
approval OFF: create / update of a DRAFT ─► APPROVED (autoApproved; always editable / deletable)
```

Reservation (purchase counters, purchase currency): DRAFT, REJECTED, deleted → none; PENDING_APPROVAL, REVISION_REQUESTED → `payable_reserved_amount`; APPROVED → `paid_amount`. Submit (from DRAFT) reserves, re-checked under lock; approve re-checks and moves reserved → paid; reject / delete release; an edit re-applies what the current status holds.

### Input rules (strict zod; the server re-checks everything)

- Unknown keys refused (`.strict()`); `payments` is a union discriminated on `method`; a field of another method → `payments.N.<field>` / `not_allowed`.
- `lines`: 1–50 (`lines` / `required` when empty, `too_many`); `purchaseId` distinct (`lines.N.purchaseId` / `duplicate`); `paidAmount > 0` (`lines.N.paidAmount` / `required`).
- `payments`: 1–4; method distinct (`payments.N.method` / `duplicate`); `amount > 0` (`payments.N.amount` / `required`); BANK_TRANSFER `bankName` and `paidAt` required (`required`, `too_long`); OTHER `note` required.
- Balance: `Σ payments.amount` vs `Σ lines.paidAmount` at 2 dp → `{path: "payments", code: "short" | "over", params: {difference: Money}}` (absolute value). UI text: "Payment methods are {difference} short of / {difference} over the Grand Total."
- `from`/`to`: `YYYY-MM-DD`, `from ≤ to` (`to` / `before_from`), ≤ 366 days (`range_too_long`). `q` ≤ 100, trimmed, LIKE-escaped.
- Server (in the transaction, under the purchase locks): vendor active (or the stored one); slip a ready `payable.slip` file not linked to another payment; each purchase APPROVED, not deleted, same vendor, rate usable; amounts per the conversion rules below.

### Conversion and settle rule (per line, server)

```
rate         = 1 if purchase.currency = payable.currency else purchase.exchange_rate   // NULL → rate_missing
availDoc     = grand_total − paid_amount − payable_reserved_amount (+ this payable's own holding when it reserves/paid)
availCompany = round_half_up(availDoc × rate, 2)
paidAmount   > availCompany                    → PAYABLE_EXCEEDS_OUTSTANDING {outstanding: availCompany}
paidAmount   = availCompany                    → paidAmountDoc = availDoc            (exact settle)
otherwise    paidAmountDoc = round_half_up(paidAmount ÷ rate, 2); 0 → VALIDATION_ERROR too_small; > availDoc → _EXCEEDS_OUTSTANDING
```

Drafts run this check against the current outstanding (they hold nothing); submit re-runs it under lock and reserves.

## Outstanding picker

```ts
type PayableOutstandingInput = {
  vendorId: string;
  q?: string;                                          // purchase doc no or ref
  from?: string; to?: string;                          // Purchase Doc Date
  sort?: "docDate" | "dueDate" | "docNo" | "grandTotal" | "outstanding"; dir?: "asc" | "desc"; // default docDate desc
  payableId?: string | null;                           // edit: add back this payable's own holding (REVISION_REQUESTED / auto-approved)
  cursor?: string | null; limit?: number;              // ≤ 50, default 50
};
type PayableOutstandingRow = {
  purchaseId: string; docNo: string; docDate: string; dueDate: string; ref: string;
  currency: string; rate: Rate;                        // purchase currency and line rate
  grandTotalDoc: Money; outstandingDoc: Money;         // purchase currency
  grandTotal: Money; outstanding: Money;               // company currency (round_half_up(doc × rate, 2)); Paid cap
};
```

- Base set: SA-PA-04 via `purchase_payable_open_idx` (vendor only; any currency), foreign purchases without a rate excluded; with `payableId`, also the purchases on that payable. Amount sorts use the company-currency value. Order by sort key then `id`; keyset cursor base64url JSON `{s, v, i, k: 2}` strictly decoded (`VALIDATION_ERROR cursor` / `invalid`). `total` = one `count(*)` with the same filters.
- Paid is not prefilled: the UI adds picked rows with Paid 0.00 and the user types it (> 0, ≤ `outstanding`). The frontend hides rows already on the form.

## Approve Center (`approval.*`, existing router)

- `approval.summary` / `approval.pending {type: "payable", …}` include payables for callers with `payable:APPROVE` while the `payable` setting is ON. `ApprovalRow` for payable: `party` = vendor, `currency` = company currency, `grandTotal`, `lineCount`, `dueDate: null`, `totalPcs: 0`, `totalWeightCt: "0.000"`, `stoneNames: []`, `moreStoneCount: 0`. Sort `qty` orders by line count. Search `q` matches doc no, vendor name, ref and the purchase doc nos on the lines.
- **Shared type change:** `ApprovalRow.dueDate: string | null` (null only for payable; other types unchanged).
- The Approve Center opens `payable.get` read-only and acts with `payable.approve / reject / requestRevision`.
- `approvalSetting.list` returns a 9th item `payable`; `approvalSetting.update {type: "payable"}` works as for other types (turning OFF refused while pending / revision payables exist: `APPROVAL_SETTING_HAS_WAITING`).
- Notifications: `documentType: "payable"` for `approval.pending`, `document.approved`, `document.rejected`, `document.revision_requested`; summary `{partyName: vendor, amount: grandTotal, currency}`.

## Slip binary route

| Route | Permission | Request | Response |
|---|---|---|---|
| `POST /api/v1/payable/slips` | payable ADD or EDIT + CSRF header | raw body, `Content-Type: image/jpeg\|image/png`, 1 B…5 MB | `201 {fileId}` |
| `GET /api/v1/payable/slips/{fileId}` | payable VIEW; or `canApprove` when linked to a PENDING_APPROVAL payable | — | the image, `Cache-Control: private, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Content-Disposition: inline`, `Content-Security-Policy: default-src 'none'; sandbox` |

Errors: `PAYABLE_SLIP_INVALID` 400 (type, size, signature), 413 over 5 MB, `PAYABLE_NOT_FOUND` 404 for an unknown / unreadable slip, 503 `PARTNER_UNAVAILABLE` + `retry-after: 1` when the shared limiter is full, plus auth codes. Same handlers as line photos with the `payable-slip` endpoint.

## Errors (`error.data.domainCode`, HTTP)

`VALIDATION_ERROR` 400, `PAYABLE_NOT_FOUND` 404, `PAYABLE_CHANGED` 409, `PAYABLE_DELETED` 409, `PAYABLE_STATUS_INVALID` 409, `PAYABLE_APPROVAL_OFF` 409, `PAYABLE_REVISE_LIMIT` 409, `PAYABLE_EXCEEDS_OUTSTANDING` 409 (`lines.N.paidAmount` / `exceeds_outstanding`, `params.outstanding`), `PAYABLE_REFERENCE_INVALID` 422, `PAYABLE_SLIP_INVALID` 400, `PARTNER_UNAVAILABLE` 503, `UNAUTHENTICATED` 401, `PERMISSION_DENIED` / `CSRF_INVALID` / `LICENSE_REQUIRED` 403, `AUTHORIZATION_UNAVAILABLE` 503. Full table: [error-handling](error-handling.md).

## Dependent changes (same approval)

### Purchase (additive + guard)

- `Purchase` (get) and `purchase.list` items gain `paidAmount`, `payableReservedAmount`, `outstandingAmount` (purchase currency).
- Auto-approved `purchase.update` / `purchase.delete` of a purchase referenced by a live, non-rejected payable line (drafts included) → existing `PURCHASE_IN_USE` (409) with `details.usedBy = <payable doc no>`.

### Approval types (additive)

- Type key `payable` in `approvalSetting.*`, `approval.*`, notifications. Frontend lists (Approval Setup rows, Approve Center menu, notification labels) gain Payable — FE items by ui-spec.

## Compatibility

New router and route only; Purchase output fields and the approval type list are additive; `ApprovalRow.dueDate` widens to nullable. No auth / catalog change. No existing contract is removed. Future additive inputs: `bankAccountId` on BANK_TRANSFER, `rate` on a line.
