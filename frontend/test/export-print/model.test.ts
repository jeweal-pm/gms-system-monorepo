import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { amountInWords, integerWords } from "@/features/export-print/model/amount-words";
import * as f from "@/features/export-print/model/format";
import { arrowIndex, defaultRowScope, footerSummary, primaryBlock, trapIndex } from "@/features/export-print/model/job";
import * as limits from "@/features/export-print/model/limits";
import {
  columnCounter,
  defaultSettings,
  effectiveInclude,
  loadSettings,
  sanitizeSettings,
  saveSettings,
  settingsReducer,
  storageKey,
  type SettingsStorage,
} from "@/features/export-print/model/settings";
import { breakThai, ZWSP } from "@/features/export-print/model/thai";
import { code128Svg, code128Values, code128Widths, CODE128_PATTERNS, QUIET_MODULES } from "@/features/export-print/pdf/barcode";
import { buildDocument, documentTarget, DOCUMENT_TYPES, NO_TERMS_REASON, termsDisabledReason, type DocumentTargetId } from "@/features/export-print/targets/documents";
import { memoOutstandingTarget } from "@/features/export-print/targets/memo-outstanding";
import { PURCHASE_OUTSTANDING_SPEC } from "@/features/purchase-outstanding/api";
import { CONTEXT } from "./compose";

/** export-print UT-EP-01…06, UT-EP-11 (testing.md): settings, persistence, Thai, formatting, words, Code 128, caps. */

describe("UT-EP-01 settings registry and reducer", () => {
  it("defaults: Quotation 11 of 13, Purchase Outstanding 16 of 16, A4 portrait", () => {
    const quotation = documentTarget("quotation");
    const settings = defaultSettings(quotation);
    expect(columnCounter(quotation, settings)).toBe("11 of 13");
    expect(settings.columns).not.toContain("stoneCode");
    expect(settings.columns).not.toContain("unit");
    expect(settings).toMatchObject({ paper: "A4", orientation: "portrait" });
    const outstanding = memoOutstandingTarget(PURCHASE_OUTSTANDING_SPEC);
    expect(columnCounter(outstanding, defaultSettings(outstanding))).toBe("16 of 16");
  });

  it("Select all, Reset, the locked identity column, and INCLUDE toggles", () => {
    const target = documentTarget("quotation");
    let state = defaultSettings(target);
    state = settingsReducer(target, state, { type: "selectAll" });
    expect(columnCounter(target, state)).toBe("13 of 13");
    state = settingsReducer(target, state, { type: "column", key: "stone" });
    expect(state.columns).toContain("stone");
    state = settingsReducer(target, state, { type: "column", key: "photo" });
    expect(state.columns).not.toContain("photo");
    state = settingsReducer(target, state, { type: "include", key: "words" });
    expect(state.include).not.toContain("words");
    state = settingsReducer(target, state, { type: "orientation", orientation: "landscape" });
    state = settingsReducer(target, state, { type: "reset" });
    expect(columnCounter(target, state)).toBe("11 of 13");
    expect(state.include).toContain("words");
    expect(state.orientation).toBe("landscape");
  });

  it("families offer only their columns; T3 has no summary; Terms & conditions only on customer documents and Receivable", () => {
    const keys = (id: DocumentTargetId) => documentTarget(id).columns.map((column) => column.key);
    expect(keys("load-to-stock")).toContain("location");
    expect(keys("stock-transfer-location")).toEqual(expect.arrayContaining(["from", "to"]));
    expect(keys("merge-split")).toContain("side");
    expect(keys("payable")).toEqual(["no", "docNo", "docDate", "dueDate", "ref", "currency", "docAmount", "outstanding", "paid", "rate", "amount"]);
    expect(documentTarget("stock-adjustment").include.map((option) => option.key)).toEqual(["note", "signatures"]);
    const payment = (id: DocumentTargetId) => documentTarget(id).include.some((option) => option.key === "payment");
    expect(payment("quotation")).toBe(true);
    expect(payment("receivable")).toBe(true);
    expect(payment("purchase")).toBe(false);
    // company-bank-accounts revision 2: the option is Terms & conditions (key kept for saved settings).
    const include = documentTarget("quotation").include;
    expect(include.find((option) => option.key === "payment")).toMatchObject({ label: "Terms & conditions", description: "Terms and conditions from Company Profile" });
    expect(include.find((option) => option.key === "note")).toMatchObject({ label: "Note and terms", description: "Note of this quotation" });
    expect(include.map((option) => option.label)).not.toContain("Payment details");
    expect(Object.keys(DOCUMENT_TYPES)).toHaveLength(15);
  });

  it("Terms & conditions is disabled without Company Profile terms or the show-on-documents flag", () => {
    expect(NO_TERMS_REASON).toBe("No terms and conditions to show in Company Profile");
    expect(termsDisabledReason(CONTEXT)).toBeNull();
    expect(termsDisabledReason(null)).toBe(NO_TERMS_REASON);
    expect(termsDisabledReason({ ...CONTEXT, company: { ...CONTEXT.company!, showBankDetailsOnInvoice: false } })).toBe(NO_TERMS_REASON);
    expect(termsDisabledReason({ ...CONTEXT, company: { ...CONTEXT.company!, bankDetails: "  \n " } })).toBe(NO_TERMS_REASON);
    const settings = defaultSettings(documentTarget("quotation"));
    expect(effectiveInclude(settings, { payment: "x" }).has("payment")).toBe(false);
  });

  it("composes the Company Profile terms as lower.terms next to the document note (no Payment details)", () => {
    const settings = defaultSettings(documentTarget("quotation"));
    const source = { target: "quotation" as const, docNo: "QT1", status: "APPROVED", docDate: "2026-10-01", note: "Deliver Friday", lines: [{ stone: "Ruby", pcs: 1 }] };
    const places = { weightPlaces: 2, pricePlaces: 2 };
    const company = { ...CONTEXT.company!, bankDetails: "  Goods remain the property of the seller until paid in full.\n" };
    const doc = buildDocument(source, { settings, include: new Set(settings.include), places, context: { ...CONTEXT, company } });
    expect(doc.lower).toMatchObject({ note: "Deliver Friday", terms: "Goods remain the property of the seller until paid in full." });
    expect(doc.lower).not.toHaveProperty("payment");
    const off = buildDocument(source, { settings, include: new Set(["note"]), places, context: { ...CONTEXT, company } });
    expect(off.lower?.terms).toBeNull();
    const hidden = buildDocument(source, { settings, include: new Set(settings.include), places, context: { ...CONTEXT, company: { ...company, showBankDetailsOnInvoice: false } } });
    expect(hidden.lower?.terms).toBeNull();
  });
});

describe("UT-EP-02 persistence", () => {
  const target = documentTarget("quotation");
  const memory = () => {
    const data = new Map<string, string>();
    return { data, storage: (): SettingsStorage => ({ getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }) };
  };

  it("versioned key per user and target; ROWS is never stored", () => {
    const { data, storage } = memory();
    const settings = settingsReducer(target, defaultSettings(target), { type: "paper", paper: "LETTER" });
    saveSettings(storage, "u1", target, settings);
    expect([...data.keys()]).toEqual([storageKey("u1", "quotation")]);
    expect(storageKey("u1", "quotation")).toBe("gms.export-print.v1.u1.quotation");
    expect(JSON.parse(data.get("gms.export-print.v1.u1.quotation")!)).toEqual({ columns: settings.columns, include: settings.include, paper: "LETTER", orientation: "portrait" });
    expect(loadSettings(storage, "u1", target).paper).toBe("LETTER");
    expect(loadSettings(storage, "u2", target).paper).toBe("A4");
  });

  it("corrupt JSON, unknown keys and a throwing storage fall back safely", () => {
    const { data, storage } = memory();
    data.set(storageKey("u1", "quotation"), "{oops");
    expect(loadSettings(storage, "u1", target)).toEqual(defaultSettings(target));
    expect(sanitizeSettings(target, { columns: ["lot", "ghost"], include: ["words", "ghost"], paper: "A3", orientation: "x" })).toEqual({ columns: ["lot", "stone"], include: ["words"], paper: "A4", orientation: "portrait" });
    const throwing = () => ({ getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(loadSettings(throwing, "u1", target)).toEqual(defaultSettings(target));
    expect(() => saveSettings(throwing, "u1", target, defaultSettings(target))).not.toThrow();
    expect(loadSettings(storage, null, target)).toEqual(defaultSettings(target));
  });
});

describe("UT-EP-03 Thai segmenter and font glyphs", () => {
  it("U+200B only between Thai words; Latin untouched", () => {
    expect(breakThai("ทับทิมสีแดงเข้ม")).toBe(["ทับทิม", "สี", "แดง", "เข้ม"].join(ZWSP));
    expect(breakThai("Ruby 1.25 ct")).toBe("Ruby 1.25 ct");
    expect(breakThai("น้ำหนัก 5 ct")).toBe(`น้ำ${ZWSP}หนัก 5 ct`);
    expect(breakThai("")).toBe("");
  });

  it("IBM Plex Sans Thai WOFF files cover the Thai fixtures and tone marks (no missing-glyph boxes)", () => {
    const require = createRequire(import.meta.url);
    const fontkit = require(require.resolve("fontkit", { paths: [require.resolve("pdfkit", { paths: [require.resolve("pdfmake")] })] })) as { openSync(path: string): { hasGlyphForCodePoint(code: number): boolean } };
    for (const name of ["Regular", "Medium", "SemiBold"]) {
      const font = fontkit.openSync(join(__dirname, `../../public/fonts/ibm-plex-sans-thai/IBMPlexSansThai-${name}.woff`));
      for (const char of "ทับทิมสีแดงเข้มน้ำหนักบาทสตางค์ Ruby 0123456789−–·") expect(font.hasGlyphForCodePoint(char.codePointAt(0)!), `${name} ${char}`).toBe(true);
    }
  });
});

describe("UT-EP-04 number and date formatting", () => {
  const places = { weightPlaces: 3, pricePlaces: 2 };
  it("Decimal Setup places, U+2212 negatives, en dash for empty", () => {
    expect(f.money("45000", places)).toBe("45,000.00");
    expect(f.money("-3308", places)).toBe("−3,308.00");
    expect(f.weight("1.25", places)).toBe("1.250");
    expect(f.pcs(12)).toBe("12");
    expect(f.money(null, places)).toBe("–");
    expect(f.rate("34.125")).toBe("34.125");
    expect(f.toNumber("1,234.567", 2)).toBe(1234.57);
    expect(f.toNumber("x")).toBeNull();
    expect(f.excelFormat(2)).toBe("#,##0.00");
    expect(f.excelFormat(0)).toBe("#,##0");
  });
  it("dd/mm/yyyy and HH:mm in Asia/Bangkok", () => {
    expect(f.date("2026-10-01")).toBe("01/10/2026");
    expect(f.date("2026-10-01T20:00:00Z")).toBe("02/10/2026");
    expect(f.dateTime(new Date("2026-12-07T03:30:00Z"))).toBe("07/12/2026 10:30");
    expect(f.time("2026-12-07T03:30:00Z")).toBe("10:30");
    expect(f.stamp(new Date("2026-12-07T20:00:00Z"))).toBe("20261208");
  });
});

describe("UT-EP-05 amount in words", () => {
  it("THB baht / satang, zero satang, other currencies, large numbers, negatives rejected", () => {
    expect(amountInWords("1234.50", "THB")).toBe("One thousand two hundred thirty-four baht and fifty satang");
    expect(amountInWords("21", "THB")).toBe("Twenty-one baht only");
    expect(amountInWords("1000000.05", "USD")).toBe("One million US dollars and 05/100");
    expect(amountInWords("12", "XYZ")).toBe("Twelve XYZ and 00/100");
    expect(integerWords("1000000000001")).toBe("one trillion one");
    expect(amountInWords("-5", "THB")).toBeNull();
    expect(amountInWords("abc", "THB")).toBeNull();
  });
});

describe("UT-EP-06 Code 128", () => {
  it("patterns sum to 11 modules (stop 13); checksum of a known vector", () => {
    CODE128_PATTERNS.forEach((pattern, index) => expect([...pattern].reduce((sum, w) => sum + Number(w), 0)).toBe(index === 106 ? 13 : 11));
    expect(code128Values("AB")).toEqual([104, 33, 34, 102, 106]);
  });
  it("SVG bars cover the modules; doc numbers with digits, letters and hyphens", () => {
    for (const text of ["QT2610001", "PO-2611-001", "ab_9"]) {
      const widths = code128Widths(text);
      expect(widths.reduce((sum, w) => sum + w, 0)).toBe(11 * (text.length + 2) + 13);
      const svg = code128Svg(text, 120, 18);
      expect(svg).toContain(`viewBox="0 0 ${widths.reduce((sum, w) => sum + w, 0) + 2 * QUIET_MODULES} 18"`);
      expect(svg.match(/<rect /g)).toHaveLength(Math.ceil(widths.length / 2));
      expect(svg).not.toContain(text);
    }
  });
});

describe("UT-EP-11 caps and dialog helpers", () => {
  it("caps (1,000 / 300 / 5,000 / 100 / 2,000 / setup 1,000) and the over-cap text", () => {
    expect([limits.PDF_ROWS_MAX, limits.PDF_PHOTOS_MAX, limits.EXCEL_ROWS_MAX, limits.DAYBOOK_DOCS_MAX, limits.DAYBOOK_LINES_MAX, limits.SETUP_LIST_MAX]).toEqual([1000, 300, 5000, 100, 2000, 1000]);
    expect(limits.IMAGE_CONCURRENCY).toBe(4);
    expect(limits.PHOTO_PX).toBe(96);
    expect(limits.overCapText(1234, 1000)).toBe("Too many rows (1,234). Narrow the filters to 1,000 or fewer.");
  });

  it("primary block, footer summary, ROWS default, arrow keys and focus trap", () => {
    const target = documentTarget("quotation");
    const settings = defaultSettings(target);
    const doc = buildDocument({ target: "quotation", docNo: "QT1", status: "APPROVED", docDate: "2026-10-01", lines: [{ stone: "Ruby", pcs: 1 }] }, { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: null });
    expect(primaryBlock(doc, settings, target)).toBeNull();
    expect(primaryBlock(doc, { ...settings, columns: [] }, target)).toBe("Choose at least one column");
    expect(primaryBlock({ ...doc, rows: [] }, settings, target)).toBe("Nothing to print");
    expect(footerSummary({ target }, doc, 1)).toBe("1 item · 9 columns · 1 page · A4 portrait");
    expect(footerSummary({ target: { ...target, variant: "fixed" } }, doc, null)).toBe("Prints as shown · A4 portrait · … pages");
    expect(defaultRowScope([{ value: "page", title: "", description: "", count: 1 }, { value: "all", title: "", description: "", count: 2000, disabledReason: "x" }], "all")).toBe("page");
    expect(arrowIndex(1, "ArrowRight", 2)).toBe(0);
    expect(arrowIndex(0, "ArrowLeft", 2)).toBe(1);
    expect(arrowIndex(0, "Enter", 2)).toBeNull();
    expect(trapIndex(4, 5, false)).toBe(0);
    expect(trapIndex(0, 5, true)).toBe(4);
    expect(trapIndex(2, 5, false)).toBeNull();
    vi.restoreAllMocks();
  });
});
