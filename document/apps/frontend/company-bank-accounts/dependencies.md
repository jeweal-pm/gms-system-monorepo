# Frontend dependency decisions: company-bank-accounts

- UI revision: 1 (pending-review)
- Central ledger: [tech-stack.md](../../../adr/tech-stack.md) — no row added
- Status: **no additional packages**

| Need | Reused (installed) |
|---|---|
| Field array, validation | `react-hook-form` `useFieldArray`, `zod`, `@hookform/resolvers` (C) |
| Select / checkbox / textarea | `SelectField`, `LabeledCheckbox`, `PlainTextField` styles (C) |
| Disclosure cards | plain `<button aria-expanded aria-controls>` + `hidden` body, as `features/home/sidebar-disclosure.tsx` (C) |
| Icons | `lucide-react` `ChevronRight`, `Plus`, `Trash2` (C) |
| Data | TanStack Query via existing tRPC / inventory clients (C) |

The prototype's Google Fonts link is not used. No container, runtime or infra change is implied.
