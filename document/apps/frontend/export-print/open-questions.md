# Open questions: export-print (UI revision 1)

Status: **pending-review**. Every question has a proposed default that the spec and TODO already use; the owner can accept all defaults with one answer. The owner request of 2026-12-07 (preview before every print, PDF with pdfmake@0.3.15, Excel with write-excel-file / read-excel-file everywhere) is a requirement, not approval.

| ID | Topic | Proposed default | Affects |
|---|---|---|---|
| Q-EP-01 | Where the PDF / Excel is generated | **In the user's browser** with the named libraries, lazy-loaded, bounded by caps (Q-EP-11). Needs an SA ADR because `gms-platform-spec.md` §5/§8/§10 assumes server jobs and ExcelJS (R-EP-1). | all |
| Q-EP-02 | Excel button behaviour | Direct `.xlsx` download (no modal) using the remembered COLUMNS; rows = selected rows if any, else all that match (cap 5,000); documents = the whole document. Alternative: open the same modal with an "Export Excel" button. | FE-EP-010 |
| Q-EP-03 | Remember settings | COLUMNS / INCLUDE / PAPER remembered per user per print target in this browser (`localStorage`); ROWS not remembered; Reset restores the design defaults. Alternative: server-side user preferences (needs SA). | FE-EP-002 |
| Q-EP-04 | "Selected rows only" option (not in the design) | Add it as the first ROWS option, shown only when rows are ticked, and default to it then (keeps today's "Print selected rows" behaviour). | FE-EP-008 |
| Q-EP-05 | Columns per document family / report | As in the ui-spec tables (T1–T4; the report's own table columns); a column a type lacks is not offered; the identity column (Stone / Memo / Doc No.) can't be unchecked. | FE-EP-006/008 |
| Q-EP-06 | "Head office" / branch on the company header | Omit the branch until Company Profile has a branch field (Thai tax documents usually need "สำนักงานใหญ่ / สาขา" — SA may add it). | R-EP-2 |
| Q-EP-07 | Payment term, Sales, Delivery, Terms & conditions (in the design, not in the document data) | Print a row only when the data exists: Payment term from the customer / vendor credit term, Sales = the document's creator, Delivery and Terms & conditions **hidden** until SA defines a source. | R-EP-3, FE-EP-004 |
| Q-EP-08 | Party label per type | Quotation "QUOTATION TO"; other customer documents "CUSTOMER"; vendor documents "VENDOR"; stock documents none. | FE-EP-004 |
| Q-EP-09 | Declaration on reports | Document Setup has declarations only for transaction types; reports print **no declaration** (footer = report name · page) unless SA adds report declarations. | R-EP-2, FE-EP-007 |
| Q-EP-10 | Printing non-approved documents | Allowed for every saved status; the status name ("Draft", "Pending approval", "Rejected", "Cancelled") prints in grey under the doc no. when not Approved; no watermark. Deleted documents can't be printed. | FE-EP-006 |
| Q-EP-11 | Size caps | PDF ≤ 1,000 table rows and ≤ 300 photos; Excel ≤ 5,000 rows; Daybook ≤ 100 documents and ≤ 2,000 lines. Over a cap the option is disabled with a "narrow the filters" message. | all, R-EP-4/5 |
| Q-EP-12 | Amount in words and multi-currency totals | English words (as designed): THB "baht … satang"; other currencies "{name} and nn/100". Daybook / report totals with several currencies show one line per currency. | FE-EP-005, FE-EP-009 |
| Q-EP-13 | Thai font in the PDF | IBM Plex Sans Thai (same as the app) Regular / Medium / SemiBold, self-hosted TTF. If the spike shows wrong Thai tone-mark placement, fall back to Sarabun or Noto Sans Thai (platform spec examples) for PDF only. | FE-EP-001 |
| Q-EP-14 | read-excel-file | No page imports Excel today: record the package as **proposed, not installed** until an import feature is designed. | dependencies |
| Q-EP-15 | Setup record prints (Customer, Vendor, Currency, Location, Stone Master, User, Company Profile) — no design | Use the V3 fixed preview with a simple record layout (title, fields table, printed by / at); their Excel icon exports the **list** (all records matching the page search, cap 5,000). Last phase. | FE-EP-011 |
| Q-EP-16 | Reports without a design (O/S Payable / Receivable, Stock Card, Stock Value, Aging Stock) | Same V2 modal and PDF style as Purchase Outstanding, with each page's own columns, groups and summary. | FE-EP-008 |
| Q-EP-17 | Print availability while editing | Disabled while editing / unsaved ("Save the document before printing"). | FE-EP-006 |
| Q-EP-18 | Barcode | Code 128 of the doc no. on V1 documents only, drawn in-house (no package). | FE-EP-001 |
| Q-EP-19 | Close X in the modal header | Not added (design has none); Cancel and Esc close. | FE-EP-003 |
| Q-EP-20 | Grand total band colour | Dark `#1C252E` as in the PDF pages (the modal sample's teal band is treated as a sample difference). | FE-EP-004 |
