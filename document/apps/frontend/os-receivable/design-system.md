# Design system: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). **No new token.** Everything maps to existing tokens in `frontend/src/app/globals.css` and the shipped Aging Stock / Stock Card list (C). Values from `26.png` are pixel estimates (D).

| Element | Value | Token / source |
|---|---|---|
| Page background | light grey | existing app shell (C) |
| Card | white, radius 12, padding 24 | Stock Card / Aging Stock list card (C) |
| Title | 24 / 32, medium, `gms-text-primary` | C |
| Inputs (search, selects, date range) | 36 px high, radius 8, 1 px `gms-border`, 14 px | `SearchBox`, `DateRange` (C) |
| Table head | `#E9EDED`, 13–14 px medium, sentence case via `headCase()`, sort caret ⇅ | `TABLE_HEAD`, `SortTh` (C; owner QA TC-26) |
| Body row | 56 px, 14 px primary / 12 px secondary, 1 px bottom border | Aging Stock rows (C, D) |
| Total row | 40 px, subtle grey background, bold numbers | Stock Value total row style (C) |
| Overdue caption / badge | `text-gms-danger` `#DF1016`; badge on danger-subtle background | `--color-gms-danger` (C) |
| Due within 7 days caption | `text-gms-warning-text` `#9A5B00` | Memo Outstanding `toneClass.soon` (C, Q-OR-08) |
| Later caption | `text-gms-text-secondary` | C |
| Open badge | success green text on success-subtle background (as drawn) | existing success tokens used by Approve Center / Load to Stock badges (C) |
| Expanded sub-table | indented 56 px, rows 40 px, `gms-surface-subtle` background | Memo Outstanding item rows (C) |
| Pending caption | amber `gms-warning-text`, 12 px | C |
| Excel icon | green Excel glyph, disabled state 40 % | `ToolIcons` (C) |
| Numbers | right-aligned, `tabular-nums`, 2 dp | C |

Icons: existing set only (magnifier, calendar, arrow, columns, printer, Excel, refresh, chevron). Spacing: toolbar gap 8–10 px, toolbar → table 18 px, footer 24 px below the table (D).
