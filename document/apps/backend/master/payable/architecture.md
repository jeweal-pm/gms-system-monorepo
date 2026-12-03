# Architecture: master / payable (SA revision 2, 2026-12-01, APPROVED)

## Placement

- Service `backend-api-master` (`api-master:3201`), schema `partner`; Nginx routes `/api/master/trpc` and `/api/v1/payable/slips` directly to it (no gateway).
- Module `src/payable/`: `payable.schemas.ts` (zod), `payable.amounts.ts` (rate, conversion and settle rule, decimal only), `payable.service.ts` (create / update / delete / submit / approve / reject / requestRevision, picker, list, get, options), `payable.errors.ts`, `payable-slip.public.controller.ts` (a `PhotoEndpoint` with module `payable-slip`, source `payable.slip`), router wiring on the master tRPC router (`approvalProcedures("payable", …)`, `viewOrApprover("payable")`). `main.ts` adds the slip route to the photo middleware chain (integration-owned file, serialized by the parent).
- Reused: `document-setup/document-numbering.ts` (`NumberedDocument` + `payable`), `trade-document/document-errors.ts`, `approval-setting/approval-flow.ts` + `readApprovalSetting` / `peekApprovalSetting`, `notification/*` (`recordNotification`, `approverRecipients`, `creatorRecipient`, `emitNotificationSignals`), `quotation/quotation-photo.*` (`createPhotoStore`, `uploadPhoto`, `streamPhoto`, limiter), `WRITE_TX`, ADR-0045 soft delete.
- Touched elsewhere in the same service: `approval-setting/approval-types.ts` (type `payable`), `approval/approval.registry.ts` + `approval.service.ts` (`payment` row shape, `purchaseDocNo` search, nullable `dueDate`), `approval/approval.schemas.ts` (`ApprovalRow.dueDate`), `notification/notification-types.ts`, `master/authorization.ts` (`MasterMenu`), `purchase/purchase.service.ts` (`purchaseUsedBy` = Load or payable; additive output fields), `document-setup` "used" count.

## Transaction boundaries

One `WRITE_TX` per mutation (timeout 4 s, maxWait 2 s). Lock order: `approval_setting` row `FOR SHARE` (create / update / submit) → numbering lock (create) → payable header (guarded `version` update) → purchase rows `FOR UPDATE` in id order (old ∪ new; drafts included). Approve / reject / requestRevision: payable header → purchase rows. Purchase writers: setting → their own purchase row → read-only probe of `payable_line`. Load to Stock (internal endpoint) locks purchase headers `FOR SHARE` in id order. Payable never locks `memo_stock`, `purchase_line` or `purchase_order_line`; no cycle. Notifications are recorded in the transaction and emitted after commit.

## State and counters

| Payable state | `payable_reserved_amount` | `paid_amount` |
|---|---|---|
| DRAFT, REJECTED, deleted | — | — |
| PENDING_APPROVAL, REVISION_REQUESTED | + line doc amounts | — |
| APPROVED (reviewed or auto) | — | + line doc amounts |

Transitions move amounts between these cells under the purchase locks; the CHECK `paid + reserved ≤ grand_total` is the final guard.

## Data ownership

Master is the only writer of `purchase` (including both counters) and of all payable tables. No other service reads these tables directly; the future O/S Payable report lives in master or reads through a master API.

## Capacity (4 GB RAM / 2 vCPU host)

| Item | Bound |
|---|---|
| Rows per save | ≤ 1 header + 50 lines + 4 payments; ≤ 50 purchase locks |
| Statements per save | ≈ 8 |
| Picker / list | keyset ≤ 50 rows + 1 count; picker uses `purchase_payable_open_idx` |
| Get | ≤ 4 bounded queries |
| Approve Center | capped count (100) + one page ≤ 50 on `payable_pending_idx` |
| Slip upload | existing limiter (3 uploads × ≤ 5 MB buffered, 6 downloads streamed) |
| Pool | existing master pool; no new connections, cache, worker or container |
| Storage | ≈ slips × size; measure (M-PA-01) |

## Infra / devops

- Infra (handoff via parent, BE-PA-008): add `location ^~ /api/v1/payable/slips { client_max_body_size 5m; proxy_pass api-master; … }` to the dev and production Nginx configs, same block as `/api/v1/purchase/photos`. Writable path unchanged (existing master storage root, new prefix `files/payable-slip/`). No new container, network, volume, secret or egress.
- Devops: no new image, variable or check. The migration ships with the normal master release.
