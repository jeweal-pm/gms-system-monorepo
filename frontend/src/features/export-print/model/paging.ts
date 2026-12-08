import { pageSize, type Cell, type DocumentPrint, type ReportPrint, type ReportRow } from "./doc";

/**
 * Paging models (ui-spec "PDF layout rules" 7 / Report 4, UT-EP-07/08). Pure: estimated heights in pt (from the IBM
 * Plex Sans Thai metrics) decide which rows go on which page, so the Carried / Brought forward sums, "(continued)"
 * group headers and "{memo} continues on page n" notes are known before pdfmake lays the pages out. Rows are never
 * split. `fit` (≤ 1) shrinks the usable height; the PDF build lowers it until pdfmake agrees (pdf/build.ts).
 */

export const MARGIN = 24;
/** Bottom margin incl. the footer (declaration + Page x of y). */
export const BOTTOM = 40;
/** IBM Plex Sans Thai: (ascent − descent) / em = 1.65; pdfmake lineHeight 1 (defaultStyle). */
export const LINE_FACTOR = 1.65;
const line = (size: number) => size * LINE_FACTOR;
const LINE = line(8);
const SUB = line(7);
const PAD = 9;

export const DOC = {
  fullHeader: 158,
  compactHeader: 62,
  party: 72,
  tableHeader: 22,
  forward: 22,
  total: 22,
  signatures: 80,
} as const;

export const REPORT = {
  title: 72,
  cards: 78,
  compactTitle: 30,
  tableHeader: 22,
  twoRowHeader: 44,
  note: 20,
  signatures: 80,
} as const;

/** Text height of a cell: its main line plus its 7 pt sub-lines. */
const cellText = (cell: Cell | undefined) => LINE + (cell?.lines?.length ?? 0) * SUB;

export const usableHeight = (doc: Pick<DocumentPrint, "paper" | "orientation">) => pageSize(doc.paper, doc.orientation).height - MARGIN - BOTTOM;

/** A document line: the 36 pt photo or its text lines, plus padding. */
export function documentRowHeight(row: Readonly<Record<string, Cell>>, keys: readonly string[]): number {
  let text = LINE;
  let photo = false;
  for (const key of keys) {
    const cell = row[key];
    if (cell?.photo !== undefined) photo = true;
    else text = Math.max(text, cellText(cell));
  }
  return PAD + Math.max(photo ? 37 : 0, text);
}

export function lowerHeight(doc: DocumentPrint): number {
  if (!doc.lower) return 0;
  const { note, payment, summary, grandTotal, words } = doc.lower;
  const textLines = (text: string | null) => (text ? text.split("\n").length + Math.floor(text.length / 70) : 0);
  const left = (note ? LINE + 10 + textLines(note) * LINE : 0) + (payment ? LINE + 14 + textLines(payment) * LINE : 0);
  const right = summary.length * (LINE + 4) + (grandTotal ? line(12) + 12 : 0) + (words ? SUB + 6 : 0);
  return 16 + Math.max(left, right);
}

export type DocumentPages = { pages: number[][]; lowerOnOwnPage: boolean };

/** Row indices per page; the lower blocks + signatures stay together, on a page of their own when they don't fit. */
export function pageDocument(doc: DocumentPrint, fit = 1): DocumentPages {
  const usable = usableHeight(doc) * 0.98 * fit;
  const keys = doc.columns.map((column) => column.key);
  const heights = doc.rows.map((row) => documentRowHeight(row, keys));
  const first = usable - DOC.fullHeader - (doc.party || doc.shipTo || doc.partyPairs.length ? DOC.party : 0) - DOC.tableHeader - DOC.forward;
  const next = usable - DOC.compactHeader - DOC.tableHeader - 2 * DOC.forward;
  const pages: number[][] = [[]];
  let used = 0;
  let avail = first;
  heights.forEach((height, index) => {
    const page = pages[pages.length - 1]!;
    if (page.length > 0 && used + height > avail) {
      pages.push([]);
      used = 0;
      avail = next;
    }
    pages[pages.length - 1]!.push(index);
    used += height;
  });
  const tail = (doc.lower ? lowerHeight(doc) : 0) + (doc.signatures ? DOC.signatures : 0);
  const totalRow = doc.totalLabel ? DOC.total - DOC.forward : 0;
  const lowerOnOwnPage = tail > 0 && used + totalRow + tail > avail;
  return { pages, lowerOnOwnPage };
}

// ---- report ----

export type GroupRow = Extract<ReportRow, { type: "group" }>;
export type PageRow = ReportRow | { type: "continued"; row: GroupRow } | { type: "continues"; title: string; page: number };

export function reportRowHeight(row: ReportRow): number {
  switch (row.type) {
    case "group":
      return PAD + line(9);
    case "row":
      return PAD + Math.max(LINE, ...Object.values(row.cells).map((cell) => (cell.photo !== undefined ? 37 : cellText(cell))));
    case "subtotal":
    case "total":
      return PAD + Math.max(LINE, ...Object.values(row.cells).map(cellText));
  }
}

export type ReportPages = { pages: PageRow[][]; signaturesOnOwnPage: boolean };

const groupOf = (row: ReportRow) => (row.type === "row" || row.type === "subtotal" ? row.group : undefined);

export function pageReport(doc: ReportPrint, fit = 1): ReportPages {
  const usable = usableHeight(doc) * 0.98 * fit;
  const header = doc.columns.some((column) => column.group) ? REPORT.twoRowHeader : REPORT.tableHeader;
  const first = usable - REPORT.title - (doc.cards?.length ? REPORT.cards : 0) - header - REPORT.note;
  const next = usable - REPORT.compactTitle - header - REPORT.note;
  const pages: PageRow[][] = [[]];
  let used = 0;
  let avail = first;
  let group: GroupRow | null = null;
  const rows = doc.rows;
  rows.forEach((row, index) => {
    const height = reportRowHeight(row);
    const page = pages[pages.length - 1]!;
    // A group header keeps its first row with it, and never starts in the last 15 % of a page.
    const following = rows[index + 1];
    const need = row.type === "group" && following && following.type !== "group" ? height + reportRowHeight(following) : height;
    const late = row.type === "group" && used > avail * 0.85;
    if (page.length > 0 && (used + need > avail || late)) {
      const open: GroupRow | null = group !== null && groupOf(row) === group.id ? group : null;
      if (open) page.push({ type: "continues", title: open.title, page: pages.length + 1 });
      pages.push([]);
      used = 0;
      avail = next;
      if (open) {
        pages[pages.length - 1]!.push({ type: "continued", row: open });
        used += reportRowHeight(open);
      }
    }
    if (row.type === "group") group = row;
    else if (groupOf(row) !== group?.id) group = null;
    pages[pages.length - 1]!.push(row);
    used += height;
    if (row.type === "subtotal") group = null;
  });
  const signaturesOnOwnPage = Boolean(doc.signatures) && used + REPORT.signatures > avail + REPORT.note;
  return { pages, signaturesOnOwnPage };
}
