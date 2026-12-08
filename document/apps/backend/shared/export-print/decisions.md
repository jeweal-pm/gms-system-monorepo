# SA decisions: Export / Print preview, PDF and Excel, SA revision 1

- Feature ID / SA revision / source UI: `export-print` / **1** / UI revision 1 ([ui-spec](../../../frontend/export-print/ui-spec.md), [data-fetching](../../../frontend/export-print/data-fetching.md) R-EP-1…7, [open-questions](../../../frontend/export-print/open-questions.md) Q-EP-01…20; **pending-review**, written in parallel; source images `337.png`…`361.png`)
- Status: **approved** (SA revision 1, owner 2026-12-07)
- Approval evidence: owner chat 2026-12-07 "อนุมัติ" (UI rev 1 + SA rev 1 + ADR-0066; all defaults Q-EP-01…20 and Q-EPS-01…11 accepted). The owner request of 2026-12-07 is a requirement, not approval.
- ADR: [ADR-0066](../../../../adr/0066-client-side-export-print-pdfmake-excel.md) (Proposed)
- Services: `backend-api-master` (print context, logo query, 9 Daybook documents, 4 reports) and `backend-api-inventory` (6 Daybook documents, 6 report reads). Shared bundle because one rule set applies to both; each service keeps its own schema, helper and routes ([architecture](architecture.md)).
- Bundle: this file, [architecture](architecture.md), [api-contract](api-contract.md), [authorization](authorization.md), [database-diagram](database-diagram.md), [sequence-diagram](sequence-diagram.md), [error-handling](error-handling.md), [dependencies](dependencies.md), [testing](testing.md). Main flow: `document/diagram/export-print-flow.md` (ui-spec). TODO: [task/todo/export-print.md](../../../../task/todo/export-print.md) "Backend items" and "Dependencies".
- Inspected (2026-12-07, branch `fix/04-12-26-ui` at 128bf5b): `frontend/package.json`; `grep window.print|xlsx|exceljs|csv|Blob|Excel` over `frontend/src` (17 `window.print()` sites, every Excel button disabled, no import UI, no CSV/Excel library); `frontend/src/app/layout.tsx` (IBM Plex Sans Thai via `next/font/google`, WOFF2 subsets only); `frontend/next.config.ts` and `docker/nginx/gms-dev.conf` (no CSP / frame headers); `frontend/src/lib/master-trpc.ts` (`httpBatchLink`); `backend-api-master/src/{master/router.ts, master/authorization.ts, company-profile/*, document-setup/*, quotation/quotation.service.ts, trade-document/memo-outstanding.schemas.ts, os-payable/os-payable.schemas.ts}`; `backend-api-inventory/src/{app.ts, platform/auth/principal.ts, modules/*/routes.ts, modules/reports/**}`; both `prisma/schema.prisma` (line tables, `submitted_by_name` on all 15 headers, `line_count` on some); `backend-api-auth/src/permission/catalog.ts` (PRINT / EXCEL on every document and report leaf); `document/gms-platform-spec.md` §3.5, §5, §8.6–8.7, §10; `infra/capacity.md`. npm registry + GitHub advisory API + a local spike (see [dependencies](dependencies.md#evidence)).

## Owner requirement (2026-12-07, via the parent)

1. Every print (transaction documents, Daybook report, outstanding / report pages) opens an Export / Print preview first, then prints / saves as PDF generated with **pdfmake@0.3.15** ("dfmake" is a typo).
2. Every Excel feature uses **write-excel-file** (export) and **read-excel-file** (import).
3. Keep server work minimal; generation stays client-side.

## Decisions

| ID | Decision | Answers |
|---|---|---|
| SA-EP-01 | PDF and XLSX are generated **in the browser**. No Next.js server code, API or worker generates files; nothing is stored. Scoped exception to platform spec §3.5 / §5 / §8 / §10 for interactive exports inside the caps (SA-EP-11). | R-EP-1, Q-EP-01 |
| SA-EP-02 | Install `pdfmake@0.3.15` and `write-excel-file@4.1.1` (exact) in `frontend` only. `read-excel-file@9.3.20` = approved-for-future, **not installed** (no consumer; Q-EP-14). | R-EP-1 |
| SA-EP-03 | Thai font: IBM Plex Sans Thai **WOFF** Regular / Medium / SemiBold (OFL-1.1) from `@ibm/plex-sans-thai@1.1.0` `fonts/complete/woff/`, vendored to `frontend/public/fonts/ibm-plex-sans-thai/` with its licence; no npm dependency; no Roboto `vfs_fonts`. Medium and SemiBold are separate pdfmake families (pdfmake has only normal / bold / italics / bolditalics per family). | Q-EP-13, F-08 |
| SA-EP-04 | Load libraries and fonts only on first modal open / Excel click via `import()`; one module-level promise per session; `pdfmake.setUrlAccessPolicy(() => false)`; images passed as downscaled data URLs; no remote fetch by pdfmake. | S-02, security |
| SA-EP-05 | New master read `printContext.get({ target })`: company header fields + (transaction target) Document Setup name and declaration. Needs `<target>:PRINT`. | R-EP-2, Q-EP-06, Q-EP-09 |
| SA-EP-06 | Logo GET `/api/v1/company-profile/logo` accepts optional `for=<target>`; allowed with `company-profile:VIEW` (unchanged) **or** `<target>:PRINT`. | R-EP-2 |
| SA-EP-07 | V1 document prints use the page's loaded `get` (party name / address snapshots, ship-to snapshot, totals, lines, photos). **No backend change.** No source → hidden: payment term, delivery, terms & conditions, branch, party contact ("Attn"). "Sales" = `submittedByName` when present. | R-EP-3, Q-EP-07 |
| SA-EP-08 | New read `printDetail` on the 15 Daybook documents (ids 1–100, ≤ 2,000 lines) returning a normalized header + line shape; VIEW **and** PRINT. Amends ADR-0065 point 5 (the Summary print keeps using list rows). | R-EP-5, F-05 |
| SA-EP-09 | New export read beside each of the 10 report reads: same filters / sort, `limit` 1–5,000, one call of the existing report query with an internal page size `limit + 1`; returns `rows`, `total`, `truncated`. Memo-outstanding exports add the outstanding items of the returned memos (≤ 5,000). VIEW **and** (PRINT **or** EXCEL). | R-EP-4, F-04 |
| SA-EP-10 | Setup list Excel reuses the existing keyset list reads sequentially (≤ 1,000 records, ≤ 20 calls of 50). User & Permission list is an auth-service read and follows the same rule. No backend change. | R-EP-7, Q-EP-15 |
| SA-EP-11 | Caps (UI and server agree): PDF ≤ 1,000 table rows, ≤ 300 photos; Excel ≤ 5,000 rows; Daybook ≤ 100 documents, ≤ 2,000 lines; setup list export ≤ 1,000 records. The UI checks the known total before calling; the server enforces its own bound. | Q-EP-11 |
| SA-EP-12 | Server enforcement: the new reads check grants before validation and before any query. Prints / exports of already-loaded data keep the frontend PRINT / EXCEL gate (data already authorized by VIEW). | R-EP-6, S-08 |
| SA-EP-13 | No schema change, migration, container, image, Nginx route, variable or CI change. Future CSP must allow `blob:` for `frame-src`, `worker-src` and `img-src` (plus `data:` for `img-src`). | infra / devops |
| SA-EP-14 | XLSX safety: cells are typed values (numbers as numbers with a number format; strings as strings). Never use the library's formula type for user data. CSV is not produced (platform §8.7 CSV rules do not apply). | security |

## Mapping of the ui-spec needs

| Need | Answer | Contract |
|---|---|---|
| R-EP-1 ADR + packages | ADR-0066; SA-EP-01…04 | [dependencies](dependencies.md) |
| R-EP-2 print context | `printContext.get` + logo `?for=` | [api-contract §1–2](api-contract.md#1-printcontextget-master-trpc) |
| R-EP-3 document print fields | existing `get` only; missing fields hidden (Q-EPS-02/03/04) | none |
| R-EP-4 report "all that match" | 10 export reads | [api-contract §4](api-contract.md#4-report-export-reads) |
| R-EP-5 Daybook detail | 15 `printDetail` reads | [api-contract §3](api-contract.md#3-printdetail-15-daybook-documents) |
| R-EP-6 EXCEL enforcement | server-side on new reads only | [authorization](authorization.md) |
| R-EP-7 setup list export | existing list reads, client paging ≤ 1,000 | none |

## Owner questions (defaults used by this revision)

| ID | Question | Default |
|---|---|---|
| Q-EPS-01 | Generate files in the browser (exception to platform spec §5/§8/§10) instead of a server worker? | **Yes**, within the caps; server jobs only by a later ADR if larger exports are needed. |
| Q-EPS-02 | "Sales" and Daybook "by user": no creator-name column exists (only user ids). Use the stored `submitted_by_name` snapshot (null for documents saved while approval was OFF)? | **Yes**; show nothing when null. Alternative: add `created_by_name` snapshot columns to 15 tables (migration in 2 services, new rows only) — a separate SA revision. |
| Q-EPS-03 | Payment term, Delivery, Terms & conditions, party contact ("Attn") have no stored source on documents. | **Hidden** in revision 1 (matches Q-EP-07). |
| Q-EPS-04 | Branch / "Head office" on the company header. | **Omitted** until Company Profile has a branch field (matches Q-EP-06). |
| Q-EPS-05 | Install `read-excel-file` now? | **No**: approved-for-future; installed with the first import feature. |
| Q-EPS-06 | pdfmake version | **0.3.15 exact** as named (0.3.16 exists, 3 days old, no security fix). |
| Q-EPS-07 | write-excel-file version | **4.1.1 exact** (newest ≥ 14 days old; six releases 4.1.2–4.1.7 on 2026-12-05/06 are too new). Re-check before install; take a newer one only if ≥ 14 days old at install. |
| Q-EPS-08 | Font format | **WOFF** (vendored, ≈ 160 KB for 3 weights); TTF only if the visual check finds a WOFF-specific defect. |
| Q-EPS-09 | Should report exports (`limit` ≤ 5,000) also require PRINT/EXCEL server-side? | **Yes**, VIEW and (PRINT or EXCEL). |
| Q-EPS-10 | Memo-outstanding "All memos that match" with Show subtasks: include stone items? | **Yes**, items of the returned memos in the same call, ≤ 5,000, else `EXPORT_TOO_LARGE`. |
| Q-EPS-11 | Setup list Excel cap: ui-spec Q-EP-15 proposes 5,000 records; the existing list reads page 50 at a time (`LIST_LIMIT_MAX = 50`), so 5,000 would be 100 sequential calls. | **1,000 records** (≤ 20 calls, no backend change). If the owner needs 5,000, add a setup list export read in a later SA revision. |

## Deltas to the parallel ui-spec (UI revision 1) for its next pass

| ui-spec item | SA revision 1 answer |
|---|---|
| DEP-EP-05 / F-08 / FE-EP-001 "IBM Plex Sans Thai **TTF**" | **WOFF** files from `@ibm/plex-sans-thai@1.1.0` (same path `frontend/public/fonts/ibm-plex-sans-thai/`); TTF only as fallback (Q-EPS-08) |
| R-EP-3 "created-by name, payment term, delivery, terms source, contact" | No backend change; hidden or `submittedByName` (Q-EPS-02/03) |
| R-EP-5 "created-by name and time" | `createdAt` + `submittedByName` (nullable) |
| R-EP-7 cap 5,000 | 1,000 with existing list reads (Q-EPS-11) |
| R-EP-4 "count first" | No separate count call: the page read already returns `total`; the export read returns `total` again |
| S-05 print | Use `getBlob()` + own iframe (pdfmake's `print()` opens a popup window) — as the ui-spec already says |
| FE-DB / daybook-filters | ADR-0065 point 5 amended only for the Detail report; the Summary list-row print path is not needed once V3 replaces it |
