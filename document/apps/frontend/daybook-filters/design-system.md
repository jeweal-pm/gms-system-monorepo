# Design system: daybook-filters (UI revision 1)

Status: **pending-review**. Values estimated from `329.png` (≈ 2× export) and `327.png` (1×), ±2 px. Existing tokens / hex values are reused; no new token is required.

| Element | Value | Source |
|---|---|---|
| Panel | 420 px wide (≥ xl), radius 16 (`rounded-2xl`), 1 px `#E3E6EA` border, white, **no shadow inline** (overlay < xl keeps `shadow-xl`) | D / C `SidePanel` |
| Rail column | 40 px wide, icons 32 px buttons, active `#E6F1F1` / `#0E5E63` | D 328 / C `RailButtons` |
| Title | 18 px semibold `#1C252E` | D |
| Close | 32 px round `#F6F7F8`, X 16 px | C |
| Dropdown trigger | h 32, radius 8, border `#E3E6EA`, text 14 `#1C252E`, chevron 16 | D |
| Status dots | 8 px: red `#E5484D`, orange `#F5A524`, green `#22C55E`, grey `#A9B1B9` | C `flowDot` |
| Chip text | 13 px `#1C252E`; off: `#A9B1B9` + line-through, grey dot | D |
| Secondary text | 12–13 px `#6B7480` | D / C |
| Row | ≈ 49 px; hover `#F6F7F8`; selected `#E6F1F1` | D / C |
| Checkbox | 16 px, checked / indeterminate fill `#0E5E63` | D / C `checkbox.tsx` |
| Footer button | primary teal `#0E5E63`, h 36, radius 8, printer icon 18 | D / C `Button variant="primary"` |
| Dividers | 1 px solid `#E3E6EA` under legend, select row, above footer | D |
| Empty icon | owner SVG 48 px, stroke 2, `currentColor` (`#1C252E`), `stroke-linecap`/`linejoin` round | O |

Icons: printer from `lucide-react` (`Printer`), X (`X`), chevron (`ChevronDown`) — already installed. The empty icon is a local component (`DaybookEmptyIcon`) with the four owner paths and `viewBox="0 0 48 48"`, replacing `FileSearch` in the Daybook only.
