import type { Orientation, Paper } from "./settings";

/**
 * The one view-model (conventions "One view-model"): a `PrintDoc` feeds the HTML preview, the pdfmake definition and
 * the Excel sheet. Builders turn page data + settings into a `PrintDoc`; no layout rule is written twice.
 */

export type Align = "left" | "right" | "center";
export type Pair = readonly [label: string, value: string];
export type Tone = "muted" | "danger" | "strong" | "small";
export type Part = { text: string; tone?: Tone };

export type Cell = {
  text: string;
  /** Lines under the main text (stone details, certificate, codes). */
  lines?: readonly Part[];
  strong?: boolean;
  /** A photo cell: the photo URL, or null for the "Photo" placeholder. */
  photo?: string | null;
  /** The Excel value: a number is written as a number with `places` decimals. */
  value?: number | string | null;
  places?: number;
};

export type DocColumn = {
  key: string;
  label: string;
  align?: Align;
  /** pdfmake width: a number in pt, "*" (takes the rest) or "auto". */
  width: number | "*" | "auto";
  /** Two-row header: the group title above the column ("Memo", "Balance"…). */
  group?: string;
  /** The lavender Balance band (ui-spec Report 3). */
  band?: boolean;
  /** Not written to Excel (photos). */
  noExcel?: boolean;
};

export type CompanyHeader = {
  name: string;
  lines: readonly string[];
  /** The logo URL (same-origin), or null. */
  logo: string | null;
};

export type PartyBlock = { label: string; name: string; lines: readonly string[] };

export type CarryColumn = { key: string; format: (sum: number) => string };

/**
 * Owner 2026-12-23: the fixed words the PDF and the preview print around the data ("Page 1 of 3", "Grand total",
 * "Carried forward…"). Absent = English (EN_CHROME in print-text); a Thai print carries the Thai set.
 */
export type PrintChrome = {
  photo: string;
  no: (docNo: string) => string;
  note: string;
  terms: string;
  grandTotal: string;
  signDate: string;
  signStampDate: string;
  broughtForward: (page: number) => string;
  carriedForward: (page: number) => string;
  continued: (title: string) => string;
  continues: (title: string, page: number) => string;
  nothing: string;
  page: (page: number, of: number) => string;
  more: (count: number, noun: string) => string;
};

/** V1 Document (ui-spec "Document (V1)"). */
export type DocumentPrint = {
  kind: "document";
  paper: Paper;
  orientation: Orientation;
  /** "Quotation", "Purchase Order"… */
  title: string;
  docNo: string;
  /** Status name under the number when not Approved (Q-EP-10), else null. */
  statusText: string | null;
  company: CompanyHeader | null;
  meta: readonly Pair[];
  party: PartyBlock | null;
  shipTo: PartyBlock | null;
  partyPairs: readonly Pair[];
  columns: readonly DocColumn[];
  rows: readonly Record<string, Cell>[];
  /** Columns summed in the Carried / Brought forward rows and the Total row. */
  carry: readonly CarryColumn[];
  /** "Total {n} items" row (null: no total row). */
  totalLabel: string | null;
  lower: {
    note: string | null;
    /** Company Profile Terms & conditions (company-bank-accounts revision 2; formerly Payment details). */
    terms: string | null;
    summary: readonly Pair[];
    grandTotal: string | null;
    words: string | null;
    /** The amount and currency the words read, so a Thai print can read them in Thai. */
    wordsSource?: { amount: string; currency: string } | null;
  } | null;
  signatures: readonly string[] | null;
  declaration: string;
  /** Sheet name and preview noun ("items"). */
  noun: string;
  chrome?: PrintChrome;
};

export type ReportRow =
  | { type: "group"; id: string; title: string; parts: readonly Part[] }
  | { type: "row"; group?: string; cells: Readonly<Record<string, Cell>> }
  | { type: "subtotal"; group?: string; label: string; cells: Readonly<Record<string, Cell>> }
  | { type: "total"; label: string; cells: Readonly<Record<string, Cell>> };

export type SummaryCard = { title: string; value: string; note?: string; lines?: readonly string[]; tint?: boolean };

/** V2 Report and the V3 fixed layouts (Daybook Report · Detail, setup records). */
export type ReportPrint = {
  kind: "report";
  style: "report" | "daybook" | "record";
  paper: Paper;
  orientation: Orientation;
  /** "{COMPANY} · REPORT" (report) or the company name (daybook / record). */
  kicker: string;
  title: string;
  subtitle: string | null;
  pairs: readonly Pair[];
  cards: readonly SummaryCard[] | null;
  columns: readonly DocColumn[];
  rows: readonly ReportRow[];
  /** Compact title of pages 2+ ("· stone detail (continued)") and its right text. */
  continuedTitle: string;
  continuedRight: string;
  footer: string;
  signatures: readonly string[] | null;
  /** Preview / footer counts: the main noun of a data row ("stone lines", "rows"). */
  noun: string;
  /** Excel sheet name. */
  sheet: string;
  chrome?: PrintChrome;
};

export type PrintDoc = DocumentPrint | ReportPrint;

/** Data rows of a doc (for "{n} more items" and caps). */
export const dataRowCount = (doc: PrintDoc) => (doc.kind === "document" ? doc.rows.length : doc.rows.filter((row) => row.type === "row").length);

/** Every photo URL in the doc (logo first), unique. */
export function imageUrls(doc: PrintDoc): string[] {
  const urls = new Set<string>();
  if (doc.kind === "document") {
    if (doc.company?.logo) urls.add(doc.company.logo);
    for (const row of doc.rows) for (const cell of Object.values(row)) if (cell.photo) urls.add(cell.photo);
  }
  return [...urls];
}

/** Paper size in pt (A4 595.28 × 841.89, Letter 612 × 792), turned for landscape. */
export function pageSize(paper: Paper, orientation: Orientation): { width: number; height: number } {
  const [w, h] = paper === "A4" ? [595.28, 841.89] : [612, 792];
  return orientation === "landscape" ? { width: h, height: w } : { width: w, height: h };
}

export const paperLabel = (paper: Paper, orientation: Orientation) => `${paper === "A4" ? "A4" : "Letter"} ${orientation}`;
