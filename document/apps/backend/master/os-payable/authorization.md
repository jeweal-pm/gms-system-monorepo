# Authorization: master / os-payable

- SA revision 1 (approved 2026-12-03); ADR-0064 D7; mirrors [inventory/os-receivable authorization](../../inventory/os-receivable/authorization.md).

| Procedure | Server check (before validation and any DB call) | Data returned |
|---|---|---|
| `osPayable.options` | `outstanding-payable:VIEW` | company currency; id / code / name of vendors with listed Purchases |
| `osPayable.rows` | `outstanding-payable:VIEW` | Purchase doc no / dates / ref / vendor snapshots / amounts / counts |
| `osPayable.payables` | `outstanding-payable:VIEW` | payable doc no / date / status / line amounts / line remark of **APPROVED live** Purchases (including ones whose balance reached 0); no payment method, bank, slip or note data |

- Check: `permitted("outstanding-payable", "VIEW")` → `requireMasterGrant(ctx, menu, "VIEW", false)`: identity (401 `UNAUTHENTICATED`), current authorization / license (503 `AUTHORIZATION_UNAVAILABLE`, 403 `LICENSE_REQUIRED`), grant (403 `PERMISSION_DENIED`). Super admin passes as everywhere.
- Leaf: `outstanding-payable` "O/S Payable" (auth catalog v2, group `account-outstanding`, already present, all nine actions — SQ-OR-06 mapping). Frontend slug `os-payable` already maps to it in `frontend/src/features/home/navigation.ts`. `MasterMenu` gains `"outstanding-payable"`.
- `purchase:VIEW`, `payable:VIEW`, `payable:APPROVE`, `purchase-outstanding:VIEW` do **not** grant the report; `outstanding-payable:VIEW` does **not** grant opening a Purchase or Payable (`purchase.get` / `payable.get` check their own grants; the UI shows plain text without them).
- PRINT: frontend gate for the browser print. EXCEL: unused in revision 1 (button disabled).
- Queries only → no CSRF requirement (master rule: CSRF on mutations); access cookie authentication via the mounted master adapter; responses are tRPC JSON (no caching layer; the frontend client does not persist them).
- Data exposure: vendor code / name and Purchase / payable amounts — the same sensitivity as the Purchase and Payable lists. Unknown or non-APPROVED `purchaseIds` are omitted silently (no existence oracle).
- No auth service, catalog or migration change.
