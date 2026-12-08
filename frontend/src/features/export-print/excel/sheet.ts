import type { Cell, DocColumn, PrintDoc, ReportRow } from "../model/doc";
import { excelFormat } from "../model/format";

/**
 * FE-EP-010 sheet builders (ui-spec S-11, conventions "Excel safety", SA-EP-14): the same `PrintDoc` as the PDF,
 * written as flat rows. Numbers are number cells with a number format, never text; strings are string cells and a
 * string starting with = + - @ gets a leading apostrophe; no formula cell is ever produced.
 */

export type XCell = { value?: string | number; type?: StringConstructor | NumberConstructor; format?: string; fontWeight?: "bold"; backgroundColor?: string } | null;
export type XSheet = { sheet: string; data: XCell[][]; columns: { width: number }[] };

const FORMULA_START = /^[=+\-@\t\r]/;
export const safeText = (text: string) => (FORMULA_START.test(text) ? `'${text}` : text);

/** Excel sheet name: ≤ 31 characters, none of [ ] : * ? / \. */
export const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet1";

const text = (value: string, bold = false, fill?: string): XCell => ({ value: safeText(value), type: String, ...(bold ? { fontWeight: "bold" as const } : {}), ...(fill ? { backgroundColor: fill } : {}) });

function valueCell(cell: Cell | undefined, bold = false, fill?: string): XCell {
  if (!cell) return fill ? { backgroundColor: fill } : null;
  const value = cell.value === undefined ? [cell.text, ...(cell.lines ?? []).map((part) => part.text)].filter(Boolean).join(" · ") : cell.value;
  if (typeof value === "number") return { value, type: Number, format: excelFormat(cell.places ?? 0), ...(bold ? { fontWeight: "bold" as const } : {}), ...(fill ? { backgroundColor: fill } : {}) };
  if (value === null || value === "" || value === "–") return fill || bold ? { ...(fill ? { backgroundColor: fill } : {}), ...(bold ? { fontWeight: "bold" as const } : {}) } : null;
  return text(String(value), bold, fill);
}

const widthOf = (column: DocColumn) => (column.width === "*" ? 40 : typeof column.width === "number" ? Math.max(8, Math.round(column.width / 5)) : 14);

const GROUP_FILL = "#E9ECEE";
const TOTAL_FILL = "#EEF5F5";

function reportRow(row: ReportRow, columns: readonly DocColumn[]): XCell[] {
  switch (row.type) {
    case "group":
      return [text([row.title, ...row.parts.map((part) => part.text)].join(" · "), true, GROUP_FILL), ...columns.slice(1).map(() => ({ backgroundColor: GROUP_FILL }))];
    case "row":
      return columns.map((column) => valueCell(row.cells[column.key]));
    case "subtotal":
    case "total": {
      const bold = row.type === "total";
      return columns.map((column, index) => (index === 0 ? text(row.label, true, TOTAL_FILL) : valueCell(row.cells[column.key], bold, TOTAL_FILL)));
    }
  }
}

export function toSheet(doc: PrintDoc, name?: string): XSheet {
  const columns = doc.columns.filter((column) => !column.noExcel);
  const header = columns.map((column) => text(column.group ? `${column.group} ${column.label}` : column.label, true));
  const body: XCell[][] =
    doc.kind === "document"
      ? doc.rows.map((row) => columns.map((column) => valueCell(row[column.key])))
      : doc.rows.map((row) => reportRow(row, columns));
  if (doc.kind === "document" && doc.totalLabel && doc.carry.length) {
    const sums = new Map(doc.carry.map((carry) => [carry.key, 0]));
    for (const row of doc.rows) for (const key of sums.keys()) if (typeof row[key]?.value === "number") sums.set(key, sums.get(key)! + (row[key]!.value as number));
    body.push(
      columns.map((column, index) => {
        if (index === 0) return text(doc.totalLabel!, true, TOTAL_FILL);
        const sum = sums.get(column.key);
        if (sum === undefined) return { backgroundColor: TOTAL_FILL };
        const places = doc.rows.find((row) => row[column.key]?.places !== undefined)?.[column.key]?.places ?? 0;
        return { value: Number(sum.toFixed(Math.max(places, 0) + 2)), type: Number, format: excelFormat(places), fontWeight: "bold", backgroundColor: TOTAL_FILL };
      }),
    );
  }
  const title = doc.kind === "document" ? `${doc.title} ${doc.docNo}` : doc.sheet;
  return { sheet: sheetName(name ?? title), data: [header, ...body], columns: columns.map((column) => ({ width: widthOf(column) })) };
}

/** Data rows written (the toast "Exported {n} rows"). */
export const sheetRowCount = (doc: PrintDoc) => (doc.kind === "document" ? doc.rows.length : doc.rows.filter((row) => row.type === "row").length);
