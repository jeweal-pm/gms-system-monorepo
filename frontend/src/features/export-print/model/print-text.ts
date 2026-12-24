import { amountInThaiWords } from "./amount-words";
import type { Cell, DocColumn, DocumentPrint, Pair, Part, PrintChrome, PrintDoc, ReportPrint, ReportRow, SummaryCard } from "./doc";

/**
 * Owner 2026-12-23: with the system in Thai, every print is in Thai — the Export / Print dialog, its preview and the PDF.
 * The view-model stays English (tests, logic and Excel read it); `localizeDoc` turns its labels into the shown language
 * just before the preview and the PDF use it. Only labels are translated: headings, column titles, pair labels, totals,
 * signatures, status words. Data (names, codes, numbers, dates, notes typed by users) is printed as it is.
 */

export type Translate = (text: string) => string;

export const EN_CHROME: PrintChrome = {
  photo: "Photo",
  no: (docNo) => `No. ${docNo}`,
  note: "Note",
  terms: "Terms & conditions",
  grandTotal: "Grand total",
  signDate: "Date ____/____/____",
  signStampDate: "Signature & stamp · Date ____/____/____",
  broughtForward: (page) => `Brought forward from page ${page}`,
  carriedForward: (page) => `Carried forward to page ${page}`,
  continued: (title) => `${title} (continued)`,
  continues: (title, page) => `${title} continues on page ${page} · subtotal there`,
  nothing: "Nothing to print",
  page: (page, of) => `Page ${page} of ${of}`,
  more: (count, noun) => `… ${count.toLocaleString("en-US")} more ${noun} in the file`,
};

/**
 * A label translator on top of the `doc` messages (`tx`): the whole text first; else each " · " part; else a
 * "Label: value" filter line by its label. Whatever is still unknown is printed as given.
 */
export function printTranslator(tx: Translate): Translate {
  const tr = (text: string): string => {
    if (!text) return text;
    // Split " · " parts first: a whole-text {placeholder} pattern would otherwise translate half a sentence.
    if (text.includes(" · ")) {
      const parts = text.split(" · ").map(tr).join(" · ");
      if (parts !== text) return parts;
    }
    const whole = tx(text);
    if (whole !== text) return whole;
    if (text.includes(", ")) {
      const items = text.split(", ").map(tr);
      if (items.some((item, index) => item !== text.split(", ")[index])) return items.join(", ");
    }
    const numbered = /^(.+) (\S*\d\S*)$/.exec(text);
    if (numbered) {
      const title = tr(numbered[1]!);
      if (title !== numbered[1]) return `${title} ${numbered[2]}`;
    }
    const filter = /^([^:]{1,40}): ([\s\S]+)$/.exec(text);
    if (filter) {
      const label = tx(filter[1]!);
      if (label !== filter[1]) return `${label}: ${filter[2]}`;
    }
    return text;
  };
  return tr;
}

/** The fixed print words in the language of `tr`. */
export function chromeOf(tr: Translate): PrintChrome {
  return {
    photo: tr(EN_CHROME.photo),
    no: (docNo) => `${tr("No.")} ${docNo}`,
    note: tr(EN_CHROME.note),
    terms: tr(EN_CHROME.terms),
    grandTotal: tr(EN_CHROME.grandTotal),
    signDate: tr(EN_CHROME.signDate),
    signStampDate: tr(EN_CHROME.signStampDate),
    broughtForward: (page) => tr(EN_CHROME.broughtForward(page)),
    carriedForward: (page) => tr(EN_CHROME.carriedForward(page)),
    continued: (title) => `${title} ${tr("(continued)")}`,
    continues: (title, page) => `${title} ${tr(`continues on page ${page}`)} · ${tr("subtotal there")}`,
    nothing: tr(EN_CHROME.nothing),
    page: (page, of) => tr(EN_CHROME.page(page, of)),
    more: (count, noun) => tr(`… ${count} more ${noun} in the file`),
  };
}

const pairs = (list: readonly Pair[], tr: Translate, values = false): Pair[] => list.map(([label, value]) => [tr(label), values ? tr(value) : value]);
const columns = (list: readonly DocColumn[], tr: Translate): DocColumn[] => list.map((column) => ({ ...column, label: tr(column.label), ...(column.group ? { group: tr(column.group) } : {}) }));

/**
 * A cell's own words (a status, "378d overdue", "Price list /ct") translate only when the whole text is a known label,
 * so a customer, stone or location name is never changed.
 */
const part = (value: Part, tx: Translate): Part => ({ ...value, text: tx(value.text) });
const cell = (value: Cell, tx: Translate): Cell => ({ ...value, text: tx(value.text), ...(value.lines ? { lines: value.lines.map((line) => part(line, tx)) } : {}) });
const cells = (record: Readonly<Record<string, Cell>>, tx: Translate) => Object.fromEntries(Object.entries(record).map(([key, value]) => [key, cell(value, tx)]));

function reportRow(row: ReportRow, tr: Translate, tx: Translate): ReportRow {
  switch (row.type) {
    case "group":
      return { ...row, title: tx(row.title), parts: row.parts.map((value) => part(value, tr)) };
    case "row":
      return { ...row, cells: cells(row.cells, tx) };
    case "subtotal":
    case "total":
      return { ...row, label: tr(row.label), cells: cells(row.cells, tx) };
  }
}

const card = (value: SummaryCard, tr: Translate): SummaryCard => ({
  ...value,
  title: tr(value.title),
  ...(value.note ? { note: tr(value.note) } : {}),
  ...(value.lines ? { lines: value.lines.map(tr) } : {}),
});

function localizeDocument(doc: DocumentPrint, tr: Translate, tx: Translate, thai: boolean): DocumentPrint {
  const words = thai && doc.lower?.wordsSource ? amountInThaiWords(doc.lower.wordsSource.amount, doc.lower.wordsSource.currency) : doc.lower?.words ?? null;
  return {
    ...doc,
    title: tr(doc.title),
    statusText: doc.statusText ? tr(doc.statusText) : null,
    company: doc.company ? { ...doc.company, lines: doc.company.lines.map((line) => companyLine(line, tx)) } : null,
    meta: pairs(doc.meta, tr),
    party: doc.party ? { ...doc.party, label: tr(doc.party.label) } : null,
    shipTo: doc.shipTo ? { ...doc.shipTo, label: tr(doc.shipTo.label) } : null,
    partyPairs: pairs(doc.partyPairs, tr),
    columns: columns(doc.columns, tr),
    rows: doc.rows.map((row) => cells(row, tx)),
    totalLabel: doc.totalLabel ? tr(doc.totalLabel) : null,
    lower: doc.lower ? { ...doc.lower, summary: pairs(doc.lower.summary, tr), words } : null,
    signatures: doc.signatures ? doc.signatures.map(tr) : null,
    noun: tr(doc.noun),
    chrome: chromeOf(tr),
  };
}

/** Company header lines carry a leading label ("Tel …", "Tax ID …"); only that label is translated. */
const companyLine = (line: string, tx: Translate) => {
  const label = /^(Tel|Tax ID) /.exec(line)?.[1];
  return label ? `${tx(label)} ${line.slice(label.length + 1)}` : line;
};

function localizeReport(doc: ReportPrint, tr: Translate, tx: Translate): ReportPrint {
  return {
    ...doc,
    kicker: tr(doc.kicker),
    title: tr(doc.title),
    subtitle: doc.subtitle ? tr(doc.subtitle) : null,
    pairs: pairs(doc.pairs, tr, true),
    cards: doc.cards ? doc.cards.map((value) => card(value, tr)) : null,
    columns: columns(doc.columns, tr),
    rows: doc.rows.map((row) => reportRow(row, tr, tx)),
    continuedTitle: tr(doc.continuedTitle),
    continuedRight: tr(doc.continuedRight),
    footer: tr(doc.footer),
    signatures: doc.signatures ? doc.signatures.map(tr) : null,
    noun: tr(doc.noun),
    chrome: chromeOf(tr),
  };
}

/**
 * The view-model in the shown language. `tx` is the plain `doc` message lookup (useDocText); English (`thai` false and
 * `tx` the identity) returns the doc unchanged.
 */
export function localizeDoc(doc: PrintDoc, tx: Translate, thai: boolean): PrintDoc {
  if (!thai) return doc;
  const tr = printTranslator(tx);
  return doc.kind === "document" ? localizeDocument(doc, tr, tx, thai) : localizeReport(doc, tr, tx);
}
