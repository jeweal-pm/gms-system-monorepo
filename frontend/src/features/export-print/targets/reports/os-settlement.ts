import type { Cell } from "../../model/doc";
import * as f from "../../model/format";
import { dateCell, moneyCell, sumOf, textCell, type FlatColumn, type FlatReport } from "../reports";

/**
 * FE-EP-008 O/S Payable / O/S Receivable (inventory R4 / R5, Q-EP-16): the page's columns (Document, Date, Vendor /
 * Customer + lines, Due date + caption, Amount + foreign caption, Paid / Received + pending, Balance, Status), the
 * open rows' settlements under their row (Q-OP-16) and the Total of the printed rows (rows without a rate are left out).
 */

export type SettlementRow = {
  docNo: string;
  docDate: string;
  dueDate: string;
  overdueDays: number;
  status: string;
  partyCode: string;
  partyName: string;
  lineCount: number;
  firstStoneCode: string;
  extraStoneCodes: number;
  currency: string;
  rate: string | null;
  amountDoc: string;
  amount: string | null;
  settled: string | null;
  pending: string | null;
  balance: string | null;
  balanceDoc: string;
  /** Settlement documents of an open row. */
  history?: readonly { docNo: string; docDate: string; remark: string; amount: string; status: string }[];
};

type Kind = { id: "outstanding-payable" | "outstanding-receivable"; title: string; party: string; settled: string; history: string };
export const OS_PAYABLE: Kind = { id: "outstanding-payable", title: "O/S Payable", party: "Vendor", settled: "Paid", history: "Payable" };
export const OS_RECEIVABLE: Kind = { id: "outstanding-receivable", title: "O/S Receivable", party: "Customer", settled: "Received", history: "Receivable" };

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
export function dueText(overdueDays: number): string {
  if (overdueDays > 0) return `${days(overdueDays)} overdue`;
  if (overdueDays === 0) return "Due today";
  return `in ${days(-overdueDays)}`;
}
// os-payable / os-receivable rev 2 (dev 2026-12-07): "Open" reads "Upcoming"; settled rows read Paid / Received (the pages' labels).
const STATUS: Record<string, string> = { OVERDUE: "Overdue", OPEN: "Upcoming", APPROVED: "Approved", PENDING_APPROVAL: "Pending approval", REVISION_REQUESTED: "Revision requested" };
const SETTLED_LABEL: Record<Kind["id"], string> = { "outstanding-payable": "Paid", "outstanding-receivable": "Received" };
const statusText = (status: string, kind?: Kind) => (status === "SETTLED" && kind ? SETTLED_LABEL[kind.id] : STATUS[status] ?? status);
const lines = (row: SettlementRow) => `${f.plural(row.lineCount, "line")}${row.firstStoneCode.trim() ? ` · ${row.firstStoneCode.trim()}${row.extraStoneCodes > 0 ? ` +${row.extraStoneCodes}` : ""}` : ""}`;

export function osSettlementReport(kind: Kind, companyCurrency: string | null): FlatReport<SettlementRow> {
  const priced = (row: SettlementRow) => row.rate !== null && row.amount !== null;
  const foreign = (row: SettlementRow, places: f.Places) => (priced(row) && companyCurrency && row.currency !== companyCurrency && row.rate ? `${f.money(row.amountDoc, places)} ${row.currency} @ ${f.rate(row.rate)}` : null);
  const columns: FlatColumn<SettlementRow>[] = [
    { key: "document", label: "Document", locked: true, width: 70, cell: (row) => textCell(row.docNo, [], true) },
    { key: "date", label: "Date", width: 50, cell: (row) => dateCell(row.docDate) },
    { key: "party", label: kind.party, width: "*", cell: (row) => textCell(row.partyName || row.partyCode, [lines(row)]) },
    { key: "due", label: "Due date", width: 62, cell: (row) => dateCell(row.dueDate, row.status === "SETTLED" ? [] : [dueText(row.overdueDays)]) },
    { key: "amount", label: "Amount", align: "right", width: 78, cell: (row, places) => (priced(row) ? moneyCell(row.amount, places, "", [foreign(row, places)]) : moneyCell(row.amountDoc, places, row.currency, ["No exchange rate"])) },
    { key: "settled", label: kind.settled, align: "right", width: 70, cell: (row, places) => moneyCell(priced(row) ? row.settled : null, places, "", row.pending && Number(row.pending) ? [`${f.money(row.pending, places)} pending`] : []) },
    { key: "balance", label: "Balance", align: "right", width: 72, cell: (row, places) => ({ ...(priced(row) ? moneyCell(row.balance, places) : moneyCell(row.balanceDoc, places, row.currency)), strong: true }) },
    { key: "status", label: "Status", width: 50, cell: (row) => textCell(statusText(row.status, kind)) },
  ];
  return {
    id: kind.id,
    title: kind.title,
    subtitle: companyCurrency ? `Amounts in ${companyCurrency}` : undefined,
    columns,
    noun: ["document", "documents"],
    expand: (row, places) =>
      (row.history ?? []).map((item): Record<string, Cell> => ({
        document: textCell(`  ${item.docNo}`, [kind.history]),
        date: dateCell(item.docDate),
        party: textCell(item.remark.trim() || f.EMPTY),
        settled: moneyCell(item.amount, places),
        status: textCell(statusText(item.status)),
      })),
    total: (rows, places) => {
      const counted = rows.filter(priced);
      const excluded = rows.length - counted.length;
      return {
        party: textCell(excluded ? `${excluded} without an exchange rate left out` : ""),
        amount: moneyCell(sumOf(counted, (row) => row.amount).toFixed(2), places),
        settled: moneyCell(sumOf(counted, (row) => row.settled).toFixed(2), places),
        balance: moneyCell(sumOf(counted, (row) => row.balance).toFixed(2), places),
      };
    },
  };
}
