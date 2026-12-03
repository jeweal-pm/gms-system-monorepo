# Error handling: os-receivable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). Read-only page: no form submission errors.

| Case | Behaviour / text |
|---|---|
| No VIEW on `outstanding-receivable` (client grant or `PERMISSION_DENIED`) | Standard no-access card: "You don't have access to O/S Receivable." |
| List / summary load failure | Inline banner "Couldn't load O/S Receivable. Try again." + Retry; previous data stays visible while refetching (keep previous data) |
| Options load failure | Customer filter shows "Couldn't load customers." + Retry inside the popover; the list still loads |
| Expansion load failure | Inside the open row: "Couldn't load receivables." + Retry |
| Report busy / rate-limited (if SA reuses the report guard) | Banner "The report is busy. Try again in a moment." + Retry |
| Invalid URL params (bad date, unknown sort, page > 200) | Fall back to defaults silently (C Aging Stock `parseListState`) |
| Date range Start after Due, or > 366 days | Inline problem text under the range, no request sent: "Start must be on or before Due." / "Choose a range of 366 days or less." |
| Empty, no filters | "No sales waiting for payment." |
| Empty with filters | "No sales match these filters." + Clear filters |
| Foreign Sale without a rate | Row values in the sale currency + red "No exchange rate"; excluded from totals with the Total-row caption |
| Link target without grant | Plain text instead of a link (no error) |
| Print with nothing visible | Print disabled |
