# Conventions: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). Follows [architecture.md](../architecture.md) and the shipped Aging Stock feature layout (C).

- Feature folder `frontend/src/features/os-receivable/`: `types.ts` (contract types), `model.ts` (route, menu key, URL state parse / serialise, sort keys, texts, pure formatters for due captions), `api.ts` (inventory-client calls + hooks + access hook), `view-prefs.ts`, `components/{os-receivable-list-page,os-receivable-table,receivable-rows,print-view,view-panel}.tsx`.
- Route file `frontend/src/app/(app)/account/account-outstanding/receivable/page.tsx` renders `TabPage` "O/S Receivable" (C pattern).
- Reuse, do not copy: `stock-card/components/parts.tsx` (`SearchBox`, `DateRange`, `ToolIcons`, `SortTh`, `EmptyCard`, `ErrorBanner`, `TableSkeleton`), memo-outstanding-vendor `Pager` and party popover, `partner/hooks` `useDebouncedSearch`. Generalise a shared part only with no behaviour change for its existing users and with their tests passing.
- Names: menu key / nav id `os-receivable`, permission leaf `outstanding-receivable`, storage key `gms.os-receivable.view.v1`, query keys `["os-receivable", …]`.
- Texts in English, sentence case; dates `dd/MM/yy` in the table (D), `dd/MM/yyyy` in print; Asia/Bangkok.
- Shared files (`frontend/src/features/home/navigation.ts`, Home card) are edited only through the parent integration owner.
