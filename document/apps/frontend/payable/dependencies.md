# Frontend dependency decisions: payable

- UI revision: 2 (approved 2026-12-01)
- Central ledger: [tech-stack.md](../../../adr/tech-stack.md) — **no entry added**
- Status: **no additional packages**

| Package / workspace | Status | UI component / TODO IDs | Official compatibility evidence | Alternatives | Bundle/runtime cost | ADR | Approval | Installed version |
|---|---|---|---|---|---|---|---|---|
| — | none needed | — | — | — | 0 | — | — | — |

Reused instead (installed, C): react-hook-form + zod (form and validation), TanStack Query through the master tRPC client (server state), lucide-react (paperclip, lock, minus-circle, plus, x icons), the trade-document shell, picker and approval-flow components, the Approve Center preview modal, the `ItemPhotoBox` preview overlay, the existing decimal/format helpers, and the existing date input for Doc Date and the method Date & Time (if it has no time part, the time is a plain `HH:mm` input; no date library is added).

No container or service change is requested by the UI. Slip storage and the Nginx slip location are SA/infra items in the SA bundle.
