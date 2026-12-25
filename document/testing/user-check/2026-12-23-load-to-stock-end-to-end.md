# User check: Load to Stock (โหลดของเข้าสต๊อก) end to end, Thai mode

Date: 2026-12-23 · Branch: test/23-12-26-manual-test (from dev b27036c) · Environment: local dev app (http://localhost:8080), headless Chrome · Language: ไทย · Tester role: jewelry ERP customer

Feature references: `load-to-stock` UI rev 1 / SA rev 1 ([ui-spec](../../apps/frontend/load-to-stock/ui-spec.md), [TODO](../../task/todo/load-to-stock.md)); Thai wording from [i18n TODO](../../task/todo/i18n.md) FE-I18N-004, fifth pass (2026-12-22).

## What I tried

Approval for Load to Stock is ON in this database, so each load went Save → ส่งอนุมัติ → อนุมัติ (Approve center).

Only one purchase still had lines to load: PU-3 from vendor V001 · Org, with 2 lines:
- DIAMOND R2-DISDEVVSSQAAA, LOT-B-11: 10 pcs / 10.00 ct, 1,000 THB per pcs.
- Ruby RUBRD-1221GAAVVSSQAAA, LOT-A-12: 5 pcs / 5.00 ct, 500 THB per pcs.

Vendor V002 had nothing left. I did not create a new purchase. Instead I loaded PU-3 in parts, which also tested whether the remaining quantity goes down correctly. The three loads below used up PU-3 completely.

| Load | Mode | What I loaded | Location | Stock price / Sale price (THB per pcs) | Result |
|---|---|---|---|---|---|
| **LS-2** (Ref "MT-Load-Test None") | ตามรายการซื้อ (None) | Ruby, 2 of 5 pcs, 2 ct | Safe A | 600 / 900 | Approved, Stock ID **5747053** |
| **LS-3** (Ref "MT-Load-Test Split") | แยกสต๊อก (Split) | DIAMOND, split into 3 pcs / 3 ct and 2 pcs / 2 ct | Safe and Safe2 | 1,200 / 1,800 each | Approved, Stock IDs **5747054** (Safe) and **5747055** (Safe2) |
| **LS-4** (Ref "MT-Load-Test Merge") | รวมสต๊อก (Merge) | What was left of both lines: DIAMOND 5 pcs + Ruby 3 pcs, merged into 1 row of 8 pcs / 8 ct | Safe3 | 900 / 1,300 | Approved, Stock ID **5747056** |

LS-5 was only opened as a new, unsaved form for the empty-save checks. It was never saved. No documents were deleted.

## What worked

- **Picker and mode dialog (เพิ่มจากใบซื้อ, then "จะนำรายการ PU เหล่านี้เข้าสต๊อกแบบไหน?"):**
  - The picker shows ticked rows, "เลือก 1 รายการ", the header select-all, ยกเลิก and ตกลง.
  - กลับไปที่รายการ returns to the picker with the ticks kept.
  - With only 1 line ticked, รวมสต๊อก is disabled and says why: "เลือกอย่างน้อย 2 รายการเพื่อรวม".
  - The Merge summary was correct: "รวม 2 รายการ → 1 แถว · 8 pcs · 8.00 ct · ต้นทุนเฉลี่ย 812.50 THB ต่อ pcs", where (5,000 + 1,500) ÷ 8 = 812.50. The suggested details came from the more expensive line (DIAMOND).
- **Remaining quantity:**
  - After LS-2 was approved, the picker showed Ruby 3 pcs / 3.00 ct.
  - After LS-3 was approved, it showed DIAMOND 5 pcs / 5.00 ct.
  - After LS-4 was approved, it showed "ไม่มีรายการซื้อเหลือให้โหลด".
  - Drafts and pending loads held nothing, as the spec says.
- **None:**
  - Pcs and weight could be lowered in the row.
  - Saving without a location was stopped. A toast and the row both said "แถว 1: กรุณากรอกที่เก็บสินค้า". The row panel then opened on that row with the location field marked.
  - After I fixed it, "บันทึก LS-2 เป็นฉบับร่างแล้ว".
- **Split:**
  - The group row shows the PU line, its remaining quantity and the number of locations ("→ 2 ที่เก็บสินค้า · 2 แถว").
  - The "+ แยกสต๊อก" button adds a child row starting at 0 pcs.
  - Over-loading was stopped: 10 + 2 pcs against 10 left gave "แถว 1/แถว 2: ได้ไม่เกิน 10 pcs / 10.000 ct ที่เหลือใน PU-3".
  - The panel's แถวถัดไป button moves between the rows.
- **Merge:**
  - The merged row has no Split button.
  - Pcs and weight are read-only in both the table and the row panel. The panel note says "แถวที่รวมแล้ว · จำนวนและน้ำหนักมาจากรายการ PU".
  - The price shows "812.50 THB เฉลี่ย ต่อ pcs".
  - Reopening the saved LS-4 with แก้ไข still showed no way to split the merged row. This matches the dialog's "แถวที่รวมแล้วจะแยกภายหลังไม่ได้".
- **Send to approve / Approve:**
  - Both have clear confirm dialogs: "ส่ง LS-2 ขออนุมัติหรือไม่?" and "อนุมัติ LS-2 หรือไม่? แถวจะเข้าสต๊อกพร้อม Stock ID และหักรายการ PU เอกสารจะแก้ไขไม่ได้อีก".
  - Pending shows "รออนุมัติ · อ่านอย่างเดียวจนกว่าจะอนุมัติ ส่งกลับแก้ไข หรือไม่อนุมัติ".
  - Approved shows "อนุมัติแล้ว · อ่านอย่างเดียว" with the issued Stock ID in the row.
  - The Approve center row showed pcs, ct, value and the sender.
- **Stock Card (สต๊อกการ์ด):** searching each Stock ID gave one card with the expected balance.
  - 5747053: Safe A, Ruby LOT-A-12, 2 / 2.00
  - 5747054: Safe, DIAMOND LOT-B-11, 3 / 3.00
  - 5747055: Safe2, DIAMOND LOT-B-11, 2 / 2.00
  - 5747056: Safe3, DIAMOND LOT-B-11, 8 / 8.00
  - The Safe3 card detail shows one line: "LS-4 · โหลดของเข้าสต๊อก · 23/12/26 · 5747056 · Org · เข้า 8 / 8.00 · คงเหลือ 8 / 8.00".
- **Stock Value (มูลค่าสต๊อก):** Amount = balance × Sale price (shown as ราคาตั้ง), per pcs.
  - Safe: 5,400 (3 × 1,800)
  - Safe2: 3,600
  - Safe3: 10,400 (8 × 1,300)
  - Safe A: 1,800 (2 × 900)

  Profit/Loss is minus the purchase cost: −3,000, −2,000, −6,500 and −1,000. This follows the written rule "cumulative sales minus cost of goods received; remaining stock is not counted". The cost used is the purchase cost, not the Stock price I typed.
- **Empty checks on a new load:**
  - Saving with no vendor and no rows marked the vendor field ("เลือกคู่ค้า") and said "เลือกรายการ PU อย่างน้อย 1 รายการเพื่อโหลด".
  - Clicking เลือกจากใบซื้อ, or an empty row, before choosing a vendor says "เลือกคู่ค้าก่อน". With a vendor chosen, clicking an empty row opens the picker.
- **Cancel:**
  - ยกเลิก in the picker closes it with nothing added.
  - ยกเลิก while editing a saved draft returns to the saved values. A changed reference was dropped.
- **Wording:** almost everything in this flow is in Thai and reads naturally. This covers the header, sections, mode chip, picker, mode dialog, row panel, toasts, confirm dialogs, Approve center and both reports. It uses the agreed terms, such as เลือกจากใบซื้อ, ตามรายการซื้อ / แยกสต๊อก / รวมสต๊อก, กลับไปที่รายการ, ที่เก็บสินค้า, ราคาสต๊อก and ราคาขาย.

## Problems and possible problems

### 1. Possible issue (low, wording): the empty-row hint points to a button that is not on the page

- **Start:** a new Load to Stock with no rows.
- **Action:** read the empty rows in the โหลดเข้าสต๊อก table.
- **Expected:** a hint that names the button on the page, เลือกจากใบซื้อ.
- **Actual:** "แถวว่าง · คลิกเพื่อเลือกรายการ PU หรือใช้ปุ่มโหลดในรายการของ PU". There is no "โหลด" button anywhere on the page or in the item list. The English text has the same problem ("use Load in PU Items"). A user will look for a button that does not exist.

### 2. Possible issue (low, wording): "Stock ID ออกเมื่อบันทึก" is not true when approval is on

- **Start:** approval for Load to Stock is on.
- **Action:** save a load (LS-2) and look at the row badge. Also check the panel help under Stock ID: "ระบบกำหนดให้เมื่อบันทึก".
- **Expected:** the text matches what happens.
- **Actual:** after Save the badge still says อัตโนมัติ. The Stock ID only appeared after อนุมัติ, and the approve dialog itself says so. A user may think the save failed to issue a number. The spec records this as an open default (Q-LS-04), so it is for the owner to decide.

### 3. Possible issue (low, wording): unit price is shown twice in the mode dialog, as "ต่อ pcs" and "ต่อ pc"

- **Action:** in the mode dialog, read a line card. For example: "PU-3 · 500.00 THB ต่อ pcs · 500.00 THB ต่อ pc".
- **Expected:** one price, written one way.
- **Actual:** the same number appears twice, once with "pcs" and once with "pc". The Merge text also says "(PU-3, 1,000.00 THB ต่อ pc)" while the summary above it says "ต่อ pcs". It reads like a typo. The first figure is the price per unit and the second is the amount per piece. They only differ for per-ct lines, which I did not have.

### 4. Possible issue (low, wording): the error for too much quantity names each row instead of the total

- **Start:** a Split group for a line with 10 pcs left. Row 1 has 10 pcs and row 2 has 2 pcs.
- **Action:** บันทึก.
- **Expected:** a message saying the rows together are more than what is left.
- **Actual:** "แถว 1: ได้ไม่เกิน 10 pcs / 10.000 ct ที่เหลือใน PU-3", repeated for row 2. Row 1 on its own is exactly 10, so the message seems wrong for that row. The app has a clearer message ("ยอดรวมของแถวมากกว่าที่เหลือใน PU-3"), but this one was shown instead.

### 5. Possible issue (low, wording): "กรุณากรอกที่เก็บสินค้า" for a dropdown

The location is picked from a list, so "เลือก" fits better than "กรอก" (type in). Compare the vendor field's "เลือกคู่ค้า".

### 6. Possible issue (low): เลือกจากใบซื้อ looks active on a saved or approved load but does nothing

- **Start:** a saved draft (LS-2) in view mode, and also an approved load.
- **Action:** click เลือกจากใบซื้อ.
- **Expected:** either the button is greyed out, or it explains that you must press แก้ไข first.
- **Actual:** the button keeps its dark "active" look. Clicking it does nothing, with no message.

### 7. Observation (very low): small display details

- **Item table on an approved load:** it still shows "สร้างใหม่ตอนโหลด อัตโนมัติ", although Stock IDs now exist in the Load table below.
- **Totals row:** it shows weight and amount but leaves the Pcs total blank.
- **Pcs label:** the panel says "PCS *" while every other place says "Pcs".
- **Split button name:** the Split group button is also called "แยกสต๊อก", the same as the mode name. "แยกแถว" might be clearer, but this is an owner choice.
- **Approve center button:** the "ส่งกลับแก้ไข…" button wraps onto two lines.
- **Spec difference:** the spec says choosing the first PU line fills in the vendor. In the app you choose the vendor first, and the picker asks for it. The vendor then locks after the first pick. This works fine, but differs from the spec text.

## Checks not run

- **Load from a purchase line priced per ct:** not run. PU-3 has only per-pcs lines, so mixed units in Merge and the per-ct price text were not seen.
- **Loads from several purchases or currencies under one vendor:** not run. Only one purchase had lines left.
- **Other row and approval actions:** not run. This covers deleting a Split group or row, emptying the Load table to choose a different mode, ส่งกลับแก้ไข / ไม่อนุมัติ, and adding or removing photos.
- **Approve button on the document page:** not run, because there is none. The pending load shows only the read-only note, so approval was done in the Approve center.
- **Splitting the merged stock 5747056 later in รวม/แยกสต๊อก:** not run. That is a separate page; the dialog's "can't split later" refers to the load row, which I confirmed.
- **Leave-page warning on unsaved work:** not checked. When the browser was sent straight to another address while a new load had unsaved changes, the test browser stopped responding. This happened twice, probably because a "leave page?" prompt the tool could not answer. Moving away with the app's own menu worked normally and showed no warning. I could not see what a real browser would show.
- **Export / Print of Load to Stock:** not run. It is out of scope, and the i18n TODO lists it as not translated yet.
