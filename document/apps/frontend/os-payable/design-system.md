# Design system: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **No new token.** Identical to the approved [O/S Receivable design system](../os-receivable/design-system.md) and its shipped code (C); values from `26.png` are pixel estimates (D).

| Element | Value | Token / source |
|---|---|---|
| Page background / card | app shell; white card radius 12, padding 24 | C |
| Title | "O/S Payable" 24 / 32 medium, `gms-text-primary` | C |
| Inputs | 36 px, radius 8, 1 px `gms-border`, 14 px | `SearchBox`, `DateRange` |
| Table head | `#E9EDED`, sentence case via `headCase()`, ⇅ carets | `TABLE_HEAD`, `SortTh` |
| Body row | 56 px, 14 px primary / 12 px secondary, 1 px bottom border | C |
| Total row | 40 px, subtle grey, bold numbers | C |
| Overdue caption / badge | `gms-danger` `#DF1016`, danger-subtle badge | C |
| Due within 7 days | `gms-warning-text` `#9A5B00` | C (Q-OP-08) |
| Later caption | `gms-text-secondary` | C |
| Open badge | success text on success-subtle | C |
| Open parent row / child rows | `gms-primary-subtle` / `gms-surface-muted`, `py-2.5` | shipped O/S Receivable expansion (C) |
| Pending caption ("+ x pending" under Paid) | `gms-warning-text`, 12 px | C |
| Payable status badges | Approved green; Pending approval amber; Revision requested amber outline | C (O/S Receivable child badges) |
| Excel icon | green, disabled 40 % | `ToolIcons` |
| Numbers | right, `tabular-nums`, 2 dp | C |

Icons: existing set only. Spacing: toolbar gap 8–10 px, toolbar → table 18 px, footer 24 px (D).
