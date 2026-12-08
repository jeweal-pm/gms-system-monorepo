# Error handling: export-print (UI revision 1)

Status: **pending-review**. Messages are user-facing English (app convention).

| Case | Where | Message / behaviour |
|---|---|---|
| Library or font chunk fails to load | preview area | "Couldn't load the PDF tools. Check your connection and try again." + **Try again**; primary disabled |
| Print data read fails (R-EP-2…5), network / 5xx | preview area | "Couldn't load the data to print." + **Try again** |
| 403 on a print read | preview area | "You don't have permission to print this." primary disabled |
| Document changed / deleted since opened (404 / version) | preview area | "This document has changed. Close and reopen it to print the latest version." |
| Over cap | under ROWS / Excel toast | "Too many rows ({n}). Narrow the filters to {cap} or fewer." |
| No columns | under COLUMNS | "Choose at least one column" |
| Nothing to print | footer | "Nothing to print"; primary disabled |
| Some photos / logo failed | toolbar note | "{k} photos couldn't be loaded" — placeholders printed |
| Daybook documents missing | toast after print | "{k} document(s) could not be printed." |
| pdfmake throws during build | preview area | "Couldn't create the PDF." + **Try again**; the error is logged to the console without data |
| Iframe print blocked / unsupported | automatic | open PDF in a new tab; if pop-up blocked → toast "Your browser blocked the print window." with **Download PDF** |
| Excel build fails | toast | "Couldn't create the Excel file. Try again." |
| Cancel during build | — | fetches aborted, result discarded, no toast |

Errors never close the modal on their own; settings are kept. No error shows raw server text.
