# Dependencies: export-print (SA revision 1, pending-review)

Approval is not installation. After the owner approves SA revision 1, **frontend** installs the
approved packages with exact pins; the parent integration owner serializes `frontend/package.json`,
`pnpm-lock.yaml` and the [tech-stack ledger](../../../../adr/tech-stack.md). Backends add **no package**.

## Proposed packages

| ID | Package / asset | Workspace | Status proposed | Version (exact) | Licence | Released / age on 2026-12-07 | Runtime | Size | Replaces |
|---|---|---|---|---|---|---|---|---|---|
| DEP-EP-01 | `pdfmake` | `frontend` (dependency) | approve + install | **0.3.15** (owner-named) | MIT | 2026-11-20 / 17 days (latest 0.3.16, 2026-12-04, bug fixes only) | browser build `build/pdfmake.js` (`browser` field); Node entry unused | `pdfmake.min.js` 860 KB, **≈ 306 KB gzip**, lazy chunk only; do **not** import `build/vfs_fonts.js` (Roboto, 835 KB / ≈ 459 KB gzip) | the 17 `window.print()` + hidden-HTML print views |
| DEP-EP-02 | `write-excel-file` | `frontend` (dependency) | approve + install | **4.1.1** | MIT | 2026-06-08 / 6 months (4.1.2–4.1.7 published 2026-12-05/06, < 14 days) | `write-excel-file/browser` (zips in a blob-URL Web Worker via fflate) | bundle `write-excel-file.min.js` 69 KB, **≈ 19 KB gzip** + fflate | nothing (every Excel button is disabled today; no xlsx / exceljs / sheetjs / CSV code exists) |
| DEP-EP-03 | `read-excel-file` | `frontend` | **approved-for-future, not installed** | 9.3.20 (re-check at first use) | MIT | 2026-11-19 / 18 days | `read-excel-file/browser` or `/web-worker` | ≈ 14 KB gzip + deps | nothing: no page imports Excel (0 file inputs accept spreadsheets; only image uploads exist) |
| DEP-EP-04 | Code 128 encoder | `frontend` | **no package** (agrees with ui-spec: in-house SVG) | — | — | — | browser | negligible | — |
| DEP-EP-05 | IBM Plex Sans Thai WOFF (Regular, Medium, SemiBold) + `LICENSE.txt` (**delta to ui-spec DEP-EP-05 "TTF"**: the npm-published IBM package ships WOFF / WOFF2 only, with an integrity hash; fontkit reads WOFF — verified in the spike; TTF from the IBM GitHub release is an acceptable alternative if the visual check finds a WOFF-specific defect) | `frontend/public/fonts/ibm-plex-sans-thai/` (static asset, **no npm dependency**) | approve; copy files | from `@ibm/plex-sans-thai@1.1.0` `fonts/complete/woff/` | OFL-1.1 | 2024-11-11 | fetched same-origin on first PDF, registered in pdfmake VFS | 53.5 + 54.9 + 55.3 KB ≈ **164 KB** (WOFF is already compressed) | app font is the same family via `next/font/google` (WOFF2 unicode-range subsets, unusable by pdfkit) |

Transitive packages (resolved by `npm install --ignore-scripts` of the three packages in a scratch
folder, 23 packages): pdfkit 0.21.0, fontkit 3.0.0, brotli 2.2.0, dfa 2.0.0, restructure 3.0.2,
unicode-properties 2.0.2, unicode-trie 3.0.0, linebreak 2.2.0, png-js 3.0.0, @noble/hashes 2.5.0,
@noble/ciphers 2.4.0, @pdfmake/svg-to-pdfkit 0.2.0, xmldoc 2.0.3, sax 1.6.1 (BlueOak-1.0.0), fflate 0.8.4;
read-excel-file adds saxen 11.2.0, unzipper-esm 0.13.3, worker-f 0.1.26, graceful-fs 4.2.12
(BlueOak-1.0.0), node-int64 0.4.0. All MIT or BlueOak-1.0.0 (permissive). No install scripts needed.

## Evidence

- npm registry (2026-12-07): `npm view` versions, licences, publish times; tarballs inspected with
  `npm pack` (sizes above measured with gzip -c).
- `npm audit --omit=dev` on the three packages: **0 vulnerabilities**.
- GitHub advisory database (`/advisories?ecosystem=npm&affects=`): pdfmake GHSA-wp52-r2fp-4vmr and
  GHSA-rj3r-r7hh-jxfq (high) affect `< 0.3.6` / `< 0.3.0-beta.17` only → 0.3.15 not affected. fflate
  GHSA-px8p-9vwx-vf98 (medium) affects `< 0.8.3` → lockfile must resolve fflate ≥ 0.8.3 (write-excel-file
  declares `^0.8.2`; current resolution 0.8.4). pdfkit, fontkit, xmldoc, write-excel-file, read-excel-file,
  unzipper-esm, worker-f, saxen: none.
- Spike (scratch folder, Node 24, not committed): pdfmake 0.3.15 with IBM Plex Sans Thai WOFF rendered Thai
  text, word-segmented with `Intl.Segmenter("th")` + U+200B, and embedded the font subset (font name
  present in the PDF). 1,000-row A4 landscape table: 0.64 s, 190 KB PDF, +79 MB RSS; 5,000 rows: 2.37 s,
  0.9 MB, +228 MB. write-excel-file 4.1.1: 5,000 rows 0.22 s / +30 MB, 20,000 rows 0.70 s / +61 MB; the
  cell `"=SUM(A1)"` was written as a string (0 `<f>` formula elements); read-excel-file 9.3.20 read it back
  as text. **Tone-mark placement was not visually verified** → frontend fixture + manual check
  (testing UT-EP-03); fallback font per Q-EP-13.
- pdfmake 0.3.15 browser specifics checked in source: `OutputDocumentBrowser.print()` opens a new window
  with a blob URL (popup-blocker sensitive) — the ui-spec uses `getBlob()` + own iframe instead;
  `URLResolver` fetches http(s) resources unless `setUrlAccessPolicy` denies them.

## Not chosen

- `exceljs` (platform spec choice for server streaming; Node-oriented, larger), SheetJS `xlsx`
  (npm package frozen at 0.18.5 with known advisories; newer builds only from the vendor CDN),
  `jspdf` / `html2canvas` (owner named pdfmake), Puppeteer / Chromium (forbidden by platform spec §3.5).
- `@fontsource/ibm-plex-sans-thai` (WOFF/WOFF2 split by unicode-range; would need several files per
  weight) and `next/font` outputs (hashed WOFF2 subsets).

## Ledger rows for the parent (`document/adr/tech-stack.md`, integration-owned)

| Package / workspace | Status | Purpose / feature / revision | Official evidence / alternatives | Bundle / host cost | ADR / review bundle | Owner approval evidence | Installed version |
|---|---|---|---|---|---|---|---|
| `pdfmake` in `frontend` | proposed | Client-side PDF for every Export / Print preview; `export-print` SA rev 1 / UI rev 1, DEP-EP-01 | [npm](https://www.npmjs.com/package/pdfmake), [docs](https://pdfmake.github.io/docs/), MIT; advisories only < 0.3.6; alternatives jsPDF, server pdfkit worker | Lazy chunk ≈ 306 KB gzip; browser CPU/RAM only; no host cost | [ADR-0066](0066-client-side-export-print-pdfmake-excel.md), [bundle](../apps/backend/shared/export-print/dependencies.md) | none | — (0.3.15 exact proposed) |
| `write-excel-file` in `frontend` | proposed | Client-side XLSX for every Excel button; DEP-EP-02 | [npm](https://www.npmjs.com/package/write-excel-file), MIT; fflate ≥ 0.8.3 required; alternatives ExcelJS, SheetJS | Lazy chunk ≈ 19 KB gzip + fflate; blob-URL worker | ADR-0066 | none | — (4.1.1 exact proposed) |
| `read-excel-file` in `frontend` | proposed (approved-for-future, not installed) | Future Excel imports; DEP-EP-03; no consumer in rev 1 | [npm](https://www.npmjs.com/package/read-excel-file), MIT | none until used | ADR-0066 | none | — |
| IBM Plex Sans Thai WOFF assets in `frontend/public/fonts/ibm-plex-sans-thai/` | proposed | Thai font embedded in PDFs; DEP-EP-05 | [@ibm/plex-sans-thai](https://www.npmjs.com/package/@ibm/plex-sans-thai) OFL-1.1 (copied files, not a dependency) | ≈ 164 KB static, fetched on first PDF | ADR-0066 | none | — |

## Other effects

- No backend package, manifest, lockfile, Prisma schema, migration, Dockerfile, Compose, Nginx or workflow
  change. Frontend Docker build context already includes `frontend/public/`.
- Shared files needing parent serialization: `frontend/package.json`, `pnpm-lock.yaml`,
  `document/adr/tech-stack.md`, `backend-api-master/src/master/router.ts`,
  `backend-api-inventory/src/app.ts`.
- Infra: none (no container/image/network/storage change; no CSP exists — future CSP needs `blob:` in
  `frame-src`, `worker-src`, `img-src` and `data:` in `img-src`). DevOps: none (no variable or
  check change; `pnpm install --frozen-lockfile` covers the new lockfile entries).
