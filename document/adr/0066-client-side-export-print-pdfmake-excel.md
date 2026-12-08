# ADR-0066: Export / Print preview with PDF (pdfmake) and Excel (write-excel-file) built in the browser

- Status: Accepted (owner 2026-12-07)
- Date: 2026-12-07
- Feature / source UI revision: `export-print` / UI revision 1 ([ui-spec](../apps/frontend/export-print/ui-spec.md), pending-review, written in parallel; needs R-EP-1…7 in [data-fetching](../apps/frontend/export-print/data-fetching.md))
- SA revision: 1 (pending-review)
- Deciders: owner; approval pending
- Approval evidence: none. The owner request of 2026-12-07 (preview before every print; PDF with `pdfmake@0.3.15`; Excel with `write-excel-file` / `read-excel-file`) is a requirement, not approval of this decision.
- Supersedes / related ADRs: amends [ADR-0065](0065-daybook-filters-counts-and-sort.md) point 5 (Daybook print used list rows only; the Detail report now reads lines through `printDetail`); records a scoped exception to [gms-platform-spec.md](../gms-platform-spec.md) §3.5 (list max 200 rows), §5.1–5.3 (file generation as queued jobs, ExcelJS streaming) and §10 ("no PDF/Excel generation" in Next.js); keeps [ADR-0024](0024-production-host-4gb-2vcpu.md) capacity, [ADR-0030](0030-permanent-retention-for-user-uploaded-files.md) (no generated file is stored) and the company-profile / document-setup contracts.

## Context

The owner wants every print in the web (15 transaction documents, the Daybook report on those 15 pages,
10 report pages, 7 setup pages) to open one Export / Print preview modal, then print or save a PDF made
with **pdfmake 0.3.15**, and every Excel button to use **write-excel-file** (export) and
**read-excel-file** (import). Today print is `window.print()` of hidden HTML views on 17 call sites;
every Excel button is disabled ("Excel export isn't available yet"); no page imports Excel; no PDF or
Excel library is installed (`frontend/package.json`).

The platform spec assumes server-side generation (worker + BullMQ + ExcelJS streaming). That worker,
Redis and queue are **not deployed** (tech-stack ledger: proposed only). Building them for interactive,
bounded prints would add two containers to the 4 GB / 2 vCPU host. The owner-named libraries run in
the browser.

Most data a print needs is already on the client (the open document's `get`, the loaded report page,
the Daybook rows). Four gaps need the server (R-EP-2, 4, 5 and part of 6):

1. Company header and per-type declaration are readable only with `company-profile:VIEW` /
   `document-setup:VIEW`, which ordinary document users lack. The logo GET has the same gate.
2. The Daybook "Detail" report prints the **lines** of up to 100 selected documents; the list rows
   have none (ADR-0065 point 5).
3. Reports' "All rows that match current filters" needs every matching row; report reads are pages of
   10/25/50 (memo items ≤ 25 memo ids per call). Paging 50 at a time up to 5,000 rows would re-run
   each report aggregate 100 times.
4. PRINT / EXCEL are frontend gates today; new bulk reads should enforce them on the server.

## Decision

1. **Generation runs in the user's browser, never in Next.js server code or an API.** The frontend builds
   PDFs with `pdfmake` and XLSX with `write-excel-file/browser` from data it already holds or reads through
   the bounded reads below. Nothing is uploaded or stored (no `@gms/storage` scope, no retention). This is
   a scoped exception to platform spec §5/§8/§10 for **interactive exports inside the caps** (point 7);
   anything larger stays out of scope until a queued export (worker) is approved by its own ADR.
2. **Packages (frontend only, exact pins):** `pdfmake@0.3.15` (MIT; the owner-named version, released
   2026-11-20, 17 days old) and `write-excel-file@4.1.1` (MIT; newest release ≥ 14 days old, 2026-06-08;
   4.1.2–4.1.7 were all published 2026-12-05/06). `read-excel-file@9.3.20` (MIT, 2026-11-19) is
   **recorded as approved-for-future, not installed**: no page imports Excel; the first import feature
   installs it under its own SA revision. No font package: IBM Plex Sans Thai **WOFF** files (OFL-1.1, from
   `@ibm/plex-sans-thai@1.1.0` "complete" set, Thai + Latin) are vendored as static assets. Details,
   advisories and sizes: [dependencies](../apps/backend/shared/export-print/dependencies.md).
3. **Lazy loading and safety:** the libraries are loaded only by `import()` inside the modal / Excel
   handler (never in a route's initial bundle); pdfmake's bundled Roboto `vfs_fonts` is **not** imported;
   fonts are fetched same-origin from `/fonts/ibm-plex-sans-thai/*.woff` and registered through the virtual file system;
   `pdfmake.setUrlAccessPolicy(() => false)` (every image — logo, line photos, barcode SVG — is passed as
   an already-downscaled data URL / SVG string, so pdfmake never fetches). Excel cells are written as
   typed values (strings never become formulas; verified: 0 `<f>` elements for `"=SUM(A1)"`).
4. **Print context read (master, new, R-EP-2):** `printContext.get({ target })` returns the company
   header fields and, for a transaction target, that type's Document Setup name + declaration. Allowed
   with `<target>:PRINT` (no Setup grant needed). The logo REST GET additionally accepts
   `?for=<target>` with `<target>:PRINT`; the existing `company-profile:VIEW` path is unchanged.
5. **Document prints (V1) use the loaded `get`; no backend change (R-EP-3).** Party name / address and
   ship-to come from existing snapshots. Fields with no source (payment term, delivery, terms &
   conditions, branch, party contact) are hidden; "Sales" / "by user" uses the stored
   `submitted_by_name` snapshot when present (owner questions Q-EPS-02…04).
6. **Daybook Detail read (R-EP-5):** each of the 15 Daybook documents gets `printDetail`
   (master `<router>.printDetail({ ids })`, inventory `GET /<path>/print-detail?ids=`), ids 1–100,
   requiring `<menu>:VIEW` **and** `<menu>:PRINT`. Two indexed statements (headers by id, lines by
   document id with `LIMIT 2001`); more than 2,000 lines → `PRINT_TOO_LARGE`. Deleted / unknown ids are
   returned in `missingIds`. One shared helper per service normalizes the output.
7. **Report export reads (R-EP-4):** each of the 10 report reads gets a sibling export read with the
   same filters and sort plus `limit` (1–5,000). It calls the report's existing query once with an
   internal page size of `limit + 1` (one statement plus the existing count), and returns
   `{ rows, total, truncated }`; memo-outstanding exports also return the outstanding stone items of
   the returned memos (≤ 5,000 items, else `EXPORT_TOO_LARGE`). Requires `<menu>:VIEW` and
   (`PRINT` or `EXCEL`). Caps used by the UI: PDF ≤ 1,000 table rows and ≤ 300 photos; Excel ≤ 5,000
   rows; Daybook ≤ 100 documents and ≤ 2,000 lines.
8. **Setup list Excel (R-EP-7):** reuses the existing keyset list reads page by page (sequential,
   ≤ 1,000 records); no backend change.
9. **Grant enforcement (R-EP-6):** the new reads check PRINT / EXCEL on the server before validation
   and before any query. Prints built from already-loaded data keep the frontend gate (the data is
   already authorized by VIEW), as in ADR-0065.

Contracts: [api-contract](../apps/backend/shared/export-print/api-contract.md); diagrams:
[sequence](../apps/backend/shared/export-print/sequence-diagram.md),
[database](../apps/backend/shared/export-print/database-diagram.md) (no schema change). The
[tech-stack ledger](tech-stack.md) rows are supplied in the bundle's dependencies for the parent
integration owner to apply.

## Alternatives

- **Server-side generation in a worker (platform spec §5).** Rejected for this revision: needs Redis +
  worker containers (≈ 700 MiB caps), storage scope and job APIs that are not built, for files that are
  small and interactive. Still the path for exports above the caps.
- **Generation in Next.js route handlers.** Rejected: forbidden by platform spec §10, frontend heap is
  384 MiB, and it adds SSR CPU on the shared 2 vCPU host.
- **`window.print()` of HTML (today).** Rejected by the owner (PDF with pdfmake, preview first).
- **ExcelJS / SheetJS.** Not chosen: the owner named write-excel-file; ExcelJS is larger and
  its streaming writer is a Node feature; SheetJS community builds are no longer published to npm.
- **pdfmake 0.3.16 (latest).** Not chosen: 3 days old, no security fix in its changelog; the owner
  named 0.3.15.
- **Reuse each document's `get` for the Daybook Detail** (up to 100 batched tRPC calls). Rejected:
  each `get` runs ~5–8 statements and returns photos, charges and approval data that the report does
  not need (up to ~800 statements per print), and 15 output shapes would need 15 frontend mappers.
- **Client loops the existing 50-row report pages for "All rows".** Rejected: up to 100 calls per
  export, each re-running the full report aggregate with a growing OFFSET.
- **Relax `companyProfile.get` / `documentSetup.get` to signed-in.** Rejected: they return editable
  fields (contact name, numbering rows, versions) that print users do not need; a narrow read is safer.
- **IBM Plex Sans Thai TTF (as the ui-spec proposed).** Not needed: the IBM package ships WOFF/WOFF2 only;
  pdfkit's fontkit 3 reads WOFF (spike: Thai text rendered and subset-embedded). WOFF keeps the three
  files ≈ 160 KB without a TTF conversion step.

## Consequences and capacity

- **Compatibility:** additive only. New reads and an optional logo query parameter; existing list, get,
  counts and report contracts are unchanged. No migration, backfill or rollback file; reverting the
  code removes the reads.
- **Host (4 GB / 2 vCPU):** no new container, worker, cache, pool or variable. Generation CPU and memory
  are on the user's machine (spike, Node 24 on the dev PC: 1,000-row Thai table PDF ≈ 0.6 s / +79 MB
  RSS, 5,000 rows ≈ 2.4 s / +228 MB; XLSX 5,000 rows ≈ 0.2 s / +30 MB, 20,000 rows ≈ 0.7 s / +61 MB).
  Server cost per export: one report statement of ≤ 5,001 rows plus its count, serialized as
  ≈ 2–4 MB JSON (api-master heap 256 MiB, inventory heap 160 MiB); per Daybook Detail: two statements
  of ≤ 100 headers and ≤ 2,001 lines. Measurements PF-EP-01…04 confirm RSS/latency on the built images.
- **Frontend bundle:** lazy chunks only: pdfmake ≈ 306 KB gzip (860 KB min), write-excel-file ≈ 19 KB
  gzip (+ fflate), fonts ≈ 160 KB fetched on first PDF; route bundles unchanged.
- **Infra / DevOps:** no container, image, network, storage, Nginx route or CI change. There is no
  Content-Security-Policy on the app today (Next config and `docker/nginx/gms-dev.conf` set none). Any
  future CSP must allow `blob:` in `frame-src` (iframe print), `worker-src` (write/read-excel-file
  workers are created from blob URLs) and `img-src blob: data:`. The `print-detail` GET query string is
  ≤ 3.7 KB (100 UUIDs), under Nginx's default 8 KB header buffer.
- **Security notes:** `fflate` must resolve ≥ 0.8.3 (GHSA-px8p-9vwx-vf98 affects < 0.8.3; pnpm resolves
  0.8.4); pdfmake advisories GHSA-wp52-r2fp-4vmr and GHSA-rj3r-r7hh-jxfq affect < 0.3.6 only. URL
  access policy denies all fetches (point 3).

## Acceptance and approval

- The 15 `printDetail` reads return normalized headers + lines for ≤ 100 ids, list unknown / deleted ids
  in `missingIds`, refuse > 2,000 lines with `PRINT_TOO_LARGE`, and refuse without VIEW or PRINT before
  any query (2 statements per call).
- The 10 report export reads return the same rows as paging the report with identical filters and sort,
  `total` equal to the report total, `truncated` when total > limit; refuse without VIEW or without both
  PRINT and EXCEL.
- `printContext.get` returns company fields and the target's declaration with only `<target>:PRINT`; the
  logo GET with `?for=<target>` works with PRINT only and still refuses others.
- Frontend: no PDF/Excel library in any route's initial chunk; Thai renders without missing glyphs;
  tone marks visually checked (UT-EP-03, manual tester).
- Covers: this ADR, `document/apps/backend/shared/export-print/*` (SA revision 1), backend items
  BE-EP-001…007 and dependency items DEP-EP-01…06 in [export-print TODO](../task/todo/export-print.md);
  packages `pdfmake@0.3.15`, `write-excel-file@4.1.1` (install), `read-excel-file@9.3.20`
  (approved-for-future, not installed); IBM Plex Sans Thai WOFF assets. Stays Proposed until the owner
  approves SA revision 1.
