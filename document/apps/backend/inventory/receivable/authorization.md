# Authorization: inventory / receivable (SA revision 1, 2026-12-02, pending-review)

Live grants from `auth.current_authorization` (existing inventory session middleware, ADR-0052); every route checks its grant on the server. Catalog leaf `receivable` already exists (Account group, nine actions) — **no auth migration**. Inventory `Menu` type gains `receivable`. Super Admin passes every check (existing `hasGrant`).

| Action | Routes |
|---|---|
| `receivable:VIEW` | `GET /receivable/options`, `/next-number`, `/outstanding`, `/receivable`, `/receivable/{id}`, `GET /receivable/slips/{id}` (linked to a receivable, or own unlinked upload); notification `scope=all` includes `receivable` |
| `receivable:ADD` | `POST /receivable`; `POST /receivable/slips`; `POST /{id}/submit` |
| `receivable:EDIT` | `PUT /receivable/{id}`; `POST /receivable/slips`; `POST /{id}/submit` |
| `receivable:DELETE` | `POST /{id}/delete` |
| `receivable:APPROVE` (`canApprove` = APPROVE + VIEW, as Sale) | `POST /{id}/approve`, `/request-revision`, `/reject`; `/approval/summary` and `/approval/pending?type=receivable`; read-only `GET /receivable/{id}` and its slip **only while PENDING_APPROVAL**; recipient of `approval.pending` |
| `approval-setup:EDIT` | `PUT /approval-settings/receivable` (existing route) |
| not used | CANCEL, PRICE, PRINT, EXCEL |

Rules:

- Mutations require the platform CSRF check (trusted `Origin` / `Sec-Fetch-Site: same-origin`) and the session cookie; JSON body ≤ 256 KiB; slip multipart ≤ 5 MiB + overhead (`bodyLimit`) and Nginx 6 MiB.
- The Outstanding picker needs only `receivable:VIEW`; it returns Sale numbers, dates and amounts of the chosen customer — no Sale lines, items or prices. Opening the Sale page from a link still requires `sale:VIEW` (Sale routes unchanged).
- An unlinked slip is readable only by its uploader; a linked slip by VIEW holders, or by approvers while the receivable is pending; anything else → `404` (never reveals existence).
- Notifications: approvers = `approvers("receivable")` (holders of `receivable:APPROVE` + `VIEW`, active, ≤ 200); creator for review outcomes. SSE payloads carry ids only.
- The master internal routes use the existing inventory → master service token (`INVENTORY_MASTER_SERVICE_TOKEN`), are not routed by Nginx and return only customer id / code / name / active, company currency and numbering configuration.
- Sale `SALE_IN_USE {usedBy}` exposes the receivable doc no to a Sale editor without `receivable:VIEW`; accepted (same as `PURCHASE_IN_USE` for Payable: a document number only).
