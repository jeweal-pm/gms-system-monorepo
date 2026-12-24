import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";
import writeXlsxFile from "write-excel-file/node";
import { safeText, sheetName, toSheet } from "@/features/export-print/excel/sheet";
import type { DocumentPrint, ReportPrint, ReportRow } from "@/features/export-print/model/doc";
import { pageDocument, pageReport } from "@/features/export-print/model/paging";
import { defaultSettings } from "@/features/export-print/model/settings";
import { buildPdf } from "@/features/export-print/pdf/build";
import { plannedPages, toDefinition } from "@/features/export-print/pdf/definition";
import { failedCount, isSameOriginPath, loadImages } from "@/features/export-print/pdf/images";
import { printPdf, safeFileName, type PrintEnv } from "@/features/export-print/pdf/print";
import { buildDocument, documentTarget, type DocumentSource, type SourceLine } from "@/features/export-print/targets/documents";
import { CONTEXT, texts } from "./compose";
import { nodePdfEngine } from "./pdf-node";

/** export-print UT-EP-07…10, 11 (images), 14 (print helper): paging, pdfmake definitions, Excel builders. */

const line = (i: number, patch: Partial<SourceLine> = {}): SourceLine => ({
  lot: `L-${i}`,
  photo: i % 2 ? `/api/v1/quotation/photos/p${i}` : null,
  stone: "ทับทิม Ruby",
  details: "Oval · 7 × 5 mm · Red",
  certificate: "GIA 1234",
  pcs: 1,
  weightCt: "1.250",
  unitPrice: "45000",
  priceUnit: "CT",
  discount: i === 1 ? { percent: "5" } : null,
  amount: "56250.00",
  ...patch,
});
const source = (n: number, patch: Partial<DocumentSource> = {}): DocumentSource => ({
  target: "quotation",
  docNo: "QT2610001",
  status: "DRAFT",
  docDate: "2026-10-01",
  dueDate: "2026-10-31",
  dueLabel: "Valid until",
  sales: "Aom",
  party: { name: "Royal Crown Jewelers", lines: ["1 Silom Road", "Bangkok"] },
  shipTo: { name: "Royal Crown Jewelers", lines: ["Warehouse 2"] },
  currency: "THB",
  ref: "PO-77",
  lines: Array.from({ length: n }, (_, i) => line(i + 1)),
  summary: [{ label: "Subtotal", value: String(56250 * n) }, { label: "Bill discount 5%", value: "100", negative: true }, { label: "VAT 7%", value: "10" }],
  grandTotal: String(56250 * n),
  note: "Prices valid 30 days",
  ...patch,
});
const quotation = (n: number, patch: Partial<DocumentSource> = {}, settings = defaultSettings(documentTarget("quotation"))): DocumentPrint =>
  buildDocument(source(n, patch), { settings, include: new Set(settings.include), places: { weightPlaces: 2, pricePlaces: 2 }, context: CONTEXT });

describe("UT-EP-07b signature lines pinned above the footer (owner 2026-12-11)", () => {
  type Node = { absolutePosition?: { x: number; y: number }; columns?: unknown[]; margin?: number[]; unbreakable?: boolean; text?: string };
  const flatten = (node: unknown): Node[] => {
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (!node || typeof node !== "object") return [];
    const self = node as Node & { stack?: unknown; content?: unknown };
    return [self, ...flatten(self.stack), ...flatten(self.content)];
  };

  it.each([2, 40])("a %i-row quotation draws its signatures at the bottom of the last page, after a reserved spacer", async (rows) => {
    const { SIGNATURE_HEIGHT, SIGNATURE_RESERVE } = await import("@/features/export-print/pdf/definition");
    const doc = quotation(rows);
    const definition = toDefinition(doc, null, { pages: 0 }) as { content: unknown; pageMargins: number[] };
    const nodes = flatten(definition.content);
    const pinned = nodes.filter((node) => node.absolutePosition);
    expect(pinned).toHaveLength(1);
    const height = doc.orientation === "landscape" ? 595.28 : 841.89;
    expect(pinned[0]!.absolutePosition!.y).toBeCloseTo(height - definition.pageMargins[3]! - 8 - SIGNATURE_HEIGHT, 0);
    const spacerIndex = nodes.findIndex((node) => node.margin?.[1] === SIGNATURE_RESERVE && node.unbreakable && node.text === " ");
    expect(spacerIndex).toBeGreaterThan(-1);
    expect(spacerIndex).toBeLessThan(nodes.indexOf(pinned[0]!));
    expect(JSON.stringify(pinned[0])).toContain("Prepared by");
  });
});

describe("UT-EP-07 document paging", () => {
  it("rows never split; carried / brought forward sums; lower blocks kept together", () => {
    const one = pageDocument(quotation(4));
    expect(one.pages).toEqual([[0, 1, 2, 3]]);
    const many = pageDocument(quotation(40));
    expect(many.pages.flat()).toEqual(Array.from({ length: 40 }, (_, i) => i));
    expect(many.pages.length).toBeGreaterThan(2);
    const counter = { pages: 0 };
    const definition = JSON.stringify(toDefinition(quotation(40), null, counter));
    expect(definition).toContain("Carried forward to page 2");
    expect(definition).toContain("Brought forward from page 1");
    expect(definition).toContain("No. QT2610001");
  });

  it("company-bank-accounts revision 2: the PDF prints Company Profile terms under 'Terms & conditions' (no Payment details)", () => {
    const definition = JSON.stringify(toDefinition(quotation(2), null, { pages: 0 }));
    expect(definition.match(/Terms & conditions/g)).toHaveLength(1);
    expect(definition).not.toContain("Payment details");
    expect(definition).toContain("Prices valid 30 days");
  });
});

const report = (groups: number, stones: number, signatures = false): ReportPrint => {
  const rows: ReportRow[] = [];
  for (let g = 0; g < groups; g += 1) {
    rows.push({ type: "group", id: `g${g}`, title: `MR-${g}`, parts: [{ text: "Due 01/11/2026" }, { text: "20d overdue", tone: "danger" }] });
    for (let s = 0; s < stones; s += 1) rows.push({ type: "row", group: `g${g}`, cells: { memo: { text: "Sapphire", lines: [{ text: "Oval", tone: "muted" }, { text: "L-1 · Vault", tone: "small" }] }, pcs: { text: "1", value: 1 } } });
    rows.push({ type: "subtotal", group: `g${g}`, label: `Subtotal MR-${g}`, cells: { pcs: { text: String(stones), value: stones } } });
  }
  rows.push({ type: "total", label: "Grand total", cells: { pcs: { text: String(groups * stones), value: groups * stones, lines: [{ text: "12.00 USD", tone: "strong" }] } } });
  return {
    kind: "report",
    style: signatures ? "daybook" : "report",
    paper: "A4",
    orientation: "portrait",
    kicker: "SIAM GEMS · REPORT",
    title: "Purchase Outstanding",
    subtitle: "Stone detail",
    pairs: [["As of", "07/12/2026"]],
    cards: [{ title: "Documents", value: "3" }],
    columns: [
      { key: "memo", label: "Memo / Stone", width: "*" },
      { key: "pcs", label: "Pcs", group: "Balance", band: true, align: "right", width: 30 },
    ],
    rows,
    continuedTitle: "· stone detail (continued)",
    continuedRight: "As of 07/12/2026",
    footer: "Purchase Outstanding",
    signatures: signatures ? ["Printed by", "Checked by"] : null,
    noun: "stone lines",
    sheet: "Purchase Outstanding",
  };
};

describe("UT-EP-08 report paging", () => {
  it("a long memo continues on the next page with '(continued)' and the note; subtotal after its last stone", () => {
    const plan = pageReport(report(1, 40));
    expect(plan.pages.length).toBeGreaterThan(1);
    expect(plan.pages[0]!.at(-1)).toEqual({ type: "continues", title: "MR-0", page: 2 });
    expect(plan.pages[1]![0]).toMatchObject({ type: "continued" });
    const all = plan.pages.flat();
    expect(all.findIndex((row) => row.type === "subtotal")).toBeGreaterThan(all.findLastIndex((row) => row.type === "row"));
    const definition = JSON.stringify(toDefinition(report(1, 40), null, { pages: 0 }));
    expect(definition).toContain("MR-0 continues on page 2 · subtotal there");
    expect(definition).toContain("MR-0 (continued)");
    expect(definition).toContain("· stone detail (continued)");
  });
  it("every page's table gets its own header rows, labels included (owner 2026-12-18: pages 2+ printed a blank header)", () => {
    const definition = toDefinition(report(1, 40), null, { pages: 0 }) as { content: { stack: { table?: { headerRows: number; body: { text?: string }[][] } }[] }[] };
    const tables = definition.content.flatMap((page) => page.stack ?? []).map((block) => block.table).filter((table) => table !== undefined);
    expect(tables.length).toBeGreaterThan(1);
    const heads = tables.map((table) => table.body.slice(0, table.headerRows));
    for (const head of heads.slice(1)) {
      expect(head).toEqual(heads[0]);
      expect(head).not.toBe(heads[0]);
      head.forEach((row, index) => expect(row).not.toBe(heads[0]![index]));
    }
    expect(heads[1]!.flat().some((cell) => typeof cell.text === "string" && cell.text.length > 0)).toBe(true);
  });
  it("short groups never get a continuation note", () => {
    const plan = pageReport(report(3, 2));
    expect(plan.pages).toHaveLength(1);
    expect(plan.pages[0]!.some((row) => row.type === "continues")).toBe(false);
  });
});

describe("UT-EP-09 pdfmake definitions", () => {
  it("V1: column set follows settings; Unit off appends the unit to the price; Letter / landscape page setup", () => {
    const target = documentTarget("quotation");
    const settings = { ...defaultSettings(target), paper: "LETTER" as const, orientation: "landscape" as const };
    const doc = quotation(2, {}, settings);
    expect(doc.columns.map((column) => column.key)).toEqual(["no", "lot", "photo", "stone", "pcs", "cts", "price", "disc", "amount"]);
    expect(doc.rows[0]!.price!.text).toBe("45,000.00 /ct");
    const withUnit = quotation(2, {}, { ...settings, columns: [...settings.columns, "unit"] });
    expect(withUnit.rows[0]!.price!.text).toBe("45,000.00");
    const definition = toDefinition(doc, null, { pages: 0 }) as { pageSize: string; pageOrientation: string; pageMargins: number[] };
    expect(definition).toMatchObject({ pageSize: "LETTER", pageOrientation: "landscape", pageMargins: [24, 24, 24, 40] });
    const text = JSON.stringify(definition);
    expect(text).toContain("Grand total");
    expect(text).toContain("One hundred twelve thousand five hundred baht only");
    expect(text).toContain("Kasikorn Bank");
    expect(text).toContain("Prepared by");
    expect(text).toContain("Accepted by customer");
    expect(text).toContain("<svg");
    expect(text).toContain("QUOTATION TO");
    expect(text).toContain("Valid until");
    expect(doc.statusText).toBe("Draft");
  });

  it("images: data URLs when loaded, same-size placeholders otherwise; pdfmake fetches nothing", () => {
    const doc = quotation(1);
    const url = doc.rows[0]!.photo!.photo!;
    const withImage = JSON.stringify(toDefinition(doc, new Map([[url, "data:image/jpeg;base64,AAAA"]]), { pages: 0 }));
    expect(withImage).toContain("data:image/jpeg;base64,AAAA");
    expect(JSON.stringify(toDefinition(doc, null, { pages: 0 }))).not.toContain("/api/v1/");
  });

  it("V2 / V3: two-row header in the light Total colour with the Balance band (report), header and signatures (daybook)", () => {
    const text = JSON.stringify(toDefinition(report(1, 2), null, { pages: 0 }));
    // Owner 2026-12-23: headers are light teal #D3E5E6 (a step darker than Total), dark text; the old dark teal is gone.
    expect(text).toContain('"color":"#1C252E","fillColor":"#D3E5E6"');
    expect(text).toContain("#DED2F0");
    expect(text).toContain("Balance");
    const daybook = JSON.stringify(toDefinition(report(1, 2, true), null, { pages: 0 }));
    expect(daybook).not.toContain("#02474E");
    expect(daybook).toContain('"fillColor":"#D3E5E6"');
    expect(daybook).toContain("Checked by");
  });
});

describe("IT-EP-01 PDF built by pdfmake 0.3.15 (node) with the vendored fonts", () => {
  it("4 lines fit on 1 page, 15 lines on 2 pages; the page count matches the paging plan", async () => {
    const engine = nodePdfEngine();
    const small = await buildPdf(engine, quotation(4), null);
    expect(small.pages).toBe(1);
    expect(new TextDecoder("latin1").decode(small.bytes.slice(0, 5))).toBe("%PDF-");
    const large = await buildPdf(engine, quotation(15), null);
    expect(large.pages).toBe(2);
    expect(large.pages).toBe(plannedPages(quotation(15), large.fit));
    const memo = await buildPdf(engine, report(2, 30), null);
    expect(memo.pages).toBe(plannedPages(report(2, 30), memo.fit));
  }, 60_000);
});

describe("UT-EP-10 Excel builders", () => {
  it("columns follow settings, numbers stay numbers with formats, photos are left out, total row", () => {
    const doc = quotation(3);
    const sheet = toSheet(doc);
    expect(sheet.sheet).toBe("Quotation QT2610001");
    expect(sheet.data[0]!.map((cell) => cell?.value)).toEqual(["#", "Lot no.", "Stone", "Pcs.", "Cts.", "Price / Unit", "Disc.", "Amount"]);
    const amount = sheet.data[1]!.at(-1)!;
    expect(amount).toMatchObject({ value: 56250, type: Number, format: "#,##0.00" });
    expect(sheet.data.at(-1)![0]).toMatchObject({ value: "Total 3 items", fontWeight: "bold" });
    expect(sheet.data.at(-1)!.at(-1)).toMatchObject({ value: 168750 });
  });

  it("formula-injection guard, sheet and file names", () => {
    expect(safeText("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(safeText("+66 2")).toBe("'+66 2");
    expect(safeText("-x")).toBe("'-x");
    expect(safeText("@me")).toBe("'@me");
    expect(safeText("Ruby")).toBe("Ruby");
    expect(sheetName("Memo Outstanding – From Vendor [all]: x/y?")).toHaveLength(31);
    expect(sheetName("a[b]:c*d?e/f\\g")).toBe("a b c d e f g");
    expect(safeFileName("QT 2610/001", "pdf")).toBe("QT-2610-001.pdf");
    expect(safeFileName("ทับทิม", "xlsx")).toBe("export.xlsx");
  });

  it("the written .xlsx has no formula cells and numeric cells (write-excel-file 4.1.1)", async () => {
    const doc = quotation(1, { lines: [line(1, { stone: "=HYPERLINK(\"x\")" })] });
    const sheet = toSheet(doc);
    const buffer = await writeXlsxFile(sheet.data as never, { sheet: sheet.sheet, columns: sheet.columns }).toBuffer();
    const require = createRequire(import.meta.url);
    const { unzipSync, strFromU8 } = require(require.resolve("fflate", { paths: [require.resolve("write-excel-file/node")] })) as { unzipSync(data: Uint8Array): Record<string, Uint8Array>; strFromU8(data: Uint8Array): string };
    const files = unzipSync(new Uint8Array(buffer));
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    expect(xml).not.toContain("<f>");
    expect(xml).toMatch(/<c r="H2"[^>]*><v>56250<\/v>/);
    expect(strFromU8(files["xl/sharedStrings.xml"] ?? new Uint8Array()) + xml).toContain("'=HYPERLINK");
  });
});

describe("UT-EP-11 images", () => {
  it("same-origin only, concurrency 4, failed photo → placeholder, logo at 160 px PNG", async () => {
    let active = 0;
    let peak = 0;
    const fetch = vi.fn(async (url: string) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return new Response(url.includes("bad") ? null : "img", { status: url.includes("bad") ? 404 : 200 });
    }) as unknown as typeof globalThis.fetch;
    const encode = vi.fn(async (_blob: Blob, px: number, type: string) => `data:${type};${px}`);
    const urls = ["/logo", ...Array.from({ length: 9 }, (_, i) => `/p/${i}`), "/p/bad", "https://evil.test/x.jpg"];
    const images = await loadImages(urls, { logo: "/logo", fetch, encode });
    expect(peak).toBeLessThanOrEqual(4);
    expect(images.get("/logo")).toBe("data:image/png;160");
    expect(images.get("/p/0")).toBe("data:image/jpeg;96");
    expect(images.get("/p/bad")).toBeNull();
    expect(images.get("https://evil.test/x.jpg")).toBeNull();
    expect(fetch).not.toHaveBeenCalledWith("https://evil.test/x.jpg", expect.anything());
    expect(failedCount(images, "/logo")).toBe(2);
    expect(isSameOriginPath("//evil.test")).toBe(false);
  });
});

describe("UT-EP-14 print helper", () => {
  const env = (opts: { frameThrows?: boolean; tab?: boolean }) => {
    const timers: (() => void)[] = [];
    const revoked: string[] = [];
    const frame = {
      style: { cssText: "" },
      setAttribute: vi.fn(),
      remove: vi.fn(),
      onload: null as null | (() => void),
      contentWindow: opts.frameThrows ? null : { focus: vi.fn(), print: vi.fn() },
      set src(_value: string) {
        queueMicrotask(() => frame.onload?.());
      },
    };
    const value: PrintEnv = {
      document: { createElement: () => frame, body: { appendChild: vi.fn() } } as unknown as Document,
      open: vi.fn(() => (opts.tab ? ({} as Window) : null)),
      createUrl: () => "blob:pdf",
      revokeUrl: (url) => void revoked.push(url),
      setTimeout: (fn) => void timers.push(fn),
    };
    return { value, frame, timers, revoked };
  };
  const blob = new Blob(["%PDF-"], { type: "application/pdf" });

  it("prints through the hidden iframe and revokes the URL after the timer", async () => {
    const e = env({});
    await expect(printPdf(blob, e.value)).resolves.toBe("printed");
    expect(e.frame.contentWindow!.print).toHaveBeenCalled();
    expect(e.revoked).toEqual([]);
    e.timers.forEach((fn) => fn());
    expect(e.revoked).toEqual(["blob:pdf"]);
  });
  it("falls back to a new tab, then reports blocked (Download PDF)", async () => {
    await expect(printPdf(blob, env({ frameThrows: true, tab: true }).value)).resolves.toBe("tab");
    await expect(printPdf(blob, env({ frameThrows: true, tab: false }).value)).resolves.toBe("blocked");
  });
});

describe("view-model texts", () => {
  it("V1 keeps ship-to, sales and customer ref.", () => {
    const text = texts(quotation(1));
    expect(text).toContain("SHIP TO");
    expect(text).toContain("Customer ref.");
    expect(text).toContain("Sales");
  });
});

describe("Export / Print dialog size (owner 2026-12-18)", () => {
  it("every variant opens at the same width; no narrower 'prints as shown' dialog", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync("src/features/export-print/components/export-print-dialog.tsx", "utf8");
    expect(source).toContain("lg:w-[min(1480px,calc(var(--app-vw)-64px))]");
    expect(source).not.toContain("900px");
  });
});
