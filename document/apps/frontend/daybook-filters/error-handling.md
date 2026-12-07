# Error handling: daybook-filters (UI revision 1)

Status: **pending-review**. Error codes from the SA contract (pending); existing mappings reused.

| Case | UI |
|---|---|
| List / counts load fails | Existing `daybookLoadError` text in the list area (e.g. "Couldn't load quotations."); filters and chips stay usable; chips show no counts |
| Load more fails | Inline "Couldn't load more. Try again." under the list, button stays |
| Validation error on filters (should not happen) | Treated as load error; filters reset to defaults on next open |
| Print rows fail | Toast "Couldn't prepare the report. Try again."; selection kept |
| Some ids missing in print result | Print the rest; toast "{k} document(s) could not be printed." |
| No PRINT grant (server says denied) | Toast "You don't have permission to print this report."; selection UI hidden after access refetch |
| Over 100 selected | Prevented in UI (S-07); server rejects > 100 as validation error → same toast as print failure |
| Transient (busy / network) | `retryTransient` as today |
