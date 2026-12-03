# Conventions: receivable (UI revision 1, approved 2026-12-02)

- Feature ID / UI revision: `receivable` / 1. Source: [ui-spec](ui-spec.md); baseline [payable conventions](../payable/conventions.md); architecture [frontend architecture](../architecture.md).

## Paths and ownership

- **Shared settlement module (new, FE-RC-002)** `frontend/src/features/settlement/**`, extracted from `features/payable/**`:
  - `form.ts` — domain-neutral math and rules: row balance, table totals, Grand Total, follow/typed, `effectivePayments`, `splitStatus`, `splitText`, Fill / Add {d} / Use the Grand Total, `unusedMethods`, add/remove method, validation of lines and payments, error-count toast, `originalCurrencyText`, `rateText`, `overdueDays`, `bangkokNow`, paid-at ISO helpers, `fileSizeText`, `bankLine`, limits. Texts that name the domain ("Paid"/"Received", "vendor"/"customer", "Purchase"/"Sale", "Payable"/"Receivable") come from a **labels object** (`SettlementLabels`).
  - `components/settlement-table.tsx` (from `payable-table.tsx`), `components/payment-methods-panel.tsx`, `components/outstanding-documents-dialog.tsx` (from `outstanding-payable-dialog.tsx`), `components/slip-attachment.tsx`, `components/money-input.tsx`.
  - Data enters through an **adapter** prop/context: `useOutstanding(input)`, `uploadSlip(file)`, `slipUrl(fileId)`, `documentHref(id)` — so the components do not import `masterTrpc` or `inventory-client`.
- `features/payable/**` keeps its page, `api.ts`, `types.ts`, `contract.ts` and re-exports the moved symbols from `form.ts` so existing imports and tests keep working; it passes `PAYABLE_LABELS` and a master adapter.
- `features/receivable/**`: `components/ReceivablePage.tsx`, `form.ts` (`RECEIVABLE_LABELS`, `toReceivableInput`, `fromReceivable`, href), `api.ts` (inventory REST adapter + hooks, like `features/sale/api.ts`), `types.ts` (zod response schemas of the SA contract, like `features/sale/types.ts`).
- Routes `frontend/src/app/(app)/account/receivable/page.tsx` and `[id]/page.tsx`.
- Shared files (parent-serialized): `features/home/navigation.ts`, `features/trade-document/flow-status.ts`, `features/load-to-stock/types.ts` (`INVENTORY_APPROVAL_TYPES`), `features/approve-center/**` (menu, `ApprovalProc`, `documentClients.receivable`, `MasterApprovalType` exclusion, settlement preview), `features/notifications/api.ts`, `features/sale/**` (in-use message tests only), `features/payable/**` (refactor only, FE-RC-002). `frontend/package.json`: no change.

## Components and state

- Client components; react-hook-form + zod; server state only in TanStack Query under `INVENTORY_QUERY_KEY` (C `features/inventory/query-keys.ts`), calls through `inventoryRequest` (C `lib/inventory-client.ts`). No server data in UI stores.
- Money is a decimal **string** end to end; decimal helpers, 2 dp, no floats; converted amounts come from the server only.
- Text in English; page "Receivable"; button "Outstanding Receivable"; column "Received" (Q-RC-12); field "Customer", "Bank", "Currency".

## Delivery

TODO: [`document/task/todo/receivable.md`](../../../task/todo/receivable.md). SA: `document/apps/backend/inventory/receivable/` + new ADR. Tests: [testing](testing.md).
