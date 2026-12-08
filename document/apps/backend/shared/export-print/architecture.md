# Architecture: export-print (SA revision 1, pending-review)

## Boundaries

```text
Browser (Next.js client component, lazy chunks)
  ├─ ExportPrintModal → view-model → pdfmake (import on open) → Blob → hidden iframe print / download
  ├─ Excel button     → write-excel-file/browser (import on click; zips in a blob-URL Web Worker) → .xlsx download
  └─ data: loaded queries (get, list, report page) + new bounded reads below
        │  same origin, cookie session
Nginx ──┼─ /api/master/trpc   → backend-api-master  (printContext.get, 9× printDetail, 4 report exports)
        ├─ /api/v1/company-profile/logo → backend-api-master (logo, optional ?for=)
        └─ /api/inventory/v1  → backend-api-inventory (6× print-detail, 6 report exports)
                                   └─ PostgreSQL: master schema `partner`, inventory schema (own tables only)
```

- **No gateway, no new service, no worker.** Each service reads only its own schema. `printContext` lives in
  master because Company Profile and Document Setup are master data; inventory pages call it through the
  master tRPC client they already use.
- **No file leaves the browser.** No storage scope, no download URL, no retention.

## Per-service structure

| Service | New code (proposed paths) | Wiring (shared file, parent-serialized) |
|---|---|---|
| master | `src/print/print-context.ts` (service + schema, `PRINT_TARGETS` from the catalog keys), `src/common/print-detail.ts` (ids schema, `PRINT_DETAIL_LINES_MAX = 2000`, normalized types, two-statement loader per document type), one `printDetail(ids)` method per document service, `src/common/report-export.ts` (`EXPORT_ROWS_MAX = 5000`, `exportInput(schema)` = page schema minus `page`/`pageSize` plus `limit`), one export method per report service | `src/master/router.ts` (9 `printDetail`, 4 exports, `printContext` router); `src/master/authorization.ts` (`MasterAction` gains `PRINT`, `EXCEL`; any-of helper); `src/company-profile/company-logo.public.controller.ts` (`for`) |
| inventory | `src/platform/print-detail.ts`, `src/platform/report-export.ts` (same constants), one `printDetail` per module `read.ts`, one export per report module | each module `routes.ts`, and `src/app.ts` for Load to Stock (routes before `/:id` / `/:cardKey`) |

The report export methods call the **existing** report query function with an internal page size; they
add no SQL. The `printDetail` loaders are new but follow one template per service (headers by id,
lines by document id, `LIMIT 2001`).

## Frontend responsibilities (for reference; owned by ui-spec / frontend)

- Module-level lazy loaders: `loadPdfMake()` = `import("pdfmake/build/pdfmake")` + fonts fetched from
  `/fonts/ibm-plex-sans-thai/IBMPlexSansThai-{Regular,Medium,SemiBold}.woff` into the VFS + `setUrlAccessPolicy(() => false)`;
  `loadXlsx()` = `import("write-excel-file/browser")`.
- Thai wrapping: `Intl.Segmenter("th", { granularity: "word" })` → U+200B between words before layout.
- Images: logo and line photos fetched same-origin, downscaled on a canvas (logo 160 px, photos 96 px JPEG)
  before they reach pdfmake; ≤ 4 concurrent photo fetches; ≤ 300 photos per PDF.
- Query caches for export / printDetail results use `gcTime: 0` after the modal closes so large row
  sets are not retained (data-fetching).

## Capacity (4 GB RAM / 2 vCPU)

| Path | Server work per call | Bound |
|---|---|---|
| `printContext.get` | 1–2 primary-key reads | cached 5 min client-side |
| logo GET | existing stream of ≤ 10 MB stored logo (unchanged) | immutable cache by `v` |
| `printDetail` | 2 indexed statements (≤ 100 headers, ≤ 2,001 lines); merge-split 3 | ≈ 1 MB JSON max |
| report export | the report's existing statement with `LIMIT ≤ 5,001` + its existing count; memo exports + 1 items statement `LIMIT 5,001` | ≈ 2–4 MB JSON transient (master heap 256 MiB, inventory heap 160 MiB) |

- No pool change (master 5 + 1, inventory 5 + 1). One export holds one connection for one statement.
- No server-side concurrency limiter exists; exports are user-initiated, one at a time per modal
  (the UI disables the button while building). PF-EP-03 measures two concurrent 5,000-row exports
  on the built inventory image; if RSS exceeds 70 % of the container limit, lower `EXPORT_ROWS_MAX`
  for that report (SA revision, not a code-time choice).
- Browser cost (user's machine, spike on Node 24): PDF 1,000 rows ≈ 0.6 s / +79 MB; Excel 5,000 rows
  ≈ 0.2 s / +30 MB.
