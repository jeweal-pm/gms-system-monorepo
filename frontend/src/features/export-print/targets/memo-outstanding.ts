import {
  bucketLabel,
  dueLabel,
  unitCaption,
  type Bucket,
  type ReportSpec,
  type VendorItem,
  type VendorListRow,
  type VendorSummary,
} from "@/features/memo-outstanding-vendor/model";
import type { Cell, DocColumn, ReportPrint, ReportRow, SummaryCard } from "../model/doc";
import * as f from "../model/format";
import type { ComposeInput, ExportJob } from "../model/job";
import type { ColumnOption, TargetDef } from "../model/settings";
import { loadRows, reportShell, rowOptions, type ReportExtras, type RowSource } from "./reports";

/**
 * FE-EP-007 / 008 Purchase Outstanding, Memo Outstanding – Vendor / – Customer (ui-spec "Report (V2)", D 341–358):
 * one group header per memo, its stone rows (details, lot · location, remark as sub-lines), the memo subtotal,
 * the grand total per currency and the summary cards. "Memo / Stone" is locked (Q-EP-05).
 */

export type MemoEntry = { row: VendorListRow; items: readonly VendorItem[] };

const BUCKETS: readonly Bucket[] = ["memo", "return", "sold", "reserve", "outstanding"];

export function memoOutstandingTarget(spec: ReportSpec): TargetDef {
  const columns: ColumnOption[] = [
    { key: "memo", label: "Memo / Stone", on: true, locked: true },
    { key: "details", label: "Stone details", on: true },
    { key: "lotLocation", label: "Lot and location", on: true },
    { key: "remark", label: "Remark", on: true },
    ...spec.buckets.flatMap((bucket) => [
      { key: `${bucket}Pcs`, label: `${bucketLabel(spec, bucket)} Pcs`, group: bucketLabel(spec, bucket), name: "Pcs", on: true },
      { key: `${bucket}Cts`, label: `${bucketLabel(spec, bucket)} Cts`, group: bucketLabel(spec, bucket), name: "Cts", on: true },
    ]),
    { key: "price", label: "Price", on: true },
    { key: "openValue", label: "Open value", on: true },
  ];
  return {
    id: spec.menuKey,
    variant: "report",
    columns,
    include: [
      { key: "cards", label: "Summary cards", description: "Documents, overdue, due soon and the grand total", on: true },
      { key: "subtotals", label: "Memo subtotals", description: "A subtotal row under each memo", on: true },
      { key: "grandTotal", label: "Grand total", description: "Totals of every printed memo, per currency", on: true },
      { key: "filters", label: "Filters used", description: "Search, party and date filters of the page", on: true },
    ],
  };
}

export function summaryCards(summary: VendorSummary | undefined, places: f.Places): SummaryCard[] | null {
  if (!summary) return null;
  return [
    { title: "Documents", value: String(summary.documents) },
    { title: "Overdue", value: String(summary.overdue) },
    { title: "Due in 7 days", value: String(summary.dueIn7Days) },
    { title: `Grand total (${summary.companyCurrency})`, value: f.money(summary.grandTotal, places), tint: true },
  ];
}

type Pair = { pcs: number; weightCt: string };

export function buildMemoOutstanding(spec: ReportSpec, title: string, entries: readonly MemoEntry[], input: ComposeInput, extras: ReportExtras): ReportPrint {
  const { places } = input;
  const on = new Set(input.settings.columns);
  const buckets = spec.buckets.filter((bucket) => BUCKETS.includes(bucket));
  const columns: DocColumn[] = [{ key: "memo", label: "Memo / Stone", width: "*" }];
  for (const bucket of buckets) {
    const band = bucket === "outstanding";
    if (on.has(`${bucket}Pcs`)) columns.push({ key: `${bucket}Pcs`, label: "Pcs", group: bucketLabel(spec, bucket), band, align: "right", width: 26 });
    if (on.has(`${bucket}Cts`)) columns.push({ key: `${bucket}Cts`, label: "Cts", group: bucketLabel(spec, bucket), band, align: "right", width: 38 });
  }
  if (on.has("price")) columns.push({ key: "price", label: "Price", align: "right", width: 66 });
  if (on.has("openValue")) columns.push({ key: "openValue", label: "Open value", align: "right", width: 72 });

  const bucketCells = (source: Record<Bucket, Pair>) => {
    const cells: Record<string, Cell> = {};
    for (const bucket of buckets) {
      cells[`${bucket}Pcs`] = { text: f.pcs(source[bucket].pcs), value: source[bucket].pcs, places: 0 };
      cells[`${bucket}Cts`] = { text: f.weight(source[bucket].weightCt, places), value: f.toNumber(source[bucket].weightCt, 3), places: places.weightPlaces };
    }
    return cells;
  };

  const rows: ReportRow[] = [];
  const grand = Object.fromEntries(buckets.map((bucket) => [bucket, { pcs: 0, weightCt: 0 }])) as Record<Bucket, { pcs: number; weightCt: number }>;
  const openByCurrency = new Map<string, number>();
  let stoneLines = 0;
  for (const { row, items } of entries) {
    const due = dueLabel(row.dueInDays);
    rows.push({
      type: "group",
      id: row.memoReceiveId,
      title: row.docNo,
      parts: [
        { text: f.date(row.docDate) },
        { text: `Due ${f.date(row.dueDate)}` },
        { text: due.text, tone: due.tone === "overdue" ? "danger" : "muted" },
        { text: row.vendor.name, tone: "strong" },
        { text: `${f.plural(items.length, "stone")} · ${row.currency}` },
      ],
    });
    for (const item of items) {
      stoneLines += 1;
      const details = [item.shape, item.size, item.color, item.clarity, item.cutting, item.quality].map((part) => part.trim()).filter(Boolean).join(" · ");
      const cert = [item.cerType, item.cerNo].map((part) => part.trim()).filter(Boolean).join(" ");
      const lines = [
        ...(on.has("details") && details ? [{ text: details, tone: "muted" as const }] : []),
        ...(on.has("lotLocation") ? [{ text: [item.stockId, item.lot, item.location].filter((part) => part && String(part).trim()).join(" · "), tone: "small" as const }].filter((part) => part.text) : []),
        ...(on.has("remark") && item.itemNote.trim() ? [{ text: `“${item.itemNote.trim()}”`, tone: "muted" as const }] : []),
      ];
      rows.push({
        type: "row",
        group: row.memoReceiveId,
        cells: {
          memo: { text: `${item.stone || item.stockId}${cert ? `  ${cert}` : ""}`, strong: true, lines, value: [item.stone, details, cert, item.lot, item.location, item.itemNote].filter((part) => part && String(part).trim()).join(" · ") },
          ...bucketCells(item),
          price: { text: `${f.money(item.netUnitPrice, places)} ${item.currency}`, lines: [{ text: unitCaption(item.priceUnit), tone: "muted" }], value: f.toNumber(item.netUnitPrice, 4), places: places.pricePlaces },
          openValue: { text: f.EMPTY, value: null },
        },
      });
    }
    for (const bucket of buckets) {
      grand[bucket].pcs += row[bucket].pcs;
      grand[bucket].weightCt += f.toNumber(row[bucket].weightCt, 3) ?? 0;
    }
    openByCurrency.set(row.currency, (openByCurrency.get(row.currency) ?? 0) + (f.toNumber(row.openValue, 2) ?? 0));
    if (input.include.has("subtotals"))
      rows.push({
        type: "subtotal",
        group: row.memoReceiveId,
        label: `Subtotal ${row.docNo} · ${f.plural(items.length, "stone")}`,
        cells: { ...bucketCells(row), openValue: { text: `${f.money(row.openValue, places)} ${row.currency}`, value: f.toNumber(row.openValue, 2), places: places.pricePlaces } },
      });
  }
  if (input.include.has("grandTotal") && entries.length) {
    const totals = Object.fromEntries(buckets.map((bucket) => [bucket, { pcs: grand[bucket].pcs, weightCt: grand[bucket].weightCt.toFixed(3) }])) as Record<Bucket, Pair>;
    const currencies = [...openByCurrency];
    rows.push({
      type: "total",
      label: `Grand total · ${f.plural(entries.length, "memo")} · ${f.plural(stoneLines, "stone line")}`,
      cells: {
        ...bucketCells(totals),
        openValue: {
          text: currencies[0] ? `${f.money(currencies[0][1].toFixed(2), places)} ${currencies[0][0]}` : f.EMPTY,
          lines: currencies.slice(1).map(([currency, value]) => ({ text: `${f.money(value.toFixed(2), places)} ${currency}`, tone: "strong" as const })),
          value: currencies.length === 1 ? Number(currencies[0]![1].toFixed(2)) : currencies.map(([currency, value]) => `${value.toFixed(2)} ${currency}`).join(", "),
          places: places.pricePlaces,
        },
      },
    });
  }
  return {
    ...reportShell(title, input, extras, input.include.has("filters")),
    subtitle: "Stone detail · each memo with the stones still on memo",
    cards: input.include.has("cards") && extras.cards?.length ? extras.cards : null,
    columns,
    rows,
    continuedTitle: "· stone detail (continued)",
    noun: "stone lines",
    sheet: title,
  };
}

export function memoOutstandingJob(spec: ReportSpec, title: string, source: RowSource<MemoEntry>, extras: ReportExtras & { fileName: string }): ExportJob<readonly MemoEntry[]> {
  const noun = ["memo", "memos"] as const;
  return {
    target: memoOutstandingTarget(spec),
    heading: `Export / Print · ${title}`,
    rows: rowOptions(source, noun),
    load: async (scope, signal, purpose) => ({ data: await loadRows(source, scope, signal, purpose) }),
    compose: (entries, input) => buildMemoOutstanding(spec, title, entries, input, extras),
    fileName: extras.fileName,
    summary: (doc) => {
      const memos = doc.kind === "report" ? doc.rows.filter((row) => row.type === "group").length : 0;
      const lines = doc.kind === "report" ? doc.rows.filter((row) => row.type === "row").length : 0;
      return `${f.plural(memos, "memo")} · ${f.plural(lines, "stone line")}`;
    },
  };
}

/** Items grouped under their memo, in the rows' order. */
export function groupEntries(rows: readonly VendorListRow[], items: readonly VendorItem[]): MemoEntry[] {
  const byDoc = new Map<string, VendorItem[]>();
  for (const item of items) {
    const list = byDoc.get(item.memoReceiveId) ?? [];
    list.push(item);
    byDoc.set(item.memoReceiveId, list);
  }
  return rows.map((row) => ({ row, items: byDoc.get(row.memoReceiveId) ?? [] }));
}

/** The page's memos with every stone (collapsed memos load theirs, ≤ 25 memos a call). */
export async function fetchPageEntries(rows: readonly VendorListRow[], known: ReadonlyMap<string, readonly VendorItem[]>, fetchItems: (ids: string[]) => Promise<{ items: VendorItem[] }>, chunk = 25): Promise<MemoEntry[]> {
  const missing = rows.map((row) => row.memoReceiveId).filter((id) => !known.has(id));
  const fetched: VendorItem[] = [];
  for (let start = 0; start < missing.length; start += chunk) fetched.push(...(await fetchItems(missing.slice(start, start + chunk))).items);
  const loaded = new Map<string, readonly VendorItem[]>(known);
  for (const entry of groupEntries(rows.filter((row) => missing.includes(row.memoReceiveId)), fetched)) loaded.set(entry.row.memoReceiveId, entry.items);
  return rows.map((row) => ({ row, items: loaded.get(row.memoReceiveId) ?? [] }));
}
