# Design system: company-bank-accounts

- UI revision: 1 (pending-review). Source values: prototype CSS ([source/select-bank-B-inline.html](source/select-bank-B-inline.html), **P**) mapped to existing `gms-*` tokens in `frontend/src/app/globals.css` (**C**). The prototype's IBM Plex Sans Google Fonts link and its own colour variables are **not** adopted; the app font and tokens apply.

| Prototype variable / value | Use | App token / value |
|---|---|---|
| `--teal #0E6B66` | links, Show/Hide, Add text, new-card border, checkbox accent | `gms-primary` (#006A70) |
| `--teal-dark #0A5551` | "On invoice" pill text | `gms-primary-strong` (#0E6064) |
| `--teal-soft #E6F2F1` | "On invoice" pill bg | `gms-count-badge` (#E2F0F0) |
| `--box #F2F4F4` | card bg | `gms-surface-sunken` (#F3F3F3) |
| `--box-hover #E7ECEC` | toggle hover | `gms-upload-tile` (#ECECEC) |
| `#EEF0F2` badge | count badge | `gms-count-badge` / `gms-count-badge-text` |
| `--muted #5E666E` | description, summary | `gms-text-secondary` (#656B71) |
| `--faint #8A9199` | "New bank account" placeholder title | `gms-text-subtle` (#95A0A9) |
| `--field #C9CED3` | separator `|` | `gms-text-placeholder` |
| dashed `#B9C0C6` | Add button border | `gms-text-placeholder` (#ADB1B4) |
| `#FBEAEA` / `--danger-ink #B3221B` | trash hover | `gms-danger-subtle` / `gms-danger` |
| `#D0302A` | required star, error border | `gms-danger` |
| `#E3E6E8` | empty-state border | `gms-border` |

| Element | Size / type | Radius | Notes |
|---|---|---|---|
| Section title | 14/20/500 `#1C252E` (`sectionTitle`) | — | C |
| Count badge | h 24, min-w 24, 12–13/600 | full | — |
| Number "#n" | 20/600 (16 below 768) | — | prototype 24/600 |
| Card | header min-h 64; body padding 0 24 24 48 | 16 | 1 px border, transparent or `gms-primary` |
| Bank name / summary / Show-Hide | 15–16/500 · 13–14/400 · 14/500 | — | single line, ellipsis on summary |
| Pill | 12/600, padding 2×8 | full | — |
| Trash button | 40×40, icon 20 | 10 | — |
| Bank select | existing `SelectField` 52 px, max-w 420 | `rounded-gms-md` | C |
| Account details | min-h 116, padding 12×16, 14 px | `rounded-gms-md` | `PlainTextField` look |
| Add button | min-h 56, 1.5 px dashed, 15/500 | 14 | — |
| Gaps | stack 16; header→description 8; description→list 24; body checkbox→Bank 12; Bank→details 20 | — | P adjusted |

Icons: lucide `ChevronRight` (rotated 90° when open), `Plus`, `Trash2` — already used in the app. Motion: chevron 150 ms; none under `prefers-reduced-motion`. Focus: existing `fieldFocusClass` / button focus ring (2 px `gms-primary`, offset 2).

Payable / Receivable Bank select uses the panel's existing `inputClass` (40 px, radius 6, 1 px border); the detail line under it is 12/16 `gms-text-secondary`; the hint link is `gms-primary` underline on hover.
