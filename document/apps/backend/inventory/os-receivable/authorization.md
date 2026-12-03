# Authorization: inventory / os-receivable

- SA revision 1 (approved 2026-12-03); ADR-0063 D7.

| Route | Server check (before any call) | Notes |
|---|---|---|
| `GET /os-receivable/options` | `outstanding-receivable:VIEW` | names / codes only of customers with listed Sales |
| `GET /os-receivable/rows` | `outstanding-receivable:VIEW` | |
| `GET /os-receivable/receivables` | `outstanding-receivable:VIEW` | receivable doc no / date / status / amounts / line remark of listed Sales; no payment method, bank, slip or note data |

- Leaf: `outstanding-receivable` (catalog v2, group `account-outstanding`, already present; all nine actions stay — SQ-OR-06). Frontend slug `os-receivable` already maps to it in `frontend/src/features/home/navigation.ts`.
- Inventory `Menu` type gains `"outstanding-receivable"`; `requireGrant` uses the principal's grants as for every inventory leaf; missing grant → `403 PERMISSION_DENIED`. Super admin passes as everywhere.
- `sale:VIEW`, `receivable:VIEW`, `receivable:APPROVE` do **not** grant the report; `outstanding-receivable:VIEW` does **not** grant opening a Sale or Receivable (their APIs check their own VIEW; the UI shows plain text without them).
- PRINT: frontend gate for the browser print. EXCEL: unused in revision 1 (button disabled).
- GET only → no CSRF check; access cookie authentication (platform middleware); `Cache-Control: no-store`.
- Data exposure: customer code / name, Sale and receivable amounts — the same sensitivity as the Sale / Receivable lists. Unknown or non-listed `saleIds` are omitted silently (no existence oracle).
- No auth service, catalog or migration change.
