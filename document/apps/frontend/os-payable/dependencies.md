# Dependencies: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **No new package**; nothing added to the [tech-stack ledger](../../../adr/tech-stack.md).

| Need | Existing solution (installed, C) |
|---|---|
| Data fetching / cache | `@tanstack/react-query` with `@/lib/inventory-client` (O/S Receivable pattern; master tRPC only if SA chooses it, Q-OP-23) |
| Response validation | `zod` (as O/S Receivable `types.ts`) |
| Table, sorting, paging | project table parts (`SortTh`, `Pager`), server-side — no table library |
| Popover / panel | existing popover and view-panel components |
| Print | O/S Receivable print view (Stock Card print isolation) |
| Dates / numbers | existing formatters (`formatMoney`, Decimal Setup places) |

Backend packages: none expected from the UI side; SA confirms. No container, image, network, storage or Nginx change implied by this UI bundle; any cross-service read needed for Q-OP-23 is SA's design and, if it adds runtime resources, SA routes it to infra.
