const fs=require("fs");
const P=[
// dialog
["pColumns","Columns","คอลัมน์"],["pRows","Rows","แถว"],["pInclude","Include","ข้อมูลที่แสดง"],["pPaper","Paper","กระดาษ"],
["pPaperSize","Paper size","ขนาดกระดาษ"],["pOrientation","Orientation","แนวกระดาษ"],["pPortrait","Portrait","แนวตั้ง"],["pLandscape","Landscape","แนวนอน"],
["pA4Portrait","A4 portrait","A4 แนวตั้ง"],["pA4Landscape","A4 landscape","A4 แนวนอน"],["pLetterPortrait","Letter portrait","Letter แนวตั้ง"],["pLetterLandscape","Letter landscape","Letter แนวนอน"],
["pReset","Reset","รีเซ็ต"],["pPreview","Preview","ตัวอย่าง"],["pPreviewOf","Preview of page 1 of {n}","ตัวอย่างหน้า 1 จาก {n}"],
["pPreparingPreview","Preparing preview…","กำลังเตรียมตัวอย่าง…"],["pPreparingPdf","Preparing PDF…","กำลังสร้าง PDF…"],["pPrintSave","Print / Save as PDF","พิมพ์ / บันทึกเป็น PDF"],
["pSampleRow","1 sample row","ตัวอย่าง 1 แถว"],["pPdfHas","the PDF has","ไฟล์ PDF มี"],["pRowsOn","rows on","แถว ใน"],
["pPage","page","หน้า"],["pPages","pages","หน้า"],["pLines","lines","รายการ"],["pItems","items","รายการ"],["pStoneLines","stone lines","รายการอัญมณี"],["pFields","fields","ฟิลด์"],
["pChooseColumn","Choose at least one column","เลือกอย่างน้อยหนึ่งคอลัมน์"],["pNothing","Nothing to print","ไม่มีข้อมูลให้พิมพ์"],
["pTooMany","Too many rows ({n}). Narrow the filters to {last} or fewer.","แถวมากเกินไป ({n}) โปรดกรองให้เหลือไม่เกิน {last} แถว"],
["pToolsFail","Couldn't load the PDF tools. Check your connection and try again.","โหลดเครื่องมือ PDF ไม่สำเร็จ โปรดตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง"],
["pPdfFail","Couldn't create the PDF.","สร้าง PDF ไม่สำเร็จ"],["pDataFail","Couldn't load the data to print.","โหลดข้อมูลสำหรับพิมพ์ไม่สำเร็จ"],
["pNoPermission","You don't have permission to export this.","คุณไม่มีสิทธิ์ส่งออกข้อมูลนี้"],
["pPhotoFail","{n} photo couldn't be loaded","โหลดรูปไม่สำเร็จ {n} รูป"],["pPhotosFail","{n} photos couldn't be loaded","โหลดรูปไม่สำเร็จ {n} รูป"],
["pPhotosCap","Only the first {n} photos are printed.","พิมพ์เฉพาะ {n} รูปแรก"],["pRecordsCap","Only the first {n} records were exported.","ส่งออกเฉพาะ {n} รายการแรก"],
["pDocsMissing","{n} document could not be printed.","พิมพ์เอกสารไม่ได้ {n} รายการ"],["pDocsMissingMany","{n} documents could not be printed.","พิมพ์เอกสารไม่ได้ {n} รายการ"],
["pPrintsAsShown","Prints as shown","พิมพ์ตามที่แสดง"],["pExportPrint","Export / Print","ส่งออก / พิมพ์"],["pExport","Export","ส่งออก"],
["pSelectedOnly","Selected rows only","เฉพาะแถวที่เลือก"],["pThisPageOnly","This table page only","เฉพาะหน้านี้ของตาราง"],
["pAllMatch","All {noun} that match","{noun}ทั้งหมดที่ตรงกับตัวกรอง"],["pYouTicked","{count} you ticked","{count} ที่คุณเลือก"],
["pOnPage","{count} on the page you're viewing","{count} ในหน้าที่กำลังดู"],["pCurrentFilters","Current filters","ตัวกรองปัจจุบัน"],
["pSummary","Summary","สรุป"],["pTotalsAbove","The totals shown above the table","ยอดรวมที่แสดงเหนือตาราง"],["pTotalsPrinted","Totals of the printed rows","ยอดรวมของแถวที่พิมพ์"],
["pFiltersUsed","Filters used","ตัวกรองที่ใช้"],["pFiltersPage","Search, filters and sort of the page","การค้นหา ตัวกรอง และการเรียงลำดับของหน้า"],
["pFiltersParty","Search, party and date filters of the page","การค้นหา คู่ค้า และช่วงวันที่ของหน้า"],
["pSubtotalRow","A subtotal row under each memo","แถวยอดรวมย่อยใต้แต่ละมีโม่"],["pMemoSubtotals","Memo subtotals","ยอดรวมย่อยต่อมีโม่"],
["pMemoTotals","Totals of every printed memo, per currency","ยอดรวมของทุกมีโม่ที่พิมพ์ แยกตามสกุลเงิน"],["pStoneDetails","Stone details","รายละเอียดอัญมณี"],
["pStoneDetail","Stone detail","รายละเอียดอัญมณี"],["pEachMemo","each memo with the stones still on memo","แต่ละมีโม่พร้อมอัญมณีที่ยังอยู่ในมีโม่"],
["pCardsDesc","Documents, overdue, due soon and the grand total","จำนวนเอกสาร เกินกำหนด ใกล้ครบกำหนด และยอดสุทธิ"],["pSummaryCards","Summary cards","การ์ดสรุป"],
["pSignatureLines","Signature lines","ช่องลงนาม"],["pNoteTerms","Note and terms","หมายเหตุและเงื่อนไข"],
["pTermsFrom","Terms and conditions from Company Profile","ข้อกำหนดและเงื่อนไขจากข้อมูลบริษัท"],["pNoTerms","No terms and conditions to show in Company Profile","ไม่มีข้อกำหนดและเงื่อนไขในข้อมูลบริษัท"],
["pWords","Amount in words","จำนวนเงินตัวอักษร"],["pUnderGrand","Under the Grand total","ใต้ยอดสุทธิ"],
["pSummaryDesc","Gross amount, discount, subtotal, VAT and Grand total","ยอดก่อนส่วนลด ส่วนลด ยอดรวม VAT และยอดสุทธิ"],["pSummaryGrand","Summary and Grand total","สรุปและยอดสุทธิ"],
["pPhotos","Photos","รูปภาพ"],["pLotLocation","Lot and location","Lot และที่เก็บสินค้า"],["pNoteOf","Note of this {title}","หมายเหตุของ{title}นี้"],
// PDF fixed words
["pNo","No.","เลขที่"],["pPhoto","Photo","รูป"],["pTerms","Terms & conditions","ข้อกำหนดและเงื่อนไข"],["pSignDate","Date ____/____/____","วันที่ ____/____/____"],
["pSignStamp","Signature & stamp","ลงชื่อและประทับตรา"],["pBrought","Brought forward from page {n}","ยอดยกมาจากหน้า {n}"],["pCarried","Carried forward to page {n}","ยอดยกไปหน้า {n}"],
["pContinued","(continued)","(ต่อ)"],["pContinuesOn","continues on page {n}","ต่อหน้า {n}"],["pSubtotalThere","subtotal there","ยอดรวมย่อยอยู่หน้านั้น"],
["pPageOf","Page {n} of {last}","หน้า {n} จาก {last}"],["pMore","… {n} more {noun} in the file","… อีก {n} {noun} ในไฟล์"],
["pDetailContinued","· detail (continued)","· รายละเอียด (ต่อ)"],["pStoneDetailContinued","· stone detail (continued)","· รายละเอียดอัญมณี (ต่อ)"],
// counts
["pNItem","{n} item","{n} รายการ"],["pNItems","{n} items","{n} รายการ"],["pNRow","{n} row","{n} แถว"],["pNRows","{n} rows","{n} แถว"],
["pNColumn","{n} column","{n} คอลัมน์"],["pNColumns","{n} columns","{n} คอลัมน์"],["pNPage","{n} page","{n} หน้า"],["pNPages","{n} pages","{n} หน้า"],
["pNDocument","{n} document","{n} เอกสาร"],["pNDocuments","{n} documents","{n} เอกสาร"],["pNMemo","{n} memo","{n} มีโม่"],["pNMemos","{n} memos","{n} มีโม่"],
["pNStoneLine","{n} stone line","{n} รายการอัญมณี"],["pNStoneLines","{n} stone lines","{n} รายการอัญมณี"],["pNStone","{n} stone","{n} อัญมณี"],["pNStones","{n} stones","{n} อัญมณี"],
["pNLine","{n} line","{n} รายการ"],["pNLines","{n} lines","{n} รายการ"],["pNRecord","{n} record","{n} รายการ"],["pNRecords","{n} records","{n} รายการ"],
["pNCard","{n} card","{n} การ์ด"],["pNCards","{n} cards","{n} การ์ด"],["pNStock","{n} stock","{n} สต๊อก"],["pNStocks","{n} stocks","{n} สต๊อก"],
["pNTransaction","{n} transaction","{n} รายการเคลื่อนไหว"],["pNTransactions","{n} transactions","{n} รายการเคลื่อนไหว"],["pNField","{n} field","{n} ฟิลด์"],["pNFields","{n} fields","{n} ฟิลด์"],
["pNOfM","{first} of {last}","{first} จาก {last}"],["pTotalNItem","Total {n} item","รวม {n} รายการ"],["pTotalNItems","Total {n} items","รวม {n} รายการ"],
["pDocsIn","{first} of {last} documents in {date}","{first} จาก {last} เอกสาร ในช่วง {date}"],["pNDocsIn","{n} documents in {date}","{n} เอกสาร ในช่วง {date}"],
["pAmountsIn","amounts in {code}","จำนวนเงินเป็น {code}"],["pLabelCount","{label} {n}","{label} {n}"],
// report shell / titles
["pReport","REPORT","รายงาน"],["pAsOf","As of","ณ วันที่"],["pPrinted","Printed","พิมพ์เมื่อ"],["pFilters","Filters","ตัวกรอง"],["pNone","None","ไม่มี"],
["pAsOfDate","As of {date}","ณ วันที่ {date}"],["pDaybookReport","Daybook Report","รายงานสมุดรายวัน"],
["pStockCardOf","Stock Card – {code}","สต๊อกการ์ด – {code}"],["pStockValueOf","Stock Value – {code}","มูลค่าสต๊อก – {code}"],
["pLocationOf","Location {code}","ที่เก็บสินค้า {code}"],["pLotOf","Lot {code}","Lot {code}"],["pDueOn","Due {date}","ครบกำหนด {date}"],["pCerOf","Cer. {code}","เซอร์ {code}"],
["pBillDiscountPct","Bill discount {n}%","ส่วนลดท้ายบิล {n}%"],["pBillDiscount","Bill discount","ส่วนลดท้ายบิล"],["pVatPct","VAT {n}%","VAT {n}%"],["pVatIncl","VAT {n}% (included)","VAT {n}% (รวมในราคา)"],
["pServiceCharges","Service charges","ค่าบริการ"],["pGrandTotalOf","Grand total ({code})","ยอดสุทธิ ({code})"],["pBalanceOf","Balance ({code})","คงเหลือ ({code})"],
["pSubtotalOf","Subtotal {code}","ยอดรวมย่อย {code}"],["pSetupOf","Setup › {title}","ตั้งค่า › {title}"],
// document labels
["pCustomerUpper","CUSTOMER","ลูกค้า"],["pVendorUpper","VENDOR","ผู้ขาย"],["pQuotationTo","QUOTATION TO","เสนอราคาถึง"],["pShipTo","SHIP TO","จัดส่งถึง"],
["pValidUntil","Valid until","ใช้ได้ถึง"],["pSales","Sales","พนักงานขาย"],["pCustomerRef","Customer ref.","อ้างอิงลูกค้า"],["pVendorRef","Vendor ref.","อ้างอิงผู้ขาย"],
["pRevise","Revise","ส่งกลับแก้ไข"],["pPreparedBy","Prepared by","ผู้จัดทำ"],["pApprovedBy","Approved by","ผู้อนุมัติ"],["pReceivedBy","Received by","ผู้รับ"],
["pCheckedBy","Checked by","ผู้ตรวจสอบ"],["pPrintedBy","Printed by","ผู้พิมพ์"],["pAcceptedCustomer","Accepted by customer","ลูกค้ายอมรับ"],["pAckVendor","Acknowledged by vendor","ผู้ขายรับทราบ"],
["pBy","By","โดย"],["pDocNoDot","Doc No.","เลขที่เอกสาร"],["pRate","Rate","อัตรา"],["pPaidDoc","Paid (doc)","ชำระ (สกุลเอกสาร)"],["pPriceUnit","Price / Unit","ราคา / หน่วย"],
["pCostUnit","Cost / Unit","ต้นทุน / หน่วย"],["pDisc","Disc.","ส่วนลด"],["pDocAmount","Doc amount","ยอดเอกสาร"],["pOpenValue","Open value","มูลค่าคงค้าง"],
["pMemoStone","Memo / Stone","มีโม่ / อัญมณี"],["pLotNo","Lot No.","Lot No."],["pField","Field","ฟิลด์"],["pSide","Side","ฝั่ง"],["pSource","Source","ต้นทาง"],["pResult","Result","ผลลัพธ์"],
["pFrom","From","จาก"],["pTo","To","ถึง"],["pYes","Yes","ใช่"],["pNo2","No","ไม่ใช่"],["pOpen","Open","ค้างชำระ"],["pNotSettled","Not settled","ยังไม่ชำระครบ"],["pDueIn7","Due in 7 days","ครบกำหนดใน 7 วัน"],
["pDocuments","Documents","เอกสาร"],["pPcsDot","Pcs.","Pcs."],["pCtsDot","Cts.","Cts."],
];
const fEn="messages/en.json",fTh="messages/th.json";
const en=JSON.parse(fs.readFileSync(fEn,"utf8")), th=JSON.parse(fs.readFileSync(fTh,"utf8"));
const have=new Set(Object.values(en.doc));let added=0,skipped=[];
for(const [k,e,t] of P){ if(en.doc[k]!==undefined){skipped.push("KEY "+k);continue;} if(have.has(e)){skipped.push(e);continue;} en.doc[k]=e; th.doc[k]=t; have.add(e); added++; }
const out=(o)=>JSON.stringify(o,null,2)+"\n";
const crlf=fs.readFileSync(fEn,"utf8").includes("\r\n");
fs.writeFileSync(fEn,crlf?out(en).replace(/\n/g,"\r\n"):out(en)); fs.writeFileSync(fTh,crlf?out(th).replace(/\n/g,"\r\n"):out(th));
console.log("added",added,"skipped",skipped.join(" | "));
