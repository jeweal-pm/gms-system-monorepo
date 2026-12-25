# INV-20261223-001 — Load to Stock: misleading or unclear on-screen text

## Tracking

- Ticket revision: 1
- Status: resolved 2026-12-23 (pass 1; sec-auditor and security-auditor CLEAR on the same source revision)
- Owner: frontend
- Priority: owner selected 2026-12-23 ("เปิด INV แล้วแก้ข้อความทั้งหมดเลย")
- Auditor / mode / run ID: manual test (manual-tester), local dev, Thai mode, 2026-12-23
- Date and audit scope: 2026-12-23, Inventory › Load to Stock end to end (picker, None/Split/Merge dialog, save, approve, Stock Card / Stock Value)
- Source commit: dev b27036c (branch test/23-12-26-manual-test)
- Related ticket / root-cause fingerprint: user check [2026-12-23-load-to-stock-end-to-end](../../testing/user-check/2026-12-23-load-to-stock-end-to-end.md)
- Category: not-applicable (UI text / feedback)
- Verdict: confirmed (observed on screen; text does not match what the page does)

## Evidence and impact

1. Empty load row says "…หรือใช้ปุ่มโหลดในรายการของ PU" / "or use Load on a PU line"; the page has no Load button.
2. "Stock ID ออกเมื่อบันทึก" / "ระบบกำหนดให้เมื่อบันทึก": with approval on, the Stock ID appears only after Approve. Text only; when the ID is issued stays as is (Q-LS-04 remains the owner's open default).
3. Mode dialog line list shows the price twice with mixed units: "500.00 THB ต่อ pcs · 500.00 THB ต่อ pc".
4. Split over the PU remainder: every row says "แถว n: ได้ไม่เกิน 10 pcs… ที่เหลือใน PU-3" even when one row alone equals the remainder; the clearer "rows add up to more than is left" message is not shown.
5. "กรุณากรอกที่เก็บสินค้า" uses กรอก (type) for a dropdown; should be เลือก.
6. On a saved/approved load, "เลือกจากใบซื้อ" looks active but does nothing and gives no message.
7. Minor display (same report): approved load's item table still says "อัตโนมัติ" for Stock ID; Pcs total blank; header "PCS *" vs "Pcs".

Impact: users are pointed to a missing button, misread when stock appears, and get confusing validation; no data is wrong.

## Proposed work

- Frontend only (load-to-stock components, `frontend/messages` en/th, `src/i18n/doc-text.ts` usage). English text corrected the same way where it has the same problem.
- No backend, contract, schema, infra or dependency change; no change to when the Stock ID is issued or to validation rules (only which message is shown and its wording).
- Acceptance: items 1–7 read correctly in Thai and English; tests updated; full frontend suite passes (known CRLF table-guide failures aside).

## User selection and approval

- Approved ticket revision: 1
- Actual user instruction / approval evidence: "เปิด INV แล้วแก้ข้อความทั้งหมดเลย"
- Approval date: 2026-12-23
- Separate approved SA bundle/revision, if required: not required (no contract change)

Do not infer approval from creation of this ticket or approval of a different revision.

## Implementation and resolution

- Pass 1 (2026-12-23, frontend, uncommitted on test/23-12-26-manual-test): **succeeded**. Text and display only; no backend, contract, validation-rule or Stock ID timing change.
  1. Empty row: "Empty row · click to pick PU lines, or use From Purchase above" / "แถวว่าง · คลิกเพื่อเลือกรายการ PU หรือกดปุ่มเลือกจากใบซื้อด้านบน" (`lsEmptyRow`).
  2. Row label: "Stock ID on save or approval" / "Stock ID ออกเมื่อบันทึกหรืออนุมัติ" (new `lsStockIdOnSaveOrApproval`; the Merge/Split `lsStockIdOnSave` is unchanged). Panel help: "Issued on save, or on approval when approval is on" / "ออกเมื่อบันทึก หรือเมื่ออนุมัติถ้าเปิดการอนุมัติ" (new `lsStockIdIssuedHelp`; the shared Quotation "Assigned when you save" is unchanged).
  3. Mode dialog line: the price shows once, as "PU-3 · 500.00 THB per pcs" / "ต่อ pcs". The company-currency amount per piece follows only when it differs (per-ct line, other currency, net price). Merge text now says "per pcs" / "ต่อ pcs" (`lsMergeSuggested`).
  4. Over the remainder: each row of the line is still marked (same rule and paths), with a total message instead of a per-row limit: "Rows add up to more than the 10 pcs / 10.000 ct left on PU-3" / "ยอดรวมของแถวเกิน 10 pcs / 10.000 ct ที่เหลือใน PU-3" (`lsUpToLeft` renamed to `lsRowsOverLeft`).
  5. Location: "Select a location" / "เลือกที่เก็บสินค้า", so the toast reads "แถว 1: เลือกที่เก็บสินค้า" (new `lsSelectLocation`).
  6. On a saved/approved load, เลือกจากใบซื้อ looks disabled (grey). Its tooltip says "Press Edit to pick PU lines" / "กดแก้ไขก่อนเพื่อเลือกรายการ PU" when the load can be edited, otherwise "Read-only" / "อ่านอย่างเดียว".
  7. Item table: shows the issued Stock IDs, for example "Stock ID 5747054, 5747055", instead of "สร้างใหม่ตอนโหลด อัตโนมัติ". Totals row: shows the Pcs total. Row panel: "PCS" is now "Pcs". Not changed: the Split button name (owner choice), the Approve-center button wrap (outside load-to-stock scope) and the vendor-first spec difference (behaviour, not text).
  - Files: `frontend/src/features/load-to-stock/form.ts`, `components/{LoadToStockPage,load-mode-dialog,load-row-panel,load-source-table,load-table}.tsx`, `frontend/messages/{en,th}.json`, and tests `frontend/test/load-to-stock/{form.test.ts,load-to-stock.integration.test.ts}`, `frontend/test/i18n/stock-document-text.test.ts`, `frontend/test/quotation/qa-figma-1130.test.ts` (the px-4 check now allows extra classes after `px-4`).
  - Verification: the load-to-stock and i18n suites pass (11 files, 131 tests). Full `npx vitest run`: 2503 passed, with 2 failures, both the known CRLF failures in `test/home/table-guide.test.ts`. eslint is clean on the changed files. tsc reports no `src`/`test` errors; the only errors are in stale `.next/types/validator.ts`, the same 42 lines as the baseline without these changes.
  - sec-auditor and security-auditor: CLEAR on this source revision (2026-12-23). Live check (Thai, approved LS-3): เลือกจากใบซื้อ greyed with tooltip อ่านอย่างเดียว; Item row shows Stock ID 5747054, 5747055 and จาก PU-3; Pcs total 5.
