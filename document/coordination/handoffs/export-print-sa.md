# Handoff: export-print (ui-spec → SA)

- Feature ID / UI revision: `export-print` / UI **1** (pending-review)
- SA revision / source UI revision (if applicable): none yet / 1 — an SA agent was started in parallel by the parent on 2026-12-07 for the dependency / contract side; its result is **pending**. If SA already wrote its own handoff or decisions, SA keeps those and links this file instead of duplicating it.
- From role/scope: ui-spec (documents only)
- To role/scope / parent integration owner: sa; parent owns `document/adr/tech-stack.md`, `document/task/index.md`, `document/task/frontend-latest.md`
- Exact TODO IDs and source documents: FE-EP-001 (packages), FE-EP-006 (R-EP-2/3), FE-EP-008 / FE-EP-010 (R-EP-4/6), FE-EP-009 (R-EP-5), FE-EP-011 (R-EP-7) in [todo/export-print.md](../../task/todo/export-print.md); [ui-spec](../../apps/frontend/export-print/ui-spec.md), [inventory](../../apps/frontend/export-print/inventory.md), [data-fetching](../../apps/frontend/export-print/data-fetching.md), [dependencies](../../apps/frontend/export-print/dependencies.md), [open-questions](../../apps/frontend/export-print/open-questions.md), [flow](../../diagram/export-print-flow.md)
- Approval status, approved revision, and owner evidence: none (owner request 2026-12-07 is a requirement, not approval)
- Required contract / diagrams / ADRs:
  - **R-EP-1 ADR**: client-side (browser) PDF with `pdfmake@0.3.15` and XLSX with `write-excel-file` (record `read-excel-file`), lazy-loaded and capped; reconcile with `gms-platform-spec.md` §3.5/§5/§8.7/§10 ("no PDF/Excel generation in Next.js", heavy jobs in the worker, ExcelJS streaming). Add the three ledger rows drafted in [dependencies](../../apps/frontend/export-print/dependencies.md) ("Ledger rows" section).
  - **R-EP-2** print context (company profile print fields + Document Setup declaration per type) readable with the type's PRINT grant; optional branch field (Q-EP-06); report declarations (Q-EP-09).
  - **R-EP-3** document print fields for 15 types: resolved party / ship-to text, created-by name, payment term, delivery, terms & conditions source (Q-EP-07).
  - **R-EP-4** report "all that match" for R1–R10: count + bounded read (≤ 1,000 PDF / ≤ 5,000 Excel rows), memo items included for outstanding reports.
  - **R-EP-5** Daybook detail: ≤ 100 ids of one type → document header (incl. created-by name and time, currency, totals) + lines; ≤ 2,000 lines; PRINT checked; missing ids reported. This replaces the row-only print of daybook-filters SA-DBK-11 (no endpoint) for the new detail layout.
  - **R-EP-6** EXCEL grant: server check or frontend gate.
  - **R-EP-7** setup list export reads (6 master lists, cap 5,000).
- Dependency ledger entries and installation status: proposed only; nothing installed
- Allowed code/document paths: SA documents under `document/apps/backend/**`, `document/adr/**` (new ADR), Backend items section of `document/task/todo/export-print.md`; no application code
- Integration-owned changes: `document/adr/tech-stack.md` rows; later `frontend/package.json`, `pnpm-lock.yaml`
- Infra service bundle/revision…: none expected (no container / image / network / storage change; fonts are static frontend files)
- DevOps pipeline…: none expected
- Resource budget / capacity impact (4 GB RAM / 2 vCPU total): generation in the user's browser; server load = bounded reads (R-EP-4/5) — SA sets page size / statement bounds
- Expected output and acceptance criteria: SA bundle + ADR answering R-EP-1…7 with bounds and permission checks; Backend items BE-EP-* in the central TODO
- Verification completed / not run: documents only; no code or tests run
- Blocking item, if any: FE-EP-001 waits for the ADR / package approval; FE-EP-006/008/009/010/011 wait for their R items
- Resume action and destination: owner reviews UI rev 1 + SA bundle → backend → frontend
- Corrective work ID / root-cause ledger link: n/a
- Existing pass limit / allocated passes / active pass: n/a
- Changed evidence, contract, or prerequisite justifying this handoff: new owner request and designs 337–361 (2026-12-07)
- Concrete receiving-role output / next fact needed: contract names and bounds for R-EP-2…7; ADR decision on R-EP-1
- Stop reason / terminal outcome / explicit extension evidence, if any: n/a

## SA response (SA revision 1, 2026-12-07, pending-review)

- ADR: [ADR-0066](../../adr/0066-client-side-export-print-pdfmake-excel.md) (Proposed). Bundle: [decisions](../../apps/backend/shared/export-print/decisions.md) SA-EP-01…14, [api-contract](../../apps/backend/shared/export-print/api-contract.md), [dependencies](../../apps/backend/shared/export-print/dependencies.md) (incl. tech-stack ledger rows for the parent), [authorization](../../apps/backend/shared/export-print/authorization.md), [testing](../../apps/backend/shared/export-print/testing.md). TODO: "Backend items" BE-EP-001…007 and "Dependencies" DEP-EP-01…06 in [todo/export-print.md](../../task/todo/export-print.md).
- R-EP-1 browser generation (caps as Q-EP-11); R-EP-2 `printContext.get` + logo `?for=`; R-EP-3 no backend change (hidden fields, `submittedByName`); R-EP-4 10 export reads (`limit ≤ 5,000`); R-EP-5 15 `printDetail` reads (≤ 100 ids, ≤ 2,000 lines); R-EP-6 server checks on new reads only; R-EP-7 existing list reads, cap 1,000.
- Deltas for ui-spec: font **WOFF** (not TTF) from `@ibm/plex-sans-thai@1.1.0`; setup list export cap 1,000 (Q-EPS-11); no separate count call. Owner questions Q-EPS-01…11 with defaults in decisions.
- Infra / devops: none. No migration. Approval: none yet.
