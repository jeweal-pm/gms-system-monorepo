# Design system: export-print (UI revision 1)

Status: **pending-review**. Values are pixel estimates from the 2× exports (CSS px) and the PDF exports (pt). Screen typography follows the owner scale (`text-gms-title/heading/body/label`); the PDF has its own pt scale.

## Screen tokens (modal)

| Token | Value | Source |
|---|---|---|
| Primary | `#0E5E63` (existing app teal) | C / D |
| Primary tint (selected segment, total band) | `#E6F1F1` | D |
| Text / secondary / disabled | `#1C252E` / `#6B7480` / `#A9B1B9` | C |
| Border | `#E3E6EA` 1 px | D |
| Canvas / toolbar fill | `#F6F7F8` / `#F8F9FA` | D |
| Dialog | radius 12, white; V1/V2 width min(1480, 100vw − 64), V3 min(900, 100vw − 64); height calc(100vh − 88) | D 339, 344 |
| Header / toolbar / footer heights | 70 / 48 / 72 px | D |
| Paddings | 24 (column, preview canvas, header, footer); toolbar 12 vertical | D 337, 338 redlines |
| Settings column | 360 px | D |
| Checkbox | 18 px, radius 4, checked teal fill + white tick | D (existing `components/ui/checkbox.tsx` sized 18) |
| COLUMNS box | `#F6F7F8`, 1 px border, radius 8, padding 12, 2-col grid, row 28 px | D |
| Segmented control | 36 px, radius 8, 1 px border, 2 px inner padding | D |
| Buttons | Cancel outline 36 px; primary teal 36 px, radius 8, 14 px semibold | D |

## PDF tokens (pt)

| Token | Value |
|---|---|
| Page | A4 595.28 × 841.89 / Letter 612 × 792; margins 24 |
| Font | IBM Plex Sans Thai: Regular 400, Medium 500, SemiBold 600 |
| Sizes | doc title 20; report title 16; company name 11; group / doc no. 9; body 8; secondary 7; tiny (codes) 6.5; table header 7.5; grand total 12 |
| Colours | text `#1C252E`; secondary `#6B7480`; divider `#E3E6EA` 0.5 pt; table header fill `#02474E` text white; total band `#EEF5F5`; group header `#E9ECEE`; grand total band `#1C252E` text white; Balance band header `#DED2F0` / body `#F5F2FB`; overdue `#D92D20`; status dots per ADR-0050 (`#22C55E`, `#F5A524`, `#E5484D`, `#A9B1B9`) |
| Rows | document line ≈ 48 pt with photo; report stone row ≈ 40 pt; daybook line 19 pt; row padding 4 / 6 |
| Photo | 36 × 36 pt, radius 4, 0.5 pt border |
| Barcode | Code 128, ≈ 120 × 18 pt, black |
| Signature line | 0.75 pt `#6B7480`, column width (content − 2 × 24 gap) / 3 |

## Components

| Component | New / reuse | Notes |
|---|---|---|
| `ExportPrintDialog` | new, `frontend/src/features/export-print/components/` | shell: overlay, header, body (settings + preview), footer; variants V1 / V2 / V3 |
| `ColumnPicker` | new | fieldset + counter + Select all / Reset |
| `RowScope` | new | radio group with descriptions |
| `IncludeOptions` | new | checkbox + description; disabled reason |
| `PaperPicker` | new | two `SegmentedRadio` groups |
| `SegmentedRadio` | new small shared part | `role=radiogroup`, arrow keys |
| `PreviewPage` | new | HTML page-1 renderer (document / report / daybook) from `PrintModel`, scaled box |
| `Checkbox` | reuse `components/ui/checkbox.tsx` | |
| `Button`, `IconButton`, toast | reuse existing UI parts | |
| `PrintExcel`, `QuotationHeader`, `PartnerPageHeader`, user-permission `PageHeader` | change | wire Print → dialog, Excel → export; remove "isn't available yet" |
| `PrintFrame`, `*PrintView`, `print.module.css` | remove after migration (FE-EP-012) | |

Icons: lucide `Printer`, existing `ExcelIcon` (report toolbars) / `FileSpreadsheet` (headers), `Loader2` spinner.
