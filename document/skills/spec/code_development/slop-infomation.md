1. anti-slop — จุดเริ่มต้นสำหรับติดตั้งชุดตรวจโค้ดจาก dmmulroy
2. thermo-nuclear-code-quality-review — สายโหด เน้นรีวิวโครงสร้าง, maintainability, abstraction และการลด spaghetti code แบบจริงจัง
3. deslop by Brian Lovin — ตรวจ diff เทียบกับ main แล้วลบคอมเมนต์เกินจำเป็น, defensive code ที่ผิดบริบท และการ cast เป็น any แบบลัดขั้นตอน
4. deslop by Cursor — เพิ่มการจับโค้ดซ้อนลึก พร้อมแนะนำ early return และเน้นแก้แบบเล็กแต่ตรงจุดโดยไม่เปลี่ยน behavior
5. deslop by davila7 — เวอร์ชันต่อยอดที่มี workflow ชัดเจน และเพิ่มการตรวจ inline import ใน Python
6. desloppify — ใช้วงจร scan → plan → execute → rescan เหมาะกับคนที่ต้องการ audit และ refactor แบบจัดเต็ม
7. code-slop — มี 24 กฎใน 6 หมวด ครอบคลุม comments, naming, over-engineering, defensive overdose, test slop และกลิ่นสไตล์โค้ดแบบ AI