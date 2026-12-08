# Data fetching: export-print (UI revision 1)

Status: **pending-review**. Generation is client-side (Q-EP-01); data comes from existing reads where possible. Items marked **requires-sa** are in the [SA handoff](../../../coordination/handoffs/export-print-sa.md) (SA running in parallel — **pending**). Until SA answers, frontend uses typed fixtures in tests only.

## Existing reads reused (C)

| Need | Existing source | Notes |
|---|---|---|
| Document header + lines (V1) | The page's loaded document (`<doc>.get` / inventory `GET /<path>/:id`) already in TanStack Query | No refetch when cached; lines, photos (URLs), totals, currency, note |
| Decimal places | `useNumberFormat()` (`decimal-setup/number-format-provider.tsx`) | weight / price places |
| Current user name (Printed by) | session (`auth-client`) | |
| Report page rows / selection (V2 "page" / "selected") | the page's loaded list query + selection state; memo items via `useDocItems` | no new read |
| Report summary cards | the page's existing summary data | values reused, not recomputed |
| Daybook selection, list total, filters | daybook-filters panel state (`DaybookState`, `daybookCounts`) | "{k} of {n} documents" |
| Company logo | `GET /api/v1/company-profile/logo?v=` (same-origin REST) | converted to PNG data URL (≤ 160 px) |
| Line photos | existing same-origin photo URLs | ≤ 300 per PDF, 96 px JPEG |

## Needs (requires-sa)

| ID | Need | Proposed shape (for SA to decide) | Bounds |
|---|---|---|---|
| R-EP-1 | **ADR**: client-side PDF (pdfmake 0.3.15) / XLSX (write-excel-file) generation in the browser; package approvals; deviation from platform spec §5/§8/§10 ("no PDF/Excel generation in Next.js", ExcelJS streaming jobs) | ADR + tech-stack ledger rows (proposed) | caps of Q-EP-11 |
| R-EP-2 | **Print context**: company profile print fields (name, address lines, country, phone, email, tax ID, branch if added, logo version, bank details, show-on-invoice) + Document Setup declaration for one transaction type, readable by a user with that type's PRINT (not only Setup VIEW) | e.g. `printContext.get({ docType })` | one small object; cacheable 5 min client-side |
| R-EP-3 | **Document print fields** not in today's document reads: resolved customer / vendor name + address + contact; ship-to address text; created-by (Sales) name; payment term; delivery; terms & conditions source (Q-EP-07) — for all 15 types | extend each `get`, or one `printView` per type | one document |
| R-EP-4 | **Report "all that match"**: every matching row (and for memo outstanding, each memo's stone items) for the current filters, with a total count first to enforce the cap | per report: `count` + bounded export read (keyset pages of ≤ 200 or one capped read) | ≤ 1,000 PDF rows / ≤ 5,000 Excel rows; one request at a time |
| R-EP-5 | **Daybook detail**: for ≤ 100 selected ids of one type: doc no., date, party, status, created-by name, created time, currency, totals, and lines (stone text, lot, pcs, cts, price / unit, amount); missing / unreadable ids reported | e.g. `<router>.daybookDetail({ ids })` / `POST /<path>/daybook-detail` | ≤ 100 docs, ≤ 2,000 lines; PRINT checked server-side |
| R-EP-6 | **EXCEL grant** enforcement | SA decides whether export reads check EXCEL server-side or EXCEL stays a frontend gate (like PRINT in SA-DBK-11) | — |
| R-EP-7 | **Setup list export** (Q-EP-15): all records matching the page search for 6 master lists | reuse list endpoints with paging, or a capped export read | ≤ 5,000 |

## Client-side flow

1. Modal open → `Promise.all([loadPdfLib(), loadFonts(), loadPrintContext(), loadRows(scope)])`; `loadPdfLib` = `import("pdfmake/build/pdfmake")` once per session (module cache).
2. View-model `PrintModel` (pure) = settings + data → used by the HTML preview and by `toDocDefinition(model)` for pdfmake.
3. Page count: debounced `createPdf(def).getBuffer()` with placeholder images → count pages (S-04).
4. Print: real images → `getBlob()` → iframe print (S-05).
5. Excel: `import("write-excel-file/browser")` → `writeXlsxFile(rows, { columns, fileName })`.

No new TanStack Query caches beyond: print context (`staleTime` 5 min) and R-EP-4/5 results (`gcTime` 0 after the modal closes) so large row sets are not kept in memory.
