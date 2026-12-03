# Dependencies: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **No new package** is proposed; nothing is added to the [tech-stack ledger](../../../adr/tech-stack.md).

| Need | Existing solution (installed, C) |
|---|---|
| Data fetching / cache | `@tanstack/react-query` with `@/lib/inventory-client` (Aging Stock pattern) |
| Table, sorting, paging | project table parts (`SortTh`, `Pager`), server-side sort / paging — no table library |
| Popover / panel | existing popover and view-panel components (Memo Outstanding, Aging Stock) |
| Print | existing print-view pattern with CSS module |
| Dates / numbers | existing formatters (`formatMoney`, Decimal Setup places, `printDateFormatter`) |

Backend packages: none expected from the UI side; SA confirms in its bundle. No container, image, network, storage or Nginx change is implied (the module lives inside `backend-api-inventory`, already routed at `/api/inventory/`), so no infra research is requested by this UI bundle.
