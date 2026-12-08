import type { Cell, Pair, ReportPrint, ReportRow } from "../model/doc";
import * as f from "../model/format";
import type { ComposeInput, ExportJob } from "../model/job";
import { SETUP_LIST_MAX, SETUP_LIST_PAGE } from "../model/limits";
import type { TargetDef } from "../model/settings";
import { buildFlatReport, type FlatColumn, type FlatReport } from "./reports";

/**
 * FE-EP-011 setup record prints and list Excel (inventory S1–S7, Q-EP-15, SA-EP-10 / Q-EPS-11): Print = a V3 fixed
 * record layout of the saved record (title, field / value table per section, printed by / at); Excel = the list that
 * matches the page search, read with the existing keyset list reads 50 at a time, at most 1,000 records.
 */

export type SetupTargetId = "customer" | "vendor" | "currency" | "location-master" | "stone-master" | "user-and-permission" | "company-profile";
export type RecordSection = { title: string; pairs: readonly Pair[] };

export const recordTarget = (id: SetupTargetId): TargetDef => ({ id, variant: "fixed", columns: [], include: [] });

export function buildRecord(title: string, context: string, sections: readonly RecordSection[], input: ComposeInput): ReportPrint {
  const rows: ReportRow[] = [];
  sections.forEach((section, index) => {
    if (section.title) rows.push({ type: "group", id: `s${index}`, title: section.title, parts: [] });
    for (const [label, value] of section.pairs) rows.push({ type: "row", ...(section.title ? { group: `s${index}` } : {}), cells: { field: { text: label, strong: true, value: label }, value: { text: value.trim() ? value : f.EMPTY, value } } });
  });
  return {
    kind: "report",
    style: "record",
    paper: input.settings.paper,
    orientation: input.settings.orientation,
    kicker: [input.context?.company?.name?.toUpperCase(), context].filter(Boolean).join(" · "),
    title,
    subtitle: null,
    pairs: [["Printed", `${f.dateTime(input.now)}${input.user ? ` · ${input.user}` : ""}`]],
    cards: null,
    columns: [
      { key: "field", label: "Field", width: 160 },
      { key: "value", label: "Value", width: "*" },
    ],
    rows,
    continuedTitle: "(continued)",
    continuedRight: context,
    footer: `${context} · ${title}`,
    signatures: null,
    noun: "fields",
    sheet: title,
  };
}

export function recordJob(id: SetupTargetId, context: string, title: string, sections: readonly RecordSection[]): ExportJob<readonly RecordSection[]> {
  return {
    target: recordTarget(id),
    heading: `Export / Print · ${context} · ${title}`,
    load: async () => ({ data: sections }),
    compose: (data, input) => buildRecord(title, context, data, input),
    fileName: `${id}-${title}`,
  };
}

// ---- list Excel ----

export type ListPage<T> = { items: readonly T[]; nextCursor: string | null };

/** Every record that matches, page by page (sequential, ≤ 20 calls of 50, ≤ 1,000 records). */
export async function readAllPages<T>(fetchPage: (cursor: string | null, limit: number, signal: AbortSignal) => Promise<ListPage<T>>, signal: AbortSignal, max = SETUP_LIST_MAX): Promise<{ items: T[]; truncated: boolean }> {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let call = 0; call < Math.ceil(max / SETUP_LIST_PAGE); call += 1) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const page: ListPage<T> = await fetchPage(cursor, SETUP_LIST_PAGE, signal);
    items.push(...page.items);
    cursor = page.nextCursor;
    if (!cursor || items.length >= max) break;
  }
  return { items: items.slice(0, max), truncated: Boolean(cursor) || items.length > max };
}

const SKIP = /^(id|version|updatedAt|createdAt|deletedAt|updatedBy|createdBy|deletedBy|position)$|(?<!^tax)Id$|Ids$/;
const humanize = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace(/\bE164\b/i, "");

/** A list value as text: scalars as is, booleans Yes / No, objects by their e164 / name / code, arrays joined. */
export function plainValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(plainValue).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["e164", "name", "label", "code"]) if (typeof record[key] === "string") return record[key] as string;
  }
  return "";
}

/** Columns from the list items' own fields (no ids, versions or timestamps). */
export function listColumns(items: readonly Record<string, unknown>[]): FlatColumn<Record<string, unknown>>[] {
  const keys: string[] = [];
  for (const item of items.slice(0, 50)) for (const key of Object.keys(item)) if (!SKIP.test(key) && !keys.includes(key)) keys.push(key);
  return keys.map((key) => ({
    key,
    label: humanize(key),
    locked: true,
    width: "*",
    cell: (row): Cell => {
      const value = row[key];
      return typeof value === "number" ? { text: String(value), value, places: Number.isInteger(value) ? 0 : 2 } : { text: plainValue(value) || f.EMPTY, value: plainValue(value) };
    },
  }));
}

export function listJob<T extends object>(id: SetupTargetId, title: string, fetchPage: (cursor: string | null, limit: number, signal: AbortSignal) => Promise<ListPage<T>>): ExportJob<readonly Record<string, unknown>[]> {
  return {
    target: { id, variant: "report", columns: [], include: [] },
    heading: `Export · ${title}`,
    load: async (_scope, signal) => {
      const { items, truncated } = await readAllPages(fetchPage, signal);
      return { data: items as unknown as Record<string, unknown>[], notes: truncated ? [`Only the first ${SETUP_LIST_MAX.toLocaleString("en-US")} records were exported.`] : [] };
    },
    compose: (rows, input) => {
      const report: FlatReport<Record<string, unknown>> = { id, title, columns: listColumns(rows), noun: ["record", "records"] };
      return buildFlatReport(report, rows, input, { filters: [] });
    },
    fileName: `${id}-list-${f.stamp(new Date())}`,
  };
}

/** A record's own scalar fields as field / value pairs (no ids, versions or timestamps). */
export function recordPairs(record: object, skip: readonly string[] = []): Pair[] {
  return Object.entries(record)
    .filter(([key, value]) => !SKIP.test(key) && !skip.includes(key) && (value === null || typeof value !== "object" || "e164" in (value as object)))
    .map(([key, value]) => [humanize(key), plainValue(value)] as const);
}
