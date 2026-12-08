import { agingLabel, isOverYear, priceSourceLabel, specLine as agingSpecLine, startCaption } from "@/features/aging-stock/model";
import type { AgingRow } from "@/features/aging-stock/types";
import { cardName, detailLine, stockIdText, vendorLine } from "@/features/stock-card/model";
import type { CardHeader, CardRow, Txn } from "@/features/stock-card/types";
import { priceCaption, unitLabel } from "@/features/stock-value/model";
import type { ValueHeader, ValueRow, ValueTxn } from "@/features/stock-value/types";
import type { Cell } from "../../model/doc";
import * as f from "../../model/format";
import { dateCell, moneyCell, pcsCell, sumOf, textCell, weightCell, type FlatColumn, type FlatReport } from "../reports";

/**
 * FE-EP-008 stock reports (R6–R10, Q-EP-16): Stock Card list / detail, Stock Value list / detail and Aging Stock, each
 * with the columns of its page (the page's Customize view keeps working on screen; COLUMNS here is the print choice).
 */

const optional = (value: number | string | null | undefined, cell: (v: number | string) => Cell): Cell => (value === null || value === undefined ? { text: "", value: null } : cell(value));

// ---- Stock Card ----

export function stockCardListReport(): FlatReport<CardRow> {
  return {
    id: "stock-card",
    title: "Stock Card",
    columns: [
      { key: "stone", label: "Stone code", locked: true, width: "*", cell: (row) => textCell(cardName(row), [detailLine(row)], true) },
      { key: "location", label: "Location", width: 70, cell: (row) => textCell(row.location) },
      { key: "lot", label: "Lot", width: 80, cell: (row) => textCell(row.lot, [vendorLine(row.vendorName, row.vendorCount)]) },
      { key: "balancePcs", label: "Pcs", group: "Balance", band: true, align: "right", width: 40, cell: (row) => pcsCell(row.balancePcs) },
      { key: "balanceCts", label: "Cts", group: "Balance", band: true, align: "right", width: 56, cell: (row, places) => weightCell(row.balanceWeightCt, places) },
    ],
    noun: ["card", "cards"],
    total: (rows, places) => ({ balancePcs: pcsCell(sumOf(rows, (row) => row.balancePcs)), balanceCts: weightCell(sumOf(rows, (row) => row.balanceWeightCt).toFixed(3), places) }),
  };
}

const movementColumns = <T extends Txn>(): FlatColumn<T>[] => [
  { key: "docNo", label: "Doc No", locked: true, width: "*", cell: (row) => textCell(row.docNo, [row.docTypeLabel], true) },
  { key: "date", label: "Date", width: 50, cell: (row) => dateCell(row.docDate) },
  { key: "stockId", label: "Stock ID", width: 62, cell: (row) => textCell(stockIdText(row.stockId, row.stockIdExtra)) },
  { key: "account", label: "Account", width: 80, cell: (row) => textCell(row.accountName) },
  { key: "inPcs", label: "Pcs", group: "In", align: "right", width: 30, cell: (row) => optional(row.inPcs, pcsCell) },
  { key: "inCts", label: "Cts", group: "In", align: "right", width: 44, cell: (row, places) => optional(row.inWeightCt, (value) => weightCell(value, places)) },
  { key: "outPcs", label: "Pcs", group: "Out", align: "right", width: 30, cell: (row) => optional(row.outPcs, pcsCell) },
  { key: "outCts", label: "Cts", group: "Out", align: "right", width: 44, cell: (row, places) => optional(row.outWeightCt, (value) => weightCell(value, places)) },
  { key: "balancePcs", label: "Pcs", group: "Balance", band: true, align: "right", width: 30, cell: (row) => pcsCell(row.balancePcs) },
  { key: "balanceCts", label: "Cts", group: "Balance", band: true, align: "right", width: 44, cell: (row, places) => weightCell(row.balanceWeightCt, places) },
];

const movementTotal = <T extends Txn>(rows: readonly T[], places: f.Places): Record<string, Cell> => {
  const last = rows[rows.length - 1];
  return {
    inPcs: pcsCell(sumOf(rows, (row) => row.inPcs)),
    inCts: weightCell(sumOf(rows, (row) => row.inWeightCt).toFixed(3), places),
    outPcs: pcsCell(sumOf(rows, (row) => row.outPcs)),
    outCts: weightCell(sumOf(rows, (row) => row.outWeightCt).toFixed(3), places),
    ...(last ? { balancePcs: pcsCell(last.balancePcs), balanceCts: weightCell(last.balanceWeightCt, places) } : {}),
  };
};

const cardSubtitle = (header: CardHeader | ValueHeader) => [`Location ${header.location || "—"}`, `Lot ${header.lot || "—"}`, detailLine(header)].filter(Boolean).join(" · ");

export function stockCardDetailReport(header: CardHeader): FlatReport<Txn> {
  return { id: "stock-card", title: `Stock Card – ${cardName(header)}`, subtitle: cardSubtitle(header), columns: movementColumns<Txn>(), noun: ["transaction", "transactions"], total: movementTotal };
}

// ---- Stock Value ----

type Priced = { price: string | null; priceSource: string; priceSourceLabel: string | null };
const priceCell = (row: Priced, places: f.Places, source = true) => moneyCell(row.price, places, "", source ? [priceCaption(row.priceSource, row.priceSourceLabel)] : []);

export function stockValueListReport(): FlatReport<ValueRow> {
  return {
    id: "stock-value",
    title: "Stock Value",
    columns: [
      { key: "location", label: "Location", width: 64, cell: (row) => textCell(row.location) },
      { key: "stone", label: "Stone code", locked: true, width: "*", cell: (row) => textCell(cardName(row), [detailLine(row)], true) },
      { key: "lot", label: "Lot No.", width: 60, cell: (row) => textCell(row.lot) },
      { key: "pcs", label: "Pcs", align: "right", width: 30, cell: (row) => pcsCell(row.balancePcs) },
      { key: "cts", label: "Weight", align: "right", width: 46, cell: (row, places) => weightCell(row.balanceWeightCt, places) },
      { key: "price", label: "Price", align: "right", width: 70, cell: (row, places) => priceCell(row, places) },
      { key: "unit", label: "Unit", width: 30, cell: (row) => textCell(unitLabel(row.priceUnit)) },
      { key: "amount", label: "Amount", align: "right", width: 72, cell: (row, places) => moneyCell(row.amount, places) },
      { key: "profitLoss", label: "Profit/Loss", align: "right", width: 66, cell: (row, places) => moneyCell(row.profitLoss, places) },
    ],
    noun: ["card", "cards"],
    total: (rows, places) => ({
      pcs: pcsCell(sumOf(rows, (row) => row.balancePcs)),
      cts: weightCell(sumOf(rows, (row) => row.balanceWeightCt).toFixed(3), places),
      amount: moneyCell(sumOf(rows, (row) => row.amount).toFixed(2), places),
      profitLoss: moneyCell(sumOf(rows, (row) => row.profitLoss).toFixed(2), places),
    }),
  };
}

export function stockValueDetailReport(header: ValueHeader): FlatReport<ValueTxn> {
  return {
    id: "stock-value",
    title: `Stock Value – ${cardName(header)}`,
    subtitle: cardSubtitle(header),
    columns: [
      ...movementColumns<ValueTxn>(),
      { key: "price", label: "Price", group: "Current value", align: "right", width: 62, cell: (row, places) => priceCell(row, places) },
      { key: "amount", label: "Amount", group: "Current value", align: "right", width: 66, cell: (row, places) => moneyCell(row.amount, places) },
      { key: "profitLoss", label: "Profit & Loss", align: "right", width: 60, cell: (row, places) => moneyCell(row.profitLoss, places) },
    ],
    noun: ["transaction", "transactions"],
    total: (rows, places) => ({ ...movementTotal(rows, places), profitLoss: moneyCell(sumOf(rows, (row) => row.profitLoss).toFixed(2), places) }),
  };
}

// ---- Aging Stock ----

export function agingStockReport(): FlatReport<AgingRow> {
  return {
    id: "aging-stock",
    title: "Aging Stock",
    columns: [
      { key: "stockId", label: "Stock ID", locked: true, width: 60, cell: (row) => textCell(row.stockId, [], true) },
      { key: "loadDate", label: "Load date", width: 56, cell: (row) => dateCell(row.agingStartDate, [startCaption(row.agingStartKind, row.agingRestarted)]) },
      { key: "loadNo", label: "Load no.", width: 62, cell: (row) => textCell(row.loadNo) },
      { key: "account", label: "Account", width: 70, cell: (row) => textCell(row.account) },
      { key: "stone", label: "Stone code", width: "*", cell: (row) => textCell(row.stoneCode, [agingSpecLine(row)]) },
      { key: "aging", label: "Aging", align: "right", width: 44, cell: (row) => ({ text: agingLabel(row.agingDays), value: row.agingDays, places: 0, strong: isOverYear(row.agingDays) }) },
      { key: "pcs", label: "Pcs", group: "Balance", band: true, align: "right", width: 30, cell: (row) => pcsCell(row.balancePcs) },
      { key: "cts", label: "Weight", group: "Balance", band: true, align: "right", width: 46, cell: (row, places) => weightCell(row.balanceWeightCt, places) },
      { key: "price", label: "Price", align: "right", width: 66, cell: (row, places) => moneyCell(row.price, places, "", [priceSourceLabel(row.priceSource, row.priceUnit)]) },
      { key: "amount", label: "Amount", align: "right", width: 70, cell: (row, places) => moneyCell(row.amount, places) },
    ],
    noun: ["stock", "stocks"],
    total: (rows, places) => ({
      pcs: pcsCell(sumOf(rows, (row) => row.balancePcs)),
      cts: weightCell(sumOf(rows, (row) => row.balanceWeightCt).toFixed(3), places),
      amount: moneyCell(sumOf(rows, (row) => row.amount).toFixed(2), places),
    }),
  };
}
