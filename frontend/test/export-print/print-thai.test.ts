import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PreviewPage } from "@/features/export-print/components/preview";
import { amountInThaiWords, thaiIntegerWords } from "@/features/export-print/model/amount-words";
import type { DocumentPrint, ReportPrint } from "@/features/export-print/model/doc";
import { EN_CHROME, localizeDoc, printTranslator } from "@/features/export-print/model/print-text";
import { defaultSettings } from "@/features/export-print/model/settings";
import { toDefinition } from "@/features/export-print/pdf/definition";
import { buildDocument, documentTarget, type DocumentSource } from "@/features/export-print/targets/documents";
import { buildMemoOutstanding, memoOutstandingTarget } from "@/features/export-print/targets/memo-outstanding";
import { PURCHASE_OUTSTANDING_SPEC } from "@/features/purchase-outstanding/api";
import { docTextOf } from "@/i18n/doc-text";
import { MESSAGES } from "@/i18n/messages";
import type { NavTextKey } from "@/features/home/nav-text";
import { item, row } from "../memo-outstanding-vendor/fixtures";
import { composeInput } from "./compose";

/** Owner 2026-12-23 "ที่ print เป็นภาษาไทยให้หมด": with the system in Thai every print label is Thai; data and English prints stay unchanged. */

const fill = (template: string, values?: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, name: string) => values?.[name] ?? "");
const th = docTextOf(
  (key, values) => fill(MESSAGES.th.doc[key], values),
  (key: NavTextKey) => MESSAGES.th.nav[key],
);
const tr = printTranslator(th);
const source: DocumentSource = { target: "quotation", docNo: "QT2610001", status: "APPROVED", docDate: "2026-10-01", lines: [{ stone: "Ruby", pcs: 1, amount: "10" }, { stone: "Sapphire", pcs: 2, amount: "20" }], currency: "THB", grandTotal: "1000" };
const quotation = () => {
  const settings = defaultSettings(documentTarget("quotation"));
  return buildDocument(source, { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: null });
};
const report = () =>
  buildMemoOutstanding(PURCHASE_OUTSTANDING_SPEC, "Purchase Outstanding", [{ row: row(), items: [item()] }], composeInput(memoOutstandingTarget(PURCHASE_OUTSTANDING_SPEC)), { filters: [], cards: [{ title: "Documents", value: "1" }] });
const texts = (value: unknown) => JSON.stringify(value);

describe("Thai amount in words", () => {
  it("reads baht and satang the Thai way", () => {
    expect(thaiIntegerWords("21")).toBe("ยี่สิบเอ็ด");
    expect(thaiIntegerWords("101")).toBe("หนึ่งร้อยเอ็ด");
    expect(amountInThaiWords("1000", "THB")).toBe("หนึ่งพันบาทถ้วน");
    expect(amountInThaiWords("101.50", "THB")).toBe("หนึ่งร้อยเอ็ดบาทห้าสิบสตางค์");
  });
});

describe("print translator", () => {
  it("translates whole labels, ' · ' joined parts and 'Label: value' pairs", () => {
    expect(tr("Grand total")).not.toBe("Grand total");
    expect(tr("Columns")).toBe("คอลัมน์");
    expect(tr("Columns · Rows")).toBe("คอลัมน์ · จำนวนแถว");
    expect(tr("Prepared by, Approved by, Acknowledged by customer")).toBe("ผู้จัดทำ, ผู้อนุมัติ, ลูกค้ารับทราบ");
    expect(tr("Purchase Order PO-5")).toBe("ใบสั่งซื้อ PO-5");
    expect(tr("Export / Print · Purchase Order PO-5")).toBe(`${tr("Export / Print")} · ใบสั่งซื้อ PO-5`);
    expect(tr("Ruby, Sapphire")).toBe("Ruby, Sapphire");
    expect(tr("Grand total · 25 memos · 577 stone lines")).toBe("ยอดสุทธิ · 25 มีโม่ · 577 รายการอัญมณี");
    expect(tr("Total · 25 documents")).toBe("รวม · 25 ฉบับ");
    expect(tr("Memo Outstanding – Vendor")).toBe("มีโม่คงค้าง – ผู้ขาย");
    expect(tr("Amounts in THB")).toBe("จำนวนเงินเป็น THB");
    expect(tr("25 memos · 577 stone lines · 13 columns · … pages · A4 portrait")).not.toMatch(/memos|pages|columns|portrait/);
    expect(tr("… 3 more cards in the file")).toBe("… อีก 3 การ์ด ในไฟล์");
  });
});

describe("localizeDoc", () => {
  it("English stays exactly as composed", () => {
    const doc = quotation();
    expect(localizeDoc(doc, th, false)).toEqual(doc);
  });

  it("document: Thai labels, chrome and words; stone data untouched", () => {
    const doc = localizeDoc(quotation(), th, true) as DocumentPrint;
    expect(doc.chrome).toBeDefined();
    expect(doc.chrome!.grandTotal).not.toBe(EN_CHROME.grandTotal);
    expect(texts(doc)).toContain("Ruby");
    expect(texts(doc)).toContain("QT2610001");
    expect(texts(doc)).toContain("หนึ่งพันบาทถ้วน");
    const withCompany = localizeDoc({ ...quotation(), company: { name: "Silom Gems", lines: ["Tel +6621", "Tax ID 0105"], logo: null } } as DocumentPrint, th, true) as DocumentPrint;
    expect(withCompany.company!.lines).toEqual(["โทร +6621", "เลขประจำตัวผู้เสียภาษี 0105"]);
    expect(withCompany.company!.name).toBe("Silom Gems");
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html).not.toContain("Grand total");
    expect(html).not.toContain("Prepared by");
    expect(html).toContain(doc.chrome!.grandTotal);
    const pdf = texts(toDefinition(doc, null, { pages: 1 }));
    expect(pdf).not.toContain("Grand total");
    expect(pdf).toContain("Ruby");
  });

  it("report: Thai title, columns and grand total; document numbers untouched", () => {
    const english = report() as ReportPrint;
    const doc = localizeDoc(english, th, true) as ReportPrint;
    expect(doc.title).not.toBe(english.title);
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html).toContain(row().docNo);
    expect(html).not.toContain("Grand total");
    expect(html).not.toContain("Purchase Outstanding");
    const pdf = texts(toDefinition(doc, null, { pages: 1 }));
    expect(pdf).not.toContain("Page ");
    expect(pdf).toContain(row().docNo);
  });
});
