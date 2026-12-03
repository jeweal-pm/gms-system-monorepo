# Design system: payable (UI revision 2)

Values are pixel estimates from the 1920 × 1080 screenshots (D) mapped to existing tokens (C: [design-system-template](../template/design-system-template.md) and the trade-document pages). **No new tokens.** Font family cannot be proven from a screenshot; the app font is kept.

| Use | Value (D) | Token / existing class (C) |
|---|---|---|
| Page background | `#F9F9F9` | trade-document page bg |
| Card | white, radius 8, no shadow, 24 px padding | existing card |
| Primary button (Save, Edit, Send to approve) | `#0E5E63`, white, 36 px, radius 6 | `Button` primary; disabled Edit is the existing pale primary |
| Dark button (Outstanding Payable) | `#1C252E` | `Button variant="dark" size="sm"` |
| Danger (Delete, remove icon, overdue, error) | `#E74C50` / `#DF1016` | existing danger colours |
| Status badge | Draft grey, Pending / Revise orange, Approved green, Rejected red | `FLOW_STATUS_LABELS` (C) |
| Grand Total card | bg `#1C252E`, 80 px, radius 8, label 16/500, amount 32/600 tabular, unit 16/500 | `SummaryValue` Grand Total block |
| Table head | bg `#EEF0F2`, caps 13/500, 56 px | `gms-table-head` |
| Total row | bg `#F4F6F8`, weight 500 | existing total row |
| Original-currency line | 12 px secondary under the company-currency amount, e.g. "1,200.00 USD @ 34.00" | existing secondary text |
| Error row | bg `#FDECEC`, input border `#DF1016`, message 12 px `#DF1016` | existing field error |
| Split status — warning | border `#F5A524`, bg `#FFF8E6`, text `#B76E00`, bar `#F5A524` on `#EEF0F2`, 4 px | existing warning `Alert` |
| Split status — error | border `#DF1016`, bg `#FDECEC`, bar `#DF1016`, amount bold red, body 12 px red (D 15/20) | existing danger `Alert` |
| Action link ("Add 10,800.00 to …", "Use the Grand Total (…)") | `#0E5E63`, 12/500 | link-button |
| Muted line ("or lower / raise Paid in the table") | 12 px secondary | existing secondary text |
| Lock notice | bg `#F6F7F8`, dashed border `#E3E6EA`, 12 px, lock icon | existing muted notice |
| Slip chip | 1 px `#E3E6EA`, radius 6, thumb 32 × 32, name 12/500, meta 10 px muted "441 KB • Click to preview" | new, from existing tokens |
| Toast success / error | dark `#1C252E` with green check / red `#DF1016` with alert icon, top-right, × | `Toast` |
| Typography | body 14, labels 12/500, document number 24/600, section titles 16/500 | existing app type scale |
| Divider | 1 px `#E3E6EA` | existing border token |
| Icons | Printer, FileSpreadsheet, Copy, RefreshCw, Plus, Pencil, Trash2, Paperclip, Lock, MinusCircle, X, Calendar, ChevronDown | lucide-react (installed) |
