# Conventions: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). Follows [architecture.md](../architecture.md) and the shipped O/S Receivable feature layout (C).

- Feature folder `frontend/src/features/os-payable/`: `types.ts`, `model.ts` (route, menu key, URL state, sort keys, texts, due-caption formatter), `api.ts` (client calls + hooks + access hook), `view-prefs.ts`, `components/{cells,filters,os-payable-list-page,os-payable-table,payable-rows,print-view,view-panel}.tsx`.
- Route `frontend/src/app/(app)/account/account-outstanding/payable/page.tsx` renders `TabPage` with breadcrumbs Home › Account Outstanding › O/S Payable.
- Reuse, do not fork silently: O/S Receivable components may be generalised into a shared part (e.g. `features/account-outstanding/**` or parameterised props) **only** with no behaviour change for O/S Receivable and its tests passing; otherwise copy into `features/os-payable/` with mapped names. Shared parts already reused by O/S Receivable stay as they are (`stock-card/components/parts.tsx`, memo-outstanding-vendor `Pager` / party popover, `useDebouncedSearch`).
- Names: nav id `os-payable`, permission leaf `outstanding-payable`, storage key `gms.os-payable.view.v1`, query keys `["inventory","os-payable",…]` (or the SA-chosen keys, Q-OP-23).
- Terms: Purchase / purchase no., Vendor, Payable, **Paid** (never "Received").
- English, sentence case; `dd/MM/yy` table, `dd/MM/yyyy` print; Asia/Bangkok.
- Shared files (`frontend/src/features/home/navigation.ts`, `frontend/src/features/notifications/api.ts`, Home card) are edited only through the parent integration owner.
