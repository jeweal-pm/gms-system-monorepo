# Frontend dependency decisions: receivable

- UI revision: 1 (approved 2026-12-02)
- Central ledger: [tech-stack.md](../../../adr/tech-stack.md) — **no entry added**
- Status: **no additional packages**

| Package / workspace | Status | UI component / TODO IDs | Official compatibility evidence | Alternatives | Bundle/runtime cost | ADR | Approval | Installed version |
|---|---|---|---|---|---|---|---|---|
| — | none needed | — | — | — | 0 | — | — | — |

Reused (installed, C): react-hook-form + zod, TanStack Query through the inventory REST client (`lib/inventory-client.ts`), lucide-react, the trade-document shell / picker / approval-flow, Approve Center preview, the Payable components (moved to `features/settlement/**`, FE-RC-002), decimal/format helpers.

No container or service change is requested by the UI. A slip route in `backend-api-inventory` and any Nginx body-size location are SA/infra items.
