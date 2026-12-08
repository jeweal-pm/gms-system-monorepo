# Conventions: daybook-filters (UI revision 1)

Status: **pending-review**.

- Shared code lives in `frontend/src/features/trade-document/daybook/` (new folder): `model.ts` (period ranges, chip ↔ status mapping, selection reducer, print row formatting — pure), `daybook-panel.tsx` (panel UI), `daybook-filters.tsx` (filter row + chips), `daybook-print.tsx` (print content), `rail-layout.tsx` (inline slot + 40 px rail + < xl overlay fallback), `empty-icon.tsx`. `document-api.tsx` keeps re-exporting `DocumentDaybook` / `daybookState` so call sites change minimally.
- Each page provides a small config: `{ type, leaf, menu, plural, partyKind: "customer" | "vendor" | null, partyOptions, hasGrandTotal, href }`.
- Filter state hook `useDaybookFilters()` returns `{ filters, setFilters, selection, … }`; held in the page component (not the URL, not storage).
- Dates: list `dd/mm/yy`, print `dd/mm/yyyy`; Asia/Bangkok for period boundaries.
- Plurals: "1 document" / "n documents"; "n selected".
- English UI text only; no new i18n mechanism.
- Remove stale "Active / Deleted (FE-SD-001)" comments when touching those files.
