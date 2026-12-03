# Error handling: os-payable (UI revision 1)

Status: **approved** 2026-12-03 (UI rev 1). Read-only page; mirrors [O/S Receivable error handling](../os-receivable/error-handling.md).

| Case | Behaviour / text |
|---|---|
| No VIEW on `outstanding-payable` (client grant or `PERMISSION_DENIED`) | No-access card: "You don't have access to O/S Payable." |
| List / summary load failure | Banner "Couldn't load O/S Payable. Try again." + Retry; previous data kept while refetching |
| Options load failure | Vendor popover: "Couldn't load vendors." + Retry; list still loads |
| Expansion load failure | In the open row: "Couldn't load payables." + Retry |
| Report busy (`OS_PAYABLE_BUSY`, per SA) | "The report is busy. Try again in a moment." + Retry |
| Timeout (`OS_PAYABLE_TIMEOUT`, per SA) | "Took too long. Narrow the search or filters." |
| Invalid URL params | Fall back to defaults silently |
| Start after Due / > 366 days | Inline, no request: "Start must be on or before Due." / "Choose a range of 366 days or less." |
| Empty, no filters | "No purchases waiting for payment." |
| Empty with filters | "No purchases match these filters." + Clear filters |
| Foreign Purchase without a rate | Purchase-currency values + red "No exchange rate"; excluded from totals, Total caption "Excludes {n} purchase(s) without an exchange rate" |
| Link target without grant | Plain text |
| Print with nothing visible | Print disabled |
