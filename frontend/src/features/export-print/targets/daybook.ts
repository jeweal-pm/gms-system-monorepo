import { z } from "zod";
import { inventoryRequest, type InventoryClientDeps } from "@/lib/inventory-client";
import { flowDot } from "@/features/trade-document/flow-status";
import { rangeLabel, SORT_OPTIONS, type DaybookConfig, type DaybookSort } from "@/features/trade-document/daybook/model";
import { masterRead, type ReadDeps } from "../data/reads";
import type { Cell, DocColumn, ReportPrint, ReportRow } from "../model/doc";
import * as f from "../model/format";
import type { ComposeInput, ExportJob } from "../model/job";
import { DAYBOOK_DOCS_MAX } from "../model/limits";
import type { TargetDef } from "../model/settings";

/**
 * FE-EP-009 Daybook Report · Detail (ui-spec "Daybook Report · Detail", S-14; SA api-contract §3): the lines of the
 * ≤ 100 selected documents through `<doc>.printDetail` (master) / `GET /<path>/print-detail` (inventory), in the
 * Daybook's sort order, as a V3 fixed report: document bands, line tables, subtotals, totals per currency.
 */

const dec = z.string();
export const printDetailLineSchema = z.object({
  position: z.number().int(),
  kind: z.enum(["STONE", "SETTLEMENT"]),
  side: z.enum(["SOURCE", "RESULT"]).nullable(),
  stone: z.string(),
  shape: z.string(),
  size: z.string(),
  color: z.string(),
  clarity: z.string(),
  cutting: z.string(),
  quality: z.string(),
  stoneCode: z.string(),
  lot: z.string(),
  stockId: z.string().nullable(),
  location: z.string().nullable(),
  fromLocation: z.string().nullable(),
  toLocation: z.string().nullable(),
  certificate: z.string(),
  pcs: z.number().nullable(),
  weightCt: dec.nullable(),
  priceUnit: z.string().nullable(),
  unitPrice: dec.nullable(),
  amount: dec.nullable(),
  refDocNo: z.string().nullable(),
  refCurrency: z.string().nullable(),
  exchangeRate: dec.nullable(),
  paidAmountDoc: dec.nullable(),
  paidAmount: dec.nullable(),
  remark: z.string(),
});
export const printDetailDocumentSchema = z.object({
  id: z.string(),
  docNo: z.string(),
  docDate: z.string(),
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "REVISION_REQUESTED", "APPROVED", "REJECTED", "CANCELLED"]),
  partyName: z.string().nullable(),
  currency: z.string().nullable(),
  createdAt: z.string(),
  submittedByName: z.string().nullable(),
  totals: z.object({ pcs: z.number().nullable(), weightCt: dec.nullable(), amount: dec.nullable(), grandTotal: dec.nullable() }),
  lines: z.array(printDetailLineSchema),
});
export const printDetailSchema = z.object({ documents: z.array(printDetailDocumentSchema), missingIds: z.array(z.string()), lineCount: z.number().int() });
export type PrintDetail = z.infer<typeof printDetailSchema>;
export type PrintDetailDocument = z.infer<typeof printDetailDocumentSchema>;

/** Daybook key → the master router name, or the inventory path. */
const MASTER_ROUTER: Partial<Record<string, string>> = {
  quotation: "quotation",
  reserve: "reserve",
  "memo-out": "memoOut",
  "memo-out-return": "memoOutReturn",
  "memo-receive": "memoReceive",
  "memo-return": "memoReturn",
  "purchase-order": "purchaseOrder",
  purchase: "purchase",
  payable: "payable",
};
const INVENTORY_PATH = new Set(["sale", "receivable", "load-to-stock", "merge-split", "stock-adjustment", "stock-transfer-location"]);

export function printDetailRoute(key: string): { service: "master"; path: string } | { service: "inventory"; path: string } {
  const router = MASTER_ROUTER[key];
  if (router) return { service: "master", path: `${router}.printDetail` };
  if (INVENTORY_PATH.has(key)) return { service: "inventory", path: `/${key}/print-detail` };
  throw new Error(`no printDetail for ${key}`);
}

export function readPrintDetail(key: string, ids: readonly string[], deps: ReadDeps & InventoryClientDeps = {}): Promise<PrintDetail> {
  const route = printDetailRoute(key);
  const list = ids.slice(0, DAYBOOK_DOCS_MAX);
  if (route.service === "master") return masterRead(route.path, { ids: list }, printDetailSchema, deps);
  return inventoryRequest(route.path, { query: { ids: list.join(",") }, schema: printDetailSchema, signal: deps.signal }, deps);
}

export const DAYBOOK_TARGET: TargetDef = { id: "daybook", variant: "fixed", columns: [], include: [] };

export type DaybookPrintInput = {
  config: DaybookConfig;
  requireApproval: boolean;
  ids: readonly string[];
  /** List total ("{k} of {n} documents"). */
  total: number | undefined;
  from: string;
  to: string;
  partyLabel: string | null;
  sort: DaybookSort;
};

const STONE_COLUMNS = (priced: boolean): DocColumn[] => [
  { key: "stone", label: "Stone", width: "*" },
  { key: "lot", label: "Lot", width: 60 },
  { key: "pcs", label: "Pcs", width: 30, align: "right" },
  { key: "cts", label: "Cts", width: 44, align: "right" },
  ...(priced
    ? ([
        { key: "price", label: "Price / Unit", width: 78, align: "right" },
        { key: "amount", label: "Amount", width: 72, align: "right" },
      ] as DocColumn[])
    : []),
];
const SETTLEMENT_COLUMNS: DocColumn[] = [
  { key: "stone", label: "Doc No.", width: "*" },
  { key: "currency", label: "Currency", width: 46 },
  { key: "rate", label: "Rate", width: 50, align: "right" },
  { key: "pcs", label: "Paid (doc)", width: 80, align: "right" },
  { key: "amount", label: "Amount", width: 80, align: "right" },
];

const unitText = (unit: string | null) => (unit === "PER_CT" || unit === "CT" ? "/ct" : unit === "PER_PCS" || unit === "PCS" ? "/pc" : "");

function lineCells(line: PrintDetail["documents"][number]["lines"][number], places: f.Places): Record<string, Cell> {
  if (line.kind === "SETTLEMENT")
    return {
      stone: { text: line.refDocNo ?? f.EMPTY, strong: true, value: line.refDocNo ?? "", lines: line.remark ? [{ text: line.remark, tone: "muted" }] : undefined },
      currency: { text: line.refCurrency ?? f.EMPTY, value: line.refCurrency ?? "" },
      rate: { text: f.rate(line.exchangeRate), value: f.toNumber(line.exchangeRate, 6), places: 4 },
      pcs: { text: f.money(line.paidAmountDoc, places), value: f.toNumber(line.paidAmountDoc, 2), places: places.pricePlaces },
      amount: { text: f.money(line.paidAmount, places), value: f.toNumber(line.paidAmount, 2), places: places.pricePlaces },
    };
  const details = [line.shape, line.size, line.color, line.quality, line.clarity, line.cutting].filter(Boolean).join(" · ");
  const place = line.fromLocation || line.toLocation ? `${line.fromLocation ?? ""} → ${line.toLocation ?? ""}` : line.location ?? "";
  return {
    stone: {
      text: `${line.side ? `${line.side === "SOURCE" ? "Source" : "Result"} · ` : ""}${line.stone || line.stoneCode || f.EMPTY}${details ? ` · ${details}` : ""}`,
      value: [line.side, line.stone, details].filter(Boolean).join(" · "),
      lines: [line.certificate && `Cer. ${line.certificate}`, place].filter(Boolean).map((text) => ({ text: String(text), tone: "muted" as const })),
    },
    lot: { text: line.lot || f.EMPTY, value: line.lot },
    pcs: { text: f.pcs(line.pcs), value: line.pcs, places: 0 },
    cts: { text: f.weight(line.weightCt, places), value: f.toNumber(line.weightCt, 3), places: places.weightPlaces },
    price: { text: line.unitPrice ? `${f.money(line.unitPrice, places)} ${unitText(line.priceUnit)}`.trim() : f.EMPTY, value: f.toNumber(line.unitPrice, 4), places: places.pricePlaces },
    amount: { text: f.money(line.amount, places), value: f.toNumber(line.amount, 2), places: places.pricePlaces },
  };
}

type Sums = { pcs: number; cts: number; amount: number };
const addSums = (sums: Sums, cells: Record<string, Cell>) => {
  const n = (key: string) => (typeof cells[key]?.value === "number" ? (cells[key]!.value as number) : 0);
  return { pcs: sums.pcs + n("pcs"), cts: sums.cts + n("cts"), amount: sums.amount + n("amount") };
};

export function buildDaybook(detail: PrintDetail, input: DaybookPrintInput, compose: ComposeInput): ReportPrint {
  const { config, requireApproval } = input;
  const { places } = compose;
  const settlement = config.key === "payable" || config.key === "receivable";
  const priced = settlement || config.hasGrandTotal;
  const columns = settlement ? SETTLEMENT_COLUMNS : STONE_COLUMNS(priced);
  const sumCells = (sums: Sums, currency: string | null): Record<string, Cell> =>
    settlement
      ? { amount: { text: `${f.money(sums.amount.toFixed(2), places)}${currency ? ` ${currency}` : ""}`, value: Number(sums.amount.toFixed(2)), places: places.pricePlaces } }
      : {
          pcs: { text: f.pcs(sums.pcs), value: sums.pcs, places: 0 },
          cts: { text: f.weight(sums.cts.toFixed(3), places), value: Number(sums.cts.toFixed(3)), places: places.weightPlaces },
          ...(priced ? { amount: { text: `${f.money(sums.amount.toFixed(2), places)}${currency ? ` ${currency}` : ""}`, value: Number(sums.amount.toFixed(2)), places: places.pricePlaces } } : {}),
        };

  const order = new Map(input.ids.map((id, index) => [id, index]));
  const documents = [...detail.documents].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const rows: ReportRow[] = [];
  const byCurrency = new Map<string, Sums>();
  const statuses = new Map<string, number>();
  // SA: a priced document with `currency: null` is in the company currency.
  const currencyOf = (document: PrintDetailDocument) => (priced ? (document.currency ?? compose.context?.company?.currencyCode ?? null) : null);
  for (const document of documents) {
    const currency = currencyOf(document);
    const status = flowDot(document.status, requireApproval).label;
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
    const by = document.submittedByName ? `by ${document.submittedByName} · ${f.time(document.createdAt)}` : f.time(document.createdAt);
    rows.push({
      type: "group",
      id: document.id,
      title: document.docNo,
      parts: [{ text: f.date(document.docDate) }, ...(document.partyName ? [{ text: document.partyName, tone: "strong" as const }] : []), { text: `● ${status}` }, ...(by ? [{ text: by }] : [])],
    });
    let sums: Sums = { pcs: 0, cts: 0, amount: 0 };
    for (const line of document.lines) {
      const cells = lineCells(line, places);
      sums = addSums(sums, cells);
      rows.push({ type: "row", group: document.id, cells });
    }
    rows.push({ type: "subtotal", group: document.id, label: `Subtotal ${document.docNo}`, cells: sumCells(sums, currency) });
    const key = currency ?? "";
    const before = byCurrency.get(key) ?? { pcs: 0, cts: 0, amount: 0 };
    byCurrency.set(key, { pcs: before.pcs + sums.pcs, cts: before.cts + sums.cts, amount: before.amount + sums.amount });
  }
  const breakdown = [...statuses].map(([label, count]) => `${label} ${count}`).join(" · ");
  const lead = `Total · ${f.plural(documents.length, "document")}${breakdown ? ` · ${breakdown}` : ""}`;
  const currencies = [...byCurrency.keys()];
  currencies.forEach((currency, index) => {
    rows.push({ type: "total", label: currencies.length > 1 ? (index === 0 ? `${lead} · ${currency}` : currency) : lead, cells: sumCells(byCurrency.get(currency)!, currency || null) });
  });

  const range = rangeLabel(input.from, input.to);
  const sortLabel = SORT_OPTIONS.find((option) => option.value === input.sort)?.label ?? input.sort;
  const company = compose.context?.company?.name ?? "";
  const of = input.total !== undefined ? `${documents.length} of ${input.total}` : String(documents.length);
  const amountsIn = priced && currencies.filter(Boolean).length ? ` · amounts in ${currencies.filter(Boolean).join(", ")}` : "";
  return {
    kind: "report",
    style: "daybook",
    paper: compose.settings.paper,
    orientation: compose.settings.orientation,
    kicker: company.toUpperCase(),
    title: "Daybook Report · Detail",
    subtitle: [config.title, range, ...(input.partyLabel ? [input.partyLabel] : []), sortLabel].join(" · "),
    pairs: [
      ["Printed", f.dateTime(compose.now)],
      ...(compose.user ? [["By", compose.user] as const] : []),
    ],
    cards: null,
    columns,
    rows,
    continuedTitle: "· detail (continued)",
    continuedRight: range,
    footer: `Daybook Report · Detail · ${of} documents in ${range}${amountsIn}`,
    signatures: ["Printed by", "Checked by"],
    noun: "lines",
    sheet: `${config.title} Daybook`,
  };
}

export const missingNote = (count: number) => (count > 0 ? `${count} document${count === 1 ? "" : "s"} could not be printed.` : null);

export function daybookJob(input: DaybookPrintInput, read: typeof readPrintDetail = readPrintDetail): ExportJob<PrintDetail> {
  return {
    target: DAYBOOK_TARGET,
    heading: "Export / Print · Daybook Report · Detail",
    load: async (_scope, signal) => {
      const detail = await read(input.config.key, input.ids, { signal });
      const note = missingNote(detail.missingIds.length);
      return { data: detail, notes: note ? [note] : [] };
    },
    compose: (detail, compose) => buildDaybook(detail, input, compose),
    fileName: `${input.config.key}-daybook-${f.stamp(new Date())}`,
  };
}
