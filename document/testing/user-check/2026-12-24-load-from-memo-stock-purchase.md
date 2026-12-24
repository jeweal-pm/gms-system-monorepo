# Manual check: Load to Stock from a Memo Stock purchase (PU-5)

Date: 2026-12-24 | Scope: INV-20261224-001 / load-to-stock SA rev 3 (FE-LS-R3-01) | App: local dev, Thai mode, vendor V001 Org

## Result
| # | Check | Result | Observed |
|---|---|---|---|
| 1 | PU-5 shows in "เลือกจากใบซื้อ" with "จาก Memo Stock" chip, 10 pcs / 10 ct | Not testable | PU-5 was already loaded in full (10 pcs / 10 ct) by the owner in LS-5 before this check. The picker for V001 Org correctly shows "ไม่มีรายการซื้อเหลือให้โหลด". PU-2 (memo "sold" line, 0 loaded) is also correctly not offered. |
| 2 | Details match PU-5 line | Pass (via saved LS-5 data) | LS-5 row for PU-5: DIAMOND / Shape / 1221 / GREEN / VVS1, no lot, location Memo, 100.00 per ct, cost 1,000.00 - identical to the PU-5 line. |
| 3 | Load part, new Stock ID, remaining shown | Partly | LS-5 (APPROVED) issued a NEW Stock ID 5747058 for PU-5 (10 pcs / 10 ct) and PU-5 shows nothing left. A 4/6 partial split was not run because no PU-5 quantity remains. |
| 4 | New stock in Stock Card | Pass (data level) | Stock 5747058 is ACTIVE with a LOAD_IN / load-to-stock movement of +10 pcs, +10.000 ct, cost 1,000.00. The Stock Card page itself was not opened. |

## Problems
None seen. A draft LS-6 was opened and discarded unsaved; no data was created or changed by this check.
