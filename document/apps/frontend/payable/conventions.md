# Conventions: payable (UI revision 2, approved)

- Feature ID / UI revision: `payable` / 2 (approved 2026-12-01). Source: [ui-spec](ui-spec.md); architecture guide [frontend architecture](../architecture.md).

## Paths and ownership

- Feature folder `frontend/src/features/payable/`: `components/PayablePage.tsx`, `components/payable-table.tsx`, `components/outstanding-payable-dialog.tsx`, `components/payment-methods-panel.tsx`, `components/slip-attachment.tsx`, `form.ts` (schema, totals, split status, validation), `api.ts` (typed adapter on the SA contract); a test beside each file.
- Routes `frontend/src/app/(app)/account/payable/page.tsx` and `[id]/page.tsx`, same layout as `purchase-order/purchase/`.
- Reuse, do not reinvent (C): `features/trade-document/document-form.tsx` (`DocumentForm` shell, header, Cancel/Save/Edit/Delete, dirty confirm, deleted banner), `approval-flow.tsx` (`useDocumentFlow`: status badge, Send to approve, Edit/Delete flags, ADR-0050 error mapping), `flow-status.ts`, `view-details.tsx`, `picker-ui.tsx` (`PickerDialog`, `PickerToolbar`, `PickerFrame`, `PickerFooter`, `PickerLoadMore`), `vendor-info-form.tsx` (vendor select + confirm on change), `document-photos.ts` (upload route pattern for the slip), `features/quotation/components/ui.tsx` (`Button`, `NumberInput`, `ReadonlyBox`, `SelectMenu`, `Toast`), `DocumentNote`, the `ItemPhotoBox` larger-view overlay for slip preview, decimal helpers in `features/quotation/lib/decimal.ts` and `format.ts`.
- `DocumentForm` is built around item lines. If Payable cannot use it as is, add an optional slot rather than copying the shell; that is a **shared file** (parent-serialized) and every existing document's tests must stay green.
- Shared files (parent-serialized): `features/home/navigation.ts` (`REAL_PAGE_HREFS.payable`), `features/trade-document/document-form.tsx` (only if a slot is needed), `features/trade-document/flow-status.ts` (`DocumentApprovalType` + `APPROVAL_DOCUMENTS.payable`), `features/approve-center/**` (registry entry, `ApprovalProc`, `documentClients`, payable preview variant), `features/approval-setup/model.ts` (only if the row needs anything beyond the registry), `features/purchase/**` (in-use message tests). `frontend/package.json`: no change.

## Components and state

- Client components; form state in react-hook-form + zod; server state only in TanStack Query via `masterTrpc` (C `features/purchase/api.ts` style). No server data in UI stores.
- Money is a decimal **string** end to end; every sum uses the decimal helpers, 2 dp, never JS floats. Converted (company currency) amounts come from the server; the client never converts with a rate.
- "Method follows the Grand Total" is a per-method `typed` flag in form state (not persisted). Payment methods are keyed by method (one each).
- Text in English; page name "Payable"; button "Outstanding Payable"; method names exactly as drawn; field "Bank" (not "From account"); header field "Currency".

## Delivery

TODO: [`document/task/todo/payable.md`](../../../task/todo/payable.md). SA contract: [master/payable](../../backend/master/payable/api-contract.md) + [ADR-0061](../../../adr/0061-payable-document.md) (SA revision 2). Tests: [testing](testing.md). Completion evidence under `document/task/done/`.
