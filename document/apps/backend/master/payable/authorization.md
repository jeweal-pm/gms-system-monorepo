# Authorization: master / payable (SA revision 2, 2026-12-01, APPROVED)

Catalog leaf `payable` (ACCOUNT section) already exists with all nine actions (ADR-0020); no auth migration or catalog change. `MasterMenu` in `backend-api-master/src/master/authorization.ts` gains `"payable"`. Live per-request authorization, license and CSRF order as every master router (ADR-0031). `canApprove(principal, "payable")` = `payable:APPROVE` (ADR-0050 D3 helper; the later Approve multi-select changes only that helper).

| Operation | Grant | CSRF | Notes |
|---|---|---|---|
| `payable.list`, `options`, `nextNumber`, `outstanding` | `payable:VIEW` | — | |
| `payable.get` | `payable:VIEW`, or `canApprove` for a PENDING_APPROVAL, not-deleted payable | — | `viewOrApprover("payable")` + `readForViewer` (approver-only callers get PERMISSION_DENIED for any other status) |
| `payable.create` | `payable:ADD` | yes | |
| `payable.update` | `payable:EDIT` | yes | |
| `payable.delete` | `payable:DELETE` | yes | Soft delete |
| `payable.submit` | `payable:ADD` or `payable:EDIT` (`canSubmit`) | yes | |
| `payable.approve`, `reject`, `requestRevision` | `canApprove` | yes | The maker may approve their own payable if granted (ADR-0050 Q-AS-31) |
| `approval.summary` / `approval.pending {type: "payable"}` | `canApprove` | — | Existing Approve Center rules |
| `approvalSetting.update {type: "payable"}` | `approval-setup:EDIT` | yes | Existing |
| `POST /api/v1/payable/slips` | `payable:ADD` or `payable:EDIT` | yes (header) | Route middleware authorizes before buffering the body |
| `GET /api/v1/payable/slips/{fileId}` | `payable:VIEW`; or `canApprove` when the slip is linked to a PENDING_APPROVAL payable | — | Ready `payable.slip` file; an unlinked slip only by its uploader |

Notification recipients: holders of `payable:APPROVE` and `payable:VIEW` plus Super Admins (existing `auth.permission_holders` lookup); the creator for approved / rejected / revision events; the actor is never notified. The "All" tab shows `payable` events only to callers with `payable:VIEW`.

Not used: `payable:CANCEL`, `PRICE`, `PRINT`, `EXCEL`. Super Admin passes as everywhere.

Security notes: the client never supplies grand total, currency, rate, doc amounts, outstanding or purchase vendor — all are read or computed in the transaction. Purchase ids of another vendor are refused, so a user cannot pay or probe another vendor's documents; `payable.outstanding` is scoped to one vendor and needs `payable:VIEW` (it shows doc no, dates, currency, rate, totals and outstanding only). Bank names and notes are free text rendered as plain text and never logged.
