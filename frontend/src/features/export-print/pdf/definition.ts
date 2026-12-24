import { pageSize, type Cell, type DocColumn, type DocumentPrint, type Pair, type Part, type PrintChrome, type PrintDoc, type ReportPrint, type Tone } from "../model/doc";
import { EN_CHROME } from "../model/print-text";
import { BOTTOM, MARGIN, pageDocument, pageReport, type PageRow } from "../model/paging";
import { breakThai } from "../model/thai";
import { code128Svg } from "./barcode";
import type { PdfDefinition } from "./engine";

/**
 * FE-EP-004 / FE-EP-007 / FE-EP-009 pdfmake document definitions (ui-spec "PDF layout rules", design-system "PDF
 * tokens"). `images` maps a photo / logo URL to its downscaled data URL; null = the page-count run, where every image
 * is a same-size placeholder. `counter.pages` receives pdfmake's page count from the footer.
 */

type Node = Record<string, unknown> | string;
export type Images = ReadonlyMap<string, string | null> | null;

export const COLOR = {
  text: "#1C252E",
  muted: "#6B7480",
  divider: "#E3E6EA",
  head: "#02474E",
  band: "#EEF5F5",
  /** Owner 2026-12-23: the table header, a step darker than the Total colour. */
  headLight: "#D3E5E6",
  group: "#E9ECEE",
  grand: "#1C252E",
  balanceHead: "#DED2F0",
  balanceBody: "#F5F2FB",
  danger: "#D92D20",
} as const;

const t = (text: string) => breakThai(text);

const TONE: Record<Tone, Record<string, unknown>> = {
  muted: { color: COLOR.muted, fontSize: 7 },
  small: { color: COLOR.muted, fontSize: 6.5 },
  danger: { color: COLOR.danger, fontSize: 7 },
  strong: { bold: true },
};

const partNode = (part: Part) => ({ text: t(part.text), ...(part.tone ? TONE[part.tone] : { color: COLOR.muted, fontSize: 7 }) });

const PLACEHOLDER_LAYOUT = {
  hLineWidth: () => 0.5,
  vLineWidth: () => 0.5,
  hLineColor: () => COLOR.divider,
  vLineColor: () => COLOR.divider,
  paddingLeft: () => 0,
  paddingRight: () => 0,
  paddingTop: () => 0,
  paddingBottom: () => 0,
};

function photoNode(url: string | null, images: Images, c: PrintChrome, size = 36): Node {
  const data = url && images ? images.get(url) : null;
  if (data) return { image: data, width: size, height: size };
  return {
    table: { widths: [size], heights: [size], body: [[{ text: t(c.photo), fontSize: 6, color: COLOR.muted, alignment: "center", margin: [0, size / 2 - 4, 0, 0] }]] },
    layout: PLACEHOLDER_LAYOUT,
  };
}

function cellNode(cell: Cell | undefined, column: DocColumn, images: Images, c: PrintChrome, extra: Record<string, unknown> = {}): Record<string, unknown> {
  if (!cell) return { text: "", ...extra };
  if (cell.photo !== undefined) return { stack: [photoNode(cell.photo, images, c)], ...extra };
  const main = { text: t(cell.text), ...(cell.strong ? { font: "PlexMedium" } : {}) };
  const alignment = column.align ?? "left";
  if (!cell.lines?.length) return { ...main, alignment, ...extra };
  return { stack: [main, ...cell.lines.map(partNode)], alignment, ...extra };
}

const pairsTable = (pairs: readonly Pair[], width: number | "*" = "*") => ({
  table: {
    widths: [width === "*" ? "*" : width * 0.45, "auto"],
    body: pairs.map(([label, value]) => [
      { text: t(label), color: COLOR.muted },
      { text: t(value), alignment: "right" },
    ]),
  },
  layout: "noBorders",
});

const divider = (width: number, margin: number[] = [0, 8, 0, 8]) => ({
  canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.5, lineColor: COLOR.divider }],
  margin,
});

const TABLE_LAYOUT = {
  hLineWidth: (i: number, node: { table: { body: unknown[] } }) => (i === 0 || i === node.table.body.length ? 0 : 0.5),
  vLineWidth: () => 0,
  hLineColor: () => COLOR.divider,
  paddingLeft: () => 4,
  paddingRight: () => 4,
  paddingTop: () => 4,
  paddingBottom: () => 4,
};

/** Height the pinned signature lines take (line + label + date). */
export const SIGNATURE_HEIGHT = 44;
/** Space reserved in the flow for them (the paging model's `signatures` budget), so they never sit on the content. */
export const SIGNATURE_RESERVE = 80;
/** Gap between the signature lines and the footer at the bottom of the page. */
const SIGNATURE_FOOTER_GAP = 8;

/**
 * Owner 2026-12-11 (design): the signature lines sit at the bottom of the last page, just above the footer, whatever
 * the content's length. A spacer of the reserved height goes into the flow (unbreakable: no room → a new page), then the
 * lines are drawn at an absolute position on that page.
 */
function pinnedSignatures(labels: readonly string[], contentWidth: number, pageHeight: number, c: PrintChrome, pageBreakBefore = false): Node[] {
  return [
    { text: " ", fontSize: 1, margin: [0, SIGNATURE_RESERVE, 0, 0], unbreakable: true, ...(pageBreakBefore ? { pageBreak: "before" } : {}) },
    { ...(signatureBlock(labels, contentWidth, c) as Record<string, unknown>), absolutePosition: { x: MARGIN, y: pageHeight - BOTTOM - SIGNATURE_FOOTER_GAP - SIGNATURE_HEIGHT } },
  ];
}

function signatureBlock(labels: readonly string[], contentWidth: number, c: PrintChrome): Node {
  const gap = 24;
  const width = (contentWidth - gap * (labels.length - 1)) / labels.length;
  return {
    unbreakable: true,
    columnGap: gap,
    columns: labels.map((label, index) => ({
      width,
      stack: [
        { canvas: [{ type: "line", x1: 0, y1: 0, x2: width, y2: 0, lineWidth: 0.75, lineColor: COLOR.muted }], margin: [0, 18, 0, 4] },
        { text: t(label), fontSize: 8 },
        { text: t(index === labels.length - 1 && labels.length > 2 ? c.signStampDate : c.signDate), fontSize: 7, color: COLOR.muted },
      ],
    })),
  };
}

function base(doc: PrintDoc, content: Node[], footerLeft: string, counter: { pages: number }): PdfDefinition {
  const size = pageSize(doc.paper, doc.orientation);
  const c = doc.chrome ?? EN_CHROME;
  return {
    pageSize: doc.paper,
    pageOrientation: doc.orientation,
    pageMargins: [MARGIN, MARGIN, MARGIN, BOTTOM],
    info: { title: doc.kind === "document" ? `${doc.title} ${doc.docNo}` : doc.title },
    defaultStyle: { font: "Plex", fontSize: 8, color: COLOR.text, lineHeight: 1 },
    footer: (currentPage: number, pageCount: number) => {
      counter.pages = pageCount;
      return {
        margin: [MARGIN, 12, MARGIN, 0],
        columns: [
          { text: t(footerLeft), fontSize: 7, color: COLOR.muted, width: size.width - 2 * MARGIN - 80 },
          { text: t(c.page(currentPage, pageCount)), fontSize: 7, color: COLOR.muted, alignment: "right", width: 80 },
        ],
      };
    },
    content,
  };
}

// ---- V1 document ----

function documentHeader(doc: DocumentPrint, images: Images, width: number, compact: boolean): Node[] {
  const company = doc.company;
  const c = doc.chrome ?? EN_CHROME;
  const logoSize = compact ? 40 : 68;
  const logo = company?.logo ? [{ width: logoSize, stack: [images ? (images.get(company.logo) ? { image: images.get(company.logo), fit: [logoSize, logoSize] } : { text: "" }) : { canvas: [{ type: "rect", x: 0, y: 0, w: logoSize, h: logoSize, lineColor: "#FFFFFF" }] }] }] : [];
  const barcode = { columns: [{ width: "*", text: "" }, { width: 120, svg: code128Svg(doc.docNo, 120, 18) }], margin: [0, 2, 0, 2] };
  const left = compact
    ? { width: "*", stack: [{ text: [{ text: t(company?.name ?? ""), bold: true, fontSize: 9 }, { text: company?.lines[0] ? `  ${t(company.lines[0])}` : "", color: COLOR.muted, fontSize: 7 }] }, ...(company?.lines[1] ? [{ text: t(company.lines[1]), color: COLOR.muted, fontSize: 7 }] : [])], margin: [logo.length ? 8 : 0, 0, 0, 0] }
    : { width: "*", stack: [{ text: t(company?.name ?? ""), fontSize: 11, bold: true, margin: [0, 0, 0, 2] }, ...(company?.lines ?? []).map((line) => ({ text: t(line), fontSize: 7.5, color: COLOR.muted }))], margin: [logo.length ? 10 : 0, 0, 0, 0] };
  const right = compact
    ? { width: 180, stack: [{ text: t(c.no(doc.docNo)), alignment: "right", bold: true }, barcode] }
    : {
        width: 210,
        stack: [
          { text: t(doc.title), fontSize: 20, bold: true, alignment: "right" },
          { text: t(c.no(doc.docNo)), alignment: "right" },
          ...(doc.statusText ? [{ text: doc.statusText, alignment: "right", color: COLOR.muted, fontSize: 7 }] : []),
          barcode,
          pairsTable(doc.meta),
        ],
      };
  return [{ columns: [...logo, left, right] }, divider(width)];
}

function partyStack(block: NonNullable<DocumentPrint["party"]>): Node {
  return {
    width: "*",
    stack: [
      { text: t(block.label), fontSize: 7, color: COLOR.muted, bold: true, margin: [0, 0, 0, 2] },
      { text: t(block.name), bold: true },
      ...block.lines.map((line) => ({ text: t(line), color: COLOR.muted, fontSize: 7.5 })),
    ],
  };
}

/** Owner 2026-12-23: every print table header uses the light Total colour (the Balance band keeps its lavender). */
const headFill = (column: DocColumn) => (column.band ? COLOR.balanceHead : COLOR.headLight);

function headerRow(columns: readonly DocColumn[], style: "dark" | "plain"): Record<string, unknown>[] {
  return columns.map((column) => ({
    text: t(column.label),
    bold: true,
    fontSize: style === "dark" ? 7.5 : 7,
    color: COLOR.text,
    fillColor: headFill(column),
    alignment: column.align ?? "left",
  }));
}

/** A label spanning up to the first summed column, then the sums (Carried / Brought forward, Total). */
function sumRow(columns: readonly DocColumn[], label: string, sums: ReadonlyMap<string, string>, fill: string, bold: boolean): Record<string, unknown>[] {
  const firstSum = columns.findIndex((column) => sums.has(column.key));
  const span = firstSum <= 0 ? columns.length : firstSum;
  const row: Record<string, unknown>[] = [{ text: t(label), colSpan: span, bold, fillColor: fill }];
  for (let index = 1; index < span; index += 1) row.push({ text: "", fillColor: fill });
  for (let index = span; index < columns.length; index += 1) {
    const column = columns[index]!;
    row.push({ text: sums.get(column.key) ?? "", alignment: column.align ?? "right", bold, fillColor: fill });
  }
  return row;
}

function lowerBlocks(doc: DocumentPrint, width: number): Node[] {
  const lower = doc.lower;
  const c = doc.chrome ?? EN_CHROME;
  if (!lower) return [];
  const left: Node[] = [];
  if (lower.note) left.push({ text: t(c.note), bold: true, margin: [0, 0, 0, 2] }, { text: t(lower.note), color: COLOR.muted, margin: [0, 0, 0, 8] });
  if (lower.terms)
    left.push({
      table: { widths: ["*"], body: [[{ stack: [{ text: t(c.terms), bold: true, margin: [0, 0, 0, 2] }, { text: t(lower.terms), color: COLOR.muted }] }]] },
      layout: { ...PLACEHOLDER_LAYOUT, paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 6, paddingBottom: () => 6 },
    });
  const right: Node[] = [];
  if (lower.summary.length) right.push(pairsTable(lower.summary));
  if (lower.grandTotal)
    right.push({
      margin: [0, 4, 0, 0],
      table: { widths: ["auto", "*"], body: [[{ text: t(c.grandTotal), bold: true, color: COLOR.text, fillColor: COLOR.band, margin: [4, 4, 0, 4] }, { text: lower.grandTotal, color: COLOR.text, fillColor: COLOR.band, fontSize: 12, bold: true, alignment: "right", margin: [0, 2, 4, 2] }]] },
      layout: "noBorders",
    });
  if (lower.words) right.push({ text: `(${t(lower.words)})`, fontSize: 7, color: COLOR.muted, alignment: "right", margin: [0, 4, 0, 0] });
  return [{ margin: [0, 12, 0, 0], unbreakable: true, columnGap: 24, columns: [{ width: "*", stack: left }, { width: Math.min(260, width / 2), stack: right }] }];
}

export function documentDefinition(doc: DocumentPrint, images: Images, counter: { pages: number }, fit = 1): PdfDefinition {
  const size = pageSize(doc.paper, doc.orientation);
  const width = size.width - 2 * MARGIN;
  const c = doc.chrome ?? EN_CHROME;
  const { pages, lowerOnOwnPage } = pageDocument(doc, fit);
  const sums = new Map(doc.carry.map((column) => [column.key, 0]));
  const formatSums = () => new Map(doc.carry.map((column) => [column.key, column.format(sums.get(column.key) ?? 0)]));
  const content: Node[] = [];
  const tail = [...lowerBlocks(doc, width), ...(doc.signatures ? pinnedSignatures(doc.signatures, width, size.height, c) : [])];

  pages.forEach((indices, page) => {
    const blocks: Node[] = [...documentHeader(doc, images, width, page > 0)];
    if (page === 0 && (doc.party || doc.shipTo || doc.partyPairs.length))
      blocks.push({
        columnGap: 16,
        margin: [0, 0, 0, 10],
        columns: [...(doc.party ? [partyStack(doc.party)] : []), ...(doc.shipTo ? [partyStack(doc.shipTo)] : []), { width: 160, stack: [pairsTable(doc.partyPairs)] }],
      });
    const body: Record<string, unknown>[][] = [headerRow(doc.columns, "dark")];
    if (page > 0) body.push(sumRow(doc.columns, c.broughtForward(page), formatSums(), COLOR.band, false));
    for (const index of indices) {
      const row = doc.rows[index]!;
      body.push(doc.columns.map((column) => cellNode(row[column.key], column, images, c)));
      for (const column of doc.carry) {
        const value = row[column.key]?.value;
        if (typeof value === "number") sums.set(column.key, (sums.get(column.key) ?? 0) + value);
      }
    }
    const last = page === pages.length - 1;
    if (!last) body.push(sumRow(doc.columns, c.carriedForward(page + 2), formatSums(), COLOR.band, false));
    else if (doc.totalLabel) body.push(sumRow(doc.columns, doc.totalLabel, formatSums(), COLOR.band, true));
    blocks.push({ table: { headerRows: 1, dontBreakRows: true, widths: doc.columns.map((column) => column.width), body }, layout: TABLE_LAYOUT });
    if (last && !lowerOnOwnPage) blocks.push(...tail);
    content.push(page > 0 ? { stack: blocks, pageBreak: "before" } : { stack: blocks });
  });
  if (lowerOnOwnPage) content.push({ stack: [...documentHeader(doc, images, width, true), ...tail], pageBreak: "before" });
  return base(doc, content, doc.declaration, counter);
}

// ---- V2 report / V3 fixed ----

function reportTitle(doc: ReportPrint): Node[] {
  return [
    {
      columnGap: 16,
      margin: [0, 0, 0, 10],
      columns: [
        {
          width: "*",
          stack: [
            { text: t(doc.kicker), fontSize: doc.style === "report" ? 7 : 8, color: COLOR.muted, characterSpacing: 0.4 },
            { text: t(doc.title), fontSize: 16, bold: true, margin: [0, 2, 0, 2] },
            ...(doc.subtitle ? [{ text: t(doc.subtitle), color: COLOR.muted }] : []),
          ],
        },
        { width: 220, stack: [pairsTable(doc.pairs)] },
      ],
    },
  ];
}

function cardsRow(doc: ReportPrint): Node[] {
  if (!doc.cards?.length) return [];
  return [
    {
      columnGap: 8,
      margin: [0, 0, 0, 10],
      columns: doc.cards.map((card) => ({
        width: "*",
        table: {
          widths: ["*"],
          body: [[{
            fillColor: card.tint ? COLOR.band : "#FFFFFF",
            stack: [
              { text: t(card.title), fontSize: 7, color: COLOR.muted },
              { text: t(card.value), fontSize: 12, bold: true },
              ...(card.lines ?? []).map((line) => ({ text: t(line), fontSize: 8 })),
              ...(card.note ? [{ text: t(card.note), fontSize: 7, color: COLOR.muted }] : []),
            ],
          }]],
        },
        layout: { ...PLACEHOLDER_LAYOUT, paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 5, paddingBottom: () => 5 },
      })),
    },
  ];
}

function reportHeaderRows(doc: ReportPrint): Record<string, unknown>[][] {
  const style = doc.style === "report" ? "dark" : "plain";
  const hasGroups = doc.columns.some((column) => column.group);
  if (!hasGroups) return [headerRow(doc.columns, style)];
  const top: Record<string, unknown>[] = [];
  const bottom = headerRow(doc.columns, style);
  doc.columns.forEach((column, index) => {
    const fill = headFill(column);
    const color = COLOR.text;
    if (!column.group) {
      top.push({ ...bottom[index], rowSpan: 2 });
      bottom[index] = {};
      return;
    }
    if (index > 0 && doc.columns[index - 1]!.group === column.group) {
      top.push({});
      return;
    }
    let span = 1;
    while (doc.columns[index + span]?.group === column.group) span += 1;
    top.push({ text: t(column.group), colSpan: span, alignment: "center", bold: true, fontSize: 7.5, color, fillColor: fill });
  });
  return [top, bottom];
}

function groupCells(columns: number, content: Record<string, unknown>): Record<string, unknown>[] {
  return [{ colSpan: columns, ...content }, ...Array.from({ length: columns - 1 }, () => ({}))];
}

function bodyRow(doc: ReportPrint, row: PageRow, images: Images): Record<string, unknown>[] {
  const n = doc.columns.length;
  const c = doc.chrome ?? EN_CHROME;
  const fill = (column: DocColumn, base?: string) => (column.band ? COLOR.balanceBody : base);
  switch (row.type) {
    case "group":
    case "continued": {
      const group = row.type === "group" ? row : row.row;
      const title = row.type === "continued" ? c.continued(group.title) : group.title;
      return groupCells(n, {
        fillColor: COLOR.group,
        text: [{ text: t(title), bold: true, fontSize: 9 }, ...group.parts.flatMap((part) => [{ text: "   " }, partNode(part)])],
      });
    }
    case "continues":
      return groupCells(n, { text: t(c.continues(row.title, row.page)), alignment: "right", italics: true, color: COLOR.muted, fontSize: 7 });
    case "row":
      return doc.columns.map((column) => cellNode(row.cells[column.key], column, images, c, { fillColor: fill(column) }));
    case "subtotal":
    case "total": {
      const bold = row.type === "total";
      return doc.columns.map((column, index) => {
        const cell = row.cells[column.key];
        const node = index === 0 ? { text: t(row.label), bold } : cellNode(cell, column, images, c);
        return { ...node, bold, fillColor: fill(column, COLOR.band) };
      });
    }
  }
}

export function reportDefinition(doc: ReportPrint, images: Images, counter: { pages: number }, fit = 1): PdfDefinition {
  const size = pageSize(doc.paper, doc.orientation);
  const width = size.width - 2 * MARGIN;
  const c = doc.chrome ?? EN_CHROME;
  const { pages, signaturesOnOwnPage } = pageReport(doc, fit);
  const content: Node[] = [];
  pages.forEach((rows, page) => {
    // Owner 2026-12-18: a fresh header for every page's table. pdfmake writes its layout state into the nodes it renders,
    // so one shared header array printed on page 1 came out blank (labels gone) on every page after it.
    const header = reportHeaderRows(doc);
    const blocks: Node[] =
      page === 0
        ? [...reportTitle(doc), ...cardsRow(doc)]
        : [{ margin: [0, 0, 0, 8], columns: [{ width: "*", text: [{ text: t(doc.title), bold: true, fontSize: 10 }, { text: ` ${t(doc.continuedTitle)}`, color: COLOR.muted }] }, { width: "auto", text: t(doc.continuedRight), color: COLOR.muted }] }];
    const body = [...header, ...rows.map((row) => bodyRow(doc, row, images))];
    if (body.length === header.length) body.push(groupCells(doc.columns.length, { text: t(c.nothing), color: COLOR.muted }));
    blocks.push({ table: { headerRows: header.length, dontBreakRows: true, widths: doc.columns.map((column) => column.width), body }, layout: TABLE_LAYOUT });
    if (page === pages.length - 1 && doc.signatures && !signaturesOnOwnPage) blocks.push(...pinnedSignatures(doc.signatures, width, size.height, c));
    content.push(page > 0 ? { stack: blocks, pageBreak: "before" } : { stack: blocks });
  });
  if (doc.signatures && signaturesOnOwnPage) content.push(...pinnedSignatures(doc.signatures, width, size.height, c, true));
  return base(doc, content, doc.footer, counter);
}

export function toDefinition(doc: PrintDoc, images: Images, counter: { pages: number }, fit = 1): PdfDefinition {
  return doc.kind === "document" ? documentDefinition(doc, images, counter, fit) : reportDefinition(doc, images, counter, fit);
}

/** Pages the paging model plans for `fit`. */
export function plannedPages(doc: PrintDoc, fit = 1): number {
  if (doc.kind === "document") {
    const plan = pageDocument(doc, fit);
    return plan.pages.length + (plan.lowerOnOwnPage ? 1 : 0);
  }
  const plan = pageReport(doc, fit);
  return plan.pages.length + (plan.signaturesOnOwnPage ? 1 : 0);
}


