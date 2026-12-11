import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { documentJob, documentBlock, DELETED_TEXT, SAVE_FIRST } from "@/features/export-print/components/document-export";
import { ExportPrintDialog, SegmentedRadio, SettingsColumn } from "@/features/export-print/components/export-print-dialog";
import { fitScale, PreviewPage } from "@/features/export-print/components/preview";
import { NoticeBar, excelErrorMessage, excelScopeOf } from "@/features/export-print/components/use-export-print";
import { ExcelCapError } from "@/features/export-print/model/errors";
import type { ExportJob } from "@/features/export-print/model/job";
import { defaultSettings } from "@/features/export-print/model/settings";
import { PrintReadError } from "@/features/export-print/data/reads";
import { buildDocument, documentTarget, NO_TERMS_REASON, type DocumentSource } from "@/features/export-print/targets/documents";
import { DAYBOOK_TARGET } from "@/features/export-print/targets/daybook";
import { buildMemoOutstanding, memoOutstandingTarget } from "@/features/export-print/targets/memo-outstanding";
import { flatJob, rowOptions } from "@/features/export-print/targets/reports";
import { stockCardListReport } from "@/features/export-print/targets/reports/stock-reports";
import { PURCHASE_OUTSTANDING_SPEC } from "@/features/purchase-outstanding/api";
import { QuotationHeader } from "@/features/quotation/components/header/QuotationHeader";
import { item, row } from "../memo-outstanding-vendor/fixtures";
import { composeInput, CONTEXT } from "./compose";

/** export-print UT-EP-12 / 13 / 15 and PG-EP (static): the dialog, preview, header wiring and the lazy-loading rule. */

const source: DocumentSource = { target: "quotation", docNo: "QT2610001", status: "APPROVED", docDate: "2026-10-01", lines: [{ stone: "Ruby", pcs: 1, amount: "10" }, { stone: "Sapphire", pcs: 2, amount: "20" }], currency: "THB", grandTotal: "30" };
const render = (element: ReactElement) => renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, element));
const dialog = (job: ExportJob) => render(createElement(ExportPrintDialog, { job, userId: null, userName: "Aom", places: { weightPlaces: 2, pricePlaces: 2 }, onClose: vi.fn(), engine: () => new Promise<never>(() => undefined) }));

describe("UT-EP-12 ExportPrintDialog", () => {
  it("V1: dialog semantics, title, COLUMNS / INCLUDE / PAPER, preview toolbar, Cancel and the primary button (loading)", () => {
    const html = dialog(documentJob(source) as ExportJob);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Export / Print · Quotation QT2610001");
    for (const section of ["Columns", "Include", "Paper"]) expect(html).toContain(`<span>${section}</span>`);
    expect(html).not.toContain("<span>Rows</span>");
    expect(html).toContain("11 of 13");
    expect(html).toContain("Select all");
    expect(html).toContain("Reset");
    expect(html).toContain("Preview · ");
    expect(html).toContain("PDF · A4 portrait");
    expect(html).toContain("Preparing preview…");
    expect(html).toContain(">Cancel<");
    expect(/<button[^>]*data-primary[^>]*>/.exec(html)?.[0]).toContain('disabled=""');
    expect(html).toContain("Print / Save as PDF");
    expect(html).not.toContain('aria-label="Close"');
  });

  it("V2: ROWS radio group with selected / page / all (over the cap disabled with the reason)", () => {
    const job = flatJob(stockCardListReport(), { selected: [{}] as never[], page: [{}, {}] as never[], total: 1500, fetchAll: async () => [] }, { filters: [], fileName: "x" });
    const html = dialog(job as ExportJob);
    expect(html).toContain("<span>Rows</span>");
    expect(html).toContain('role="radiogroup" aria-label="Rows"');
    expect(html).toContain("Selected rows only");
    expect(html).toContain("This table page only");
    expect(html).toContain("All cards that match");
    expect(html).toContain("Too many rows (1,500). Narrow the filters to 1,000 or fewer.");
    expect(html).toMatch(/<input type="radio"[^>]*checked=""/);
  });

  it("V3: no settings column (Prints as shown)", () => {
    const job = { target: DAYBOOK_TARGET, heading: "Export / Print · Daybook Report · Detail", load: () => new Promise(() => undefined), compose: () => { throw new Error("x"); }, fileName: "d" } as unknown as ExportJob;
    const html = dialog(job);
    expect(html).toContain("Export / Print · Daybook Report · Detail");
    expect(html).not.toContain("<span>Columns</span>");
    expect(html).not.toContain("<span>Paper</span>");
  });

  it("settings column: locked identity column, no-columns message, disabled Terms & conditions with its reason", () => {
    const job = documentJob(source) as ExportJob;
    const settings = { ...defaultSettings(job.target), columns: [] };
    const html = renderToStaticMarkup(createElement(SettingsColumn, { job, settings, dispatch: vi.fn(), scope: null, onScope: vi.fn(), disabledInclude: { payment: NO_TERMS_REASON } }));
    expect(html).toContain("Choose at least one column");
    expect(html).toContain(NO_TERMS_REASON);
    expect(html).toContain("Terms &amp; conditions");
    expect(html).not.toContain("Payment details");
    expect(html).toMatch(/<input type="checkbox" class="sr-only" disabled=""/);
  });

  it("segmented radios: role radiogroup, aria-checked, roving tabindex", () => {
    const html = renderToStaticMarkup(createElement(SegmentedRadio, { label: "Paper size", value: "A4", options: [{ value: "A4", label: "A4" }, { value: "LETTER", label: "Letter" }], onChange: vi.fn() }));
    expect(html).toContain('role="radiogroup" aria-label="Paper size"');
    expect(html).toMatch(/role="radio" aria-checked="true" tabindex="0"[^>]*>A4</);
    expect(html).toMatch(/role="radio" aria-checked="false" tabindex="-1"[^>]*>Letter</);
  });
});

describe("UT-EP-13 preview", () => {
  it("page 1 with one sample row and '… n more items in the file'; the page box follows paper / orientation", () => {
    const settings = defaultSettings(documentTarget("quotation"));
    const doc = buildDocument(source, { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: null });
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "Preview of page 1 of 1, A4 portrait" }));
    expect(html).toContain('role="img" aria-label="Preview of page 1 of 1, A4 portrait"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Ruby");
    expect(html).not.toContain("Sapphire");
    expect(html).toContain("… 1 more items in the file");
    expect(html).toContain('data-paper="A4-portrait"');
    expect(html).toContain("width:595.28px");
    const landscape = renderToStaticMarkup(createElement(PreviewPage, { doc: { ...doc, paper: "LETTER", orientation: "landscape" }, pages: 1, label: "x" }));
    expect(landscape).toContain("width:792px");
    expect(fitScale({ width: 595, height: 842 }, { width: 600, height: 421 })).toBeCloseTo(0.5);
    expect(fitScale({ width: 595, height: 842 }, { width: 0, height: 0 })).toBe(0.6);
  });

  it("owner 2026-12-11: the signature lines sit at the bottom of the preview sheet, as in the PDF", () => {
    const settings = defaultSettings(documentTarget("quotation"));
    const doc = buildDocument(source, { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: null });
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html).toContain("class=\"flex flex-col overflow-hidden border");
    expect(html).toContain("data-signatures=\"true\" class=\"mt-auto flex gap-6 pt-6\"");
  });

  it("INCLUDE toggles blocks: no summary / words without them", () => {
    const target = documentTarget("quotation");
    const settings = defaultSettings(target);
    const doc = buildDocument(source, { settings, include: new Set(["note"]), places: { weightPlaces: 2, pricePlaces: 2 }, context: null });
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html).not.toContain("Grand total");
    expect(html).not.toContain("Prepared by");
  });

  it("company-bank-accounts revision 2: Company Profile terms print as one 'Terms & conditions' block, never 'Payment details'", () => {
    const settings = defaultSettings(documentTarget("quotation"));
    const doc = buildDocument({ ...source, note: "Deliver Friday" }, { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: CONTEXT });
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html.match(/Terms &amp; conditions/g)).toHaveLength(1);
    expect(html).toContain(CONTEXT.company!.bankDetails);
    expect(html).toContain("Deliver Friday");
    expect(html).not.toContain("Payment details");
  });

  it("report preview: title block, cards, group row and the grand total", () => {
    const target = memoOutstandingTarget(PURCHASE_OUTSTANDING_SPEC);
    const doc = buildMemoOutstanding(PURCHASE_OUTSTANDING_SPEC, "Purchase Outstanding", [{ row: row(), items: [item()] }], composeInput(target), { filters: [], cards: [{ title: "Documents", value: "1" }] });
    const html = renderToStaticMarkup(createElement(PreviewPage, { doc, pages: 1, label: "x" }));
    expect(html).toContain("Purchase Outstanding");
    expect(html).toContain("Documents");
    expect(html).toContain(row().docNo);
    expect(html).toContain("Grand total");
  });
});

describe("FE-EP-006 header wiring and availability (S-08 / S-09)", () => {
  it("Print / Excel enabled for a saved document in view mode; disabled with the reason otherwise", () => {
    expect(documentBlock({ saved: true, editing: false, deleted: false })).toBeNull();
    expect(documentBlock({ saved: false, editing: true, deleted: false })).toBe(SAVE_FIRST);
    expect(documentBlock({ saved: true, editing: true, deleted: false })).toBe(SAVE_FIRST);
    expect(documentBlock({ saved: true, editing: false, deleted: true })).toBe(DELETED_TEXT);
    const base = { docNo: "QT1", isPreview: false, mode: "view" as const, saving: false, canSave: false, canCreate: false, canEdit: false, canDelete: false, actions: { onCancel: vi.fn(), onSave: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onDuplicate: vi.fn(), onRefresh: vi.fn() } };
    const html = renderToStaticMarkup(createElement(QuotationHeader, { ...base, exportActions: { print: { onClick: vi.fn() }, excel: { onClick: vi.fn(), disabledReason: "You don't have permission to export to Excel" } } }));
    expect(html).toMatch(/<button[^>]*aria-label="Print"[^>]*>/);
    expect(html).not.toMatch(/<button[^>]*aria-label="Print"[^>]*disabled=""/);
    expect(html).toMatch(/<span title="You don&#x27;t have permission to export to Excel"><button[^>]*aria-label="Export Excel"[^>]*disabled=""/);
    const busy = renderToStaticMarkup(createElement(QuotationHeader, { ...base, exportActions: { excel: { onClick: vi.fn(), busy: true } } }));
    expect(busy).toContain('aria-busy="true"');
  });

  it("Excel scope and errors; toast with Download PDF", () => {
    const job = flatJob(stockCardListReport(), { selected: [], page: [], total: 3, fetchAll: async () => [] }, { filters: [], fileName: "x" }) as ExportJob;
    expect(excelScopeOf(job)).toBe("all");
    const withSelection = flatJob(stockCardListReport(), { selected: [{}] as never[], page: [], total: 3 }, { filters: [], fileName: "x" }) as ExportJob;
    expect(excelScopeOf(withSelection)).toBe("selected");
    expect(excelScopeOf(documentJob(source) as ExportJob)).toBeNull();
    expect(excelErrorMessage(new ExcelCapError(6000))).toBe("Too many rows (6,000). Narrow the filters to 5,000 or fewer.");
    expect(excelErrorMessage(new PrintReadError("PERMISSION_DENIED", 403))).toBe("You don't have permission to export this.");
    expect(excelErrorMessage(new Error("x"))).toBe("Couldn't create the Excel file. Try again.");
    const html = renderToStaticMarkup(createElement(NoticeBar, { notice: { message: "Your browser blocked the print window.", action: { label: "Download PDF", onClick: vi.fn() } }, onClose: vi.fn() }));
    expect(html).toContain('role="status"');
    expect(html).toContain("Download PDF");
    expect(rowOptions({ selected: [], page: [1, 2], total: null, fetchAll: async () => [] }, ["row", "rows"]).options.map((option) => option.value)).toEqual(["page", "all"]);
  });
});

const SRC = join(__dirname, "../../src");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe("UT-EP-15 lazy loading and PG-EP no window.print()", () => {
  const all = files(SRC).map((path) => ({ path: relative(SRC, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));
  it("pdfmake and write-excel-file are imported only with import() (never statically), and vfs_fonts never", () => {
    for (const file of all) {
      expect(file.text, file.path).not.toMatch(/^\s*import[^;]*from\s+["'](pdfmake|write-excel-file)/m);
      expect(file.text, file.path).not.toContain("vfs_fonts");
    }
    expect(all.filter((file) => /import\("pdfmake\/build\/pdfmake"\)/.test(file.text)).map((file) => file.path)).toEqual(["features/export-print/pdf/engine.ts"]);
    expect(all.filter((file) => /import\("write-excel-file\/browser"\)/.test(file.text)).map((file) => file.path)).toEqual(["features/export-print/excel/write.ts"]);
  });
  it("no window.print(), beforeprint handler or print-view left; every Excel icon is wired", () => {
    for (const file of all) {
      expect(file.text, file.path).not.toContain("window.print(");
      expect(file.text, file.path).not.toContain('"beforeprint"');
      expect(file.text, file.path).not.toContain("Excel export isn't available yet");
      expect(file.text, file.path).not.toContain("Printing isn't available yet");
    }
    expect(all.filter((file) => /print-view|print\.module\.css|PrintFrame/.test(file.path + file.text)).map((file) => file.path)).toEqual([]);
  });
});

describe("dialog layering (owner 2026-12-11)", () => {
  it("renders on document.body through a portal, so the sticky Daybook panel's stacking context cannot put page headers above it", () => {
    const source = readFileSync("src/features/export-print/components/export-print-dialog.tsx", "utf8");
    expect(source).toContain("import { createPortal } from \"react-dom\";");
    expect(source).toContain("createPortal(content, document.body)");
    expect(source).toContain("fixed inset-0 z-[60]");
  });
});
