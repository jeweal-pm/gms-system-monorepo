# Conventions: export-print (UI revision 1)

Status: **pending-review**.

- **Module**: `frontend/src/features/export-print/` — `model/` (pure: settings registry, persistence, paging helpers, amount-in-words, Thai segmenter, number formatting adapters), `pdf/` (lazy loaders, `toDocDefinition` per layout, barcode, images, print helper), `excel/` (lazy writer, sheet builders), `components/` (dialog and parts), `targets/` (one config per print target: document families, reports, daybook, setup records).
- **One view-model**: `PrintModel` feeds both the HTML preview and the pdfmake definition; no layout rule is written twice.
- **Targets** are plain objects `{ id, variant, title, columns[], include[], rows?, defaults, loadData(scope, signal), toExcel(model) }`; pages pass only data hooks and the opener.
- **Lazy only**: `pdfmake`, fonts and `write-excel-file` are imported with dynamic `import()` inside handlers; a test asserts they are not in the static import graph of any page.
- **Bounded**: caps are constants in `model/limits.ts` (PDF 1,000 rows / 300 photos; Excel 5,000; Daybook 100 docs / 2,000 lines); photo fetch concurrency 4; object URLs revoked.
- **Formatting**: numbers via Decimal Setup (`useNumberFormat` values passed into the pure model, not hooks inside builders); dates with explicit `Asia/Bangkok`; U+2212 for negatives in PDF; Excel numeric cells with formats.
- **Excel safety**: string cells beginning with `=`, `+`, `-`, `@` get a leading `'` (platform spec §8.7); sheet names ≤ 31 chars without `[]:*?/\`; file names `{docNo}.xlsx` / `{report-slug}-{yyyymmdd}.xlsx`, ASCII-safe.
- **Fonts**: `frontend/public/fonts/ibm-plex-sans-thai/IBMPlexSansThai-{Regular,Medium,SemiBold}.ttf` + `OFL.txt`; fetched same-origin, never from a CDN (platform spec: no runtime third-party calls).
- **Persistence key**: `gms.export-print.v1.<userId>.<targetId>`; read / write in try/catch.
- **Naming in UI**: "Export / Print · {title}", "Print / Save as PDF", "Cancel", "Select all", "Reset", section labels COLUMNS / ROWS / INCLUDE / PAPER (exact design text).
- Shared header / toolbar files (`QuotationHeader.tsx`, `filter-bar.tsx`, `partner-page-header.tsx`) are touched by one owner at a time; parent serializes `frontend/package.json` and `pnpm-lock.yaml`.
