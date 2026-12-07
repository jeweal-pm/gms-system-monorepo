# Dependencies: daybook-filters (UI revision 1)

Status: **pending-review**. **No new package**; nothing added to the [tech-stack ledger](../../../adr/tech-stack.md).

| Need | Existing solution (installed, C) |
|---|---|
| Data fetching | `@trpc/react-query` / `@tanstack/react-query` infinite queries already used by each Daybook |
| Dropdowns / combobox | `components/ui/select-field.tsx`, `combobox-field.tsx` (or the report toolbar popovers) |
| Checkbox with indeterminate | `components/ui/checkbox.tsx` (`CheckState`) |
| Icons | `lucide-react` (`Printer`, `X`, `ChevronDown`) + local owner SVG |
| Print | `stock-card/components/print-view.tsx` `PrintFrame` / `StockCardPrintView` (portal + print isolation), as O/S Payable |
| Dates | existing formatters; Asia/Bangkok month math in `model.ts` (no date library) |

Backend: new list inputs / counts / print read are SA's design; no container, image, network, storage or Nginx change implied by this UI bundle.
