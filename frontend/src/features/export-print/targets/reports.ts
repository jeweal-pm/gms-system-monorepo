import { z } from "zod";
import type { Align, Cell, DocColumn, Pair, ReportPrint, ReportRow, SummaryCard } from "../model/doc";
import * as f from "../model/format";
import type { ComposeInput, ExportJob, Purpose, RowOption, RowScope } from "../model/job";
import { EXCEL_ROWS_MAX, overCapText, PDF_ROWS_MAX } from "../model/limits";
import type { ColumnOption, IncludeOption, TargetDef } from "../model/settings";
import { ExcelCapError } from "../model/errors";

/**
 * FE-EP-007 / FE-EP-008 V2 reports (ui-spec "V2 Report settings", S-06, S-10, Q-EP-04/16): a report target is the
 * page's own table columns (each a `Cell` getter), the ROWS choices (selected / this page / all that match through
 * the SA export read) and the shared report layout.
 */

export type FlatColumn<R> = {
  key: string;
  label: string;
  group?: string;
  band?: boolean;
  on?: boolean;
  locked?: boolean;
  align?: Align;
  width: DocColumn["width"];
  cell: (row: R, places: f.Places) => Cell;
};

export type FlatReport<R> = {
  id: string;
  title: string;
  subtitle?: string;
  columns: readonly FlatColumn<R>[];
  /** Grand total cells of the printed rows (null = no Grand total option). */
  total?: (rows: readonly R[], places: f.Places) => Readonly<Record<string, Cell>>;
  /** Child rows printed under a row (e.g. the payables of an open purchase). */
  expand?: (row: R, places: f.Places) => readonly Readonly<Record<string, Cell>>[];
  hasCards?: boolean;
  noun: readonly [one: string, many: string];
};

const include = (key: string, label: string, description: string): IncludeOption => ({ key, label, description, on: true });

export function flatTarget<R>(report: FlatReport<R>): TargetDef {
  const columns: ColumnOption[] = report.columns.map((column) => ({ key: column.key, label: column.group ? `${column.group} ${column.label}` : column.label, on: column.on ?? true, ...(column.locked ? { locked: true } : {}), ...(column.group ? { group: column.group, name: column.label } : {}) }));
  return {
    id: report.id,
    variant: "report",
    columns,
    include: [
      ...(report.hasCards ? [include("cards", "Summary", "The totals shown above the table")] : []),
      ...(report.total ? [include("grandTotal", "Grand total", "Totals of the printed rows")] : []),
      include("filters", "Filters used", "Search, filters and sort of the page"),
    ],
  };
}

export type ReportExtras = {
  /** Filter lines of the page ("Vendor: …"). */
  filters: readonly string[];
  cards?: readonly SummaryCard[] | null;
  /** "As of" date (ISO); default today. */
  asOf?: string | null;
  sortLabel?: string;
};

export function reportShell(title: string, input: ComposeInput, extras: ReportExtras, includeFilters: boolean): Pick<ReportPrint, "kind" | "style" | "paper" | "orientation" | "kicker" | "title" | "pairs" | "continuedRight" | "footer" | "signatures"> {
  const company = input.context?.company?.name ?? "";
  const asOf = extras.asOf ? f.date(extras.asOf) : f.date(input.now.toISOString());
  const pairs: Pair[] = [
    ["As of", asOf],
    ["Printed", `${f.dateTime(input.now)}${input.user ? ` · ${input.user}` : ""}`],
    ...(includeFilters ? [["Filters", extras.filters.length ? extras.filters.join(" · ") : "No filters"] as Pair] : []),
  ];
  return {
    kind: "report",
    style: "report",
    paper: input.settings.paper,
    orientation: input.settings.orientation,
    kicker: `${company ? `${company.toUpperCase()} · ` : ""}REPORT`,
    title,
    pairs,
    continuedRight: `As of ${asOf}${extras.sortLabel ? ` · ${extras.sortLabel}` : ""}`,
    // Q-EP-09: reports print no declaration.
    footer: title,
    signatures: null,
  };
}

export function buildFlatReport<R>(report: FlatReport<R>, rows: readonly R[], input: ComposeInput, extras: ReportExtras): ReportPrint {
  const on = new Set(input.settings.columns);
  const chosen = report.columns.filter((column) => on.has(column.key) || column.locked);
  const columns: DocColumn[] = chosen.map(({ key, label, group, band, align, width }) => ({ key, label, group, band, align, width }));
  const pick = (cells: Readonly<Record<string, Cell>>) => Object.fromEntries(chosen.filter((column) => cells[column.key]).map((column) => [column.key, cells[column.key]!]));
  const body: ReportRow[] = [];
  for (const row of rows) {
    body.push({ type: "row", cells: Object.fromEntries(chosen.map((column) => [column.key, column.cell(row, input.places)])) });
    for (const child of report.expand?.(row, input.places) ?? []) body.push({ type: "row", cells: pick(child) });
  }
  if (report.total && input.include.has("grandTotal") && rows.length) body.push({ type: "total", label: `Total · ${f.plural(rows.length, report.noun[0], report.noun[1])}`, cells: pick(report.total(rows, input.places)) });
  return {
    ...reportShell(report.title, input, extras, input.include.has("filters")),
    subtitle: report.subtitle ?? null,
    cards: input.include.has("cards") && extras.cards?.length ? extras.cards : null,
    columns,
    rows: body,
    continuedTitle: "(continued)",
    noun: report.noun[1],
    sheet: report.title,
  };
}

// ---- ROWS (S-06) ----

export type RowSource<R> = {
  selected: readonly R[];
  page: readonly R[];
  /** The page read's total (SA: no separate count call). */
  total: number | null;
  /** The page's rows with data the page hasn't loaded yet (e.g. the stones of collapsed memos). */
  fetchPage?: (signal: AbortSignal) => Promise<readonly R[]>;
  /** All rows that match through the export read, up to `limit`. Missing = not offered. */
  fetchAll?: (limit: number, signal: AbortSignal) => Promise<readonly R[]>;
};

export function rowOptions(source: RowSource<unknown>, noun: readonly [string, string]): { options: RowOption[]; initial: RowScope } {
  const count = (n: number) => f.plural(n, noun[0], noun[1]);
  const options: RowOption[] = [];
  if (source.selected.length) options.push({ value: "selected", title: "Selected rows only", description: `${count(source.selected.length)} you ticked`, count: source.selected.length });
  options.push({ value: "page", title: "This table page only", description: `${count(source.page.length)} on the page you're viewing`, count: source.page.length });
  if (source.fetchAll)
    options.push({
      value: "all",
      title: `All ${noun[1]} that match`,
      description: source.total === null ? "Current filters" : `${count(source.total)} · current filters`,
      count: source.total,
      disabledReason: source.total !== null && source.total > PDF_ROWS_MAX ? overCapText(source.total, PDF_ROWS_MAX) : null,
    });
  return { options, initial: source.selected.length ? "selected" : "page" };
}

export async function loadRows<R>(source: RowSource<R>, scope: RowScope | null, signal: AbortSignal, purpose: Purpose): Promise<readonly R[]> {
  if (scope === "selected") return source.selected;
  if (scope !== "all" || !source.fetchAll) return source.fetchPage ? source.fetchPage(signal) : source.page;
  const cap = purpose === "excel" ? EXCEL_ROWS_MAX : PDF_ROWS_MAX;
  if (source.total !== null && source.total > cap) throw new ExcelCapError(source.total, cap);
  return source.fetchAll(cap, signal);
}

export function flatJob<R>(report: FlatReport<R>, source: RowSource<R>, extras: ReportExtras & { fileName: string }): ExportJob<readonly R[]> {
  return {
    target: flatTarget(report),
    heading: `Export / Print · ${report.title}`,
    rows: rowOptions(source, report.noun),
    load: async (scope, signal, purpose) => ({ data: await loadRows(source, scope, signal, purpose) }),
    compose: (rows, input) => buildFlatReport(report, rows, input, extras),
    fileName: extras.fileName,
    summary: (doc) => f.plural(doc.kind === "report" ? doc.rows.filter((row) => row.type === "row").length : 0, report.noun[0], report.noun[1]),
  };
}

/** SA api-contract §4 export output; rows keep the page read's row type (checked by the page's own mapping). */
export const exportOutputSchema = z.object({ rows: z.array(z.unknown()), total: z.number().int(), truncated: z.boolean(), items: z.array(z.unknown()).optional() });
export type ExportOutput = z.infer<typeof exportOutputSchema>;

// ---- cell helpers ----

export const textCell = (text: string | null | undefined, lines?: readonly (string | null | undefined)[], strong = false): Cell => {
  const sub = (lines ?? []).filter((line): line is string => Boolean(line && line.trim())).map((line) => ({ text: line, tone: "muted" as const }));
  return { text: text?.trim() ? text : f.EMPTY, value: [text, ...sub.map((part) => part.text)].filter(Boolean).join(" · "), ...(sub.length ? { lines: sub } : {}), ...(strong ? { strong } : {}) };
};
export const pcsCell = (value: number | string | null | undefined): Cell => ({ text: f.pcs(value), value: f.toNumber(value ?? null, 0), places: 0 });
export const weightCell = (value: string | number | null | undefined, places: f.Places): Cell => ({ text: f.weight(value, places), value: f.toNumber(value ?? null, 3), places: places.weightPlaces });
export const moneyCell = (value: string | number | null | undefined, places: f.Places, suffix = "", lines?: readonly (string | null | undefined)[]): Cell => ({
  text: `${f.money(value, places)}${suffix && value !== null && value !== undefined && value !== "" ? ` ${suffix}` : ""}`,
  value: f.toNumber(value ?? null, 2),
  places: places.pricePlaces,
  ...(lines?.filter(Boolean).length ? { lines: lines.filter((line): line is string => Boolean(line)).map((text) => ({ text, tone: "muted" as const })) } : {}),
});
export const dateCell = (value: string | null | undefined, lines?: readonly (string | null | undefined)[]): Cell => ({ ...textCell(f.date(value ?? null), lines), value: value ? f.date(value) : "" });

/** Σ of a numeric getter. */
export const sumOf = <R>(rows: readonly R[], get: (row: R) => string | number | null | undefined) => rows.reduce((sum, row) => sum + (f.toNumber(get(row) ?? null, 4) ?? 0), 0);

/** Inventory export query: the page query − page / pageSize + limit (SA api-contract §4). */
export function exportQuery(query: Readonly<Record<string, string | number | undefined>>, limit: number): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(query)) if (key !== "page" && key !== "pageSize" && value !== undefined && value !== "") out[key] = value;
  return { ...out, limit };
}
