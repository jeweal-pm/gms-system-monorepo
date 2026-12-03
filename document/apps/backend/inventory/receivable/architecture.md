# Architecture: inventory / receivable (SA revision 1, 2026-12-02, pending-review)

Decisions: [decisions.md](decisions.md); ADR: [ADR-0062](../../../../adr/0062-receivable-document.md). Baseline: [Payable architecture](../../master/payable/architecture.md).

## Placement

- Service `backend-api-inventory` (Hono, `backend-api-inventory:3301`), schema `inventory`. Nginx routes `/api/inventory/` (JSON ≤ 256 KiB) and, new, `/api/inventory/v1/receivable/slips` (≤ 6 MiB) directly to it. No gateway.
- Module `src/modules/receivable/`:
  - `schemas.ts` — strict zod (input, list / picker / pending queries, version / review bodies), balance rule.
  - `amounts.ts` — rate, conversion, exact-settle rule (`Decimal`), same logic as `backend-api-master/src/payable/payable.amounts.ts` (copied; no cross-service import).
  - `repository.ts` — numbering (`nextRunningNo` with advisory key `inventory.receivable.numbering:<id|plain>`, `formatDocNo`), `explainMiss`, sale lock + counter `UPDATE … FROM (VALUES …)`, `saleReceivableUsedBy`.
  - `read.ts` — list, get, picker, `approvalSummary`, `approvalPending`, `flowOf`.
  - `service.ts` — create / update / remove / submit / approve / review; notifications recorded in the tx, emitted after commit.
  - `slips.ts` — `ReceivableSlipService` (module `receivable-slip`, source `receivable.slip`, shared limiters), modelled on `sale/photos.ts`.
  - `routes.ts` — `registerReceivableRoutes(api, deps)`; static paths before `/receivable/:id`.
- Platform touch points: `platform/approval/settings.ts` (`INVENTORY_APPROVAL_TYPES` + `receivable`), `platform/notification/store.ts` (`NOTIFICATION_DOCUMENT_TYPES`), `platform/auth/principal.ts` (`Menu`), `platform/master-api.ts` (`NumberingKey`, `receivableReference`, `receivablePrepare`), `app.ts` (service construction, slip body cap path, `/approval/summary` + `/approval/pending?type=receivable`, notification `scope=all` types, route registration) — `app.ts` is the composition root (parent-serialized).
- Sale module touch points: `service.ts` `update` / `remove` call `saleReceivableUsedBy` inside tx0 after the guarded `UPDATE`; `read.ts` `flowOf` / detail / list add `usedBy` and the counter fields.
- Master (`backend-api-master`) touch points, read-only: `inventory-internal/inventory-internal.schemas.ts` (`INVENTORY_NUMBERING_KEYS` + `receivable`, two query schemas), `.controller.ts` (two GET routes), `.service.ts` (two reads reusing the customer option query and `companyProfile`). Parent-serialized: the Payable change set is uncommitted in the same tree.

## Transaction boundaries

| Path | Before the transaction (no tx open) | Inside one `WRITE_TX` (4 s / maxWait 2 s) |
|---|---|---|
| create | zod; master `prepare`; master numbering resolve (`markUsed`) | setting `FOR SHARE` → slips → advisory numbering lock → sales `FOR NO KEY UPDATE` id order → checks → inserts → OFF: `received_amount +=` |
| update | zod; master `prepare` | setting `FOR SHARE` → guarded header update → old lines → sales (old ∪ new) id order → checks → replace → counter deltas |
| submit | stored doc re-validated; master `prepare` | setting `FOR SHARE` (OFF → `STATUS_INVALID`) → guarded DRAFT/REVISION → PENDING → sales id order → DRAFT: reserve with re-check → notification |
| approve / reject / revise | — | guarded PENDING update → sales id order → move / release / keep → notification |
| delete | — | guarded soft delete → sales id order → release per status |
| Sale update / delete (changed) | unchanged (master `salePrepare`) | guarded Sale `UPDATE` (row lock) → **`saleReceivableUsedBy` probe → `SALE_IN_USE`** → existing `insertOp` / saga |

Lock order is always: `approval_setting` → numbering advisory lock → receivable header → Sale rows (id order). Sale writers: `approval_setting` (sale) → own Sale row → read-only probe of `receivable_line`; Sale tx1 updates only a SYNCING Sale and own-stock rows. Receivable never locks `stock`, `stock_hold`, `sale_line` or `sale_sync_op`. No cycle; no HTTP call while a transaction is open.

## State and counters

| Receivable state | `receivable_reserved_amount` | `received_amount` |
|---|---|---|
| DRAFT, REJECTED, deleted | — | — |
| PENDING_APPROVAL, REVISION_REQUESTED | + line doc amounts | — |
| APPROVED (reviewed or auto) | — | + line doc amounts |

Interaction with the Sale saga: a Sale referenced by any live non-rejected receivable is "used", so its tx0 refuses and no saga op starts; a Sale whose op is in flight (`SYNCING`) or provisional is refused by receivable. Therefore `sale.grand_total` never changes while counters are non-zero, and tx1 never sees non-zero counters.

## Data ownership

Inventory is the only writer of `sale` (including both counters) and of the receivable tables. Master owns customers, Company Profile and Document Setup and exposes them read-only through internal routes. The future O/S Receivable report lives in the same service and reads the counters.

## Capacity (4 GB RAM / 2 vCPU host)

| Item | Bound |
|---|---|
| Rows per save | ≤ 1 header + 50 lines + 4 payments; ≤ 50 Sale row locks |
| Statements per save | ≈ 9 local + ≤ 2 master calls before the tx (5 s timeout, shared ≤ 4-socket client) |
| Picker / list | keyset ≤ 50 rows + 1 count; picker + 1 master `reference` call |
| Get | ≤ 4 bounded queries |
| Approve Center | capped count (100) + one page ≤ 50 on `receivable_pending_idx` |
| Slip upload | shared limiter (≤ 3 uploads buffered × ≤ 5 MiB, ≤ 6 downloads streamed) |
| Process / pool | unchanged: 0.20 vCPU / 256 MiB / heap 160 MiB / pool 5 + authz 1; Compose total unchanged |
| Storage | ≈ slips × size under `files/receivable-slip/`; measure after go-live (M-RC-01) |

## Infra / devops

- **INF-RC-001 (infra, parent-routed):** `location ^~ /api/inventory/v1/receivable/slips { if ($request_uri ~ "^[^?]*\\\\") { return 400; } client_max_body_size 6m; proxy_pass http://$gms_inventory_upstream; }` in `docker/nginx/gms-dev.conf` (the only Nginx profile in the checkout today; infra applies it to any production profile it maintains), next to the Sale photo location and before `^~ /api/inventory/`. No new container, network, volume, secret or egress; the inventory storage volume gains the prefix `files/receivable-slip/`.
- **Devops:** no new image, build context, variable or check; existing inventory and master pipelines cover the change.
