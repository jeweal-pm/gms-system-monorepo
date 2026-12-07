"use client";

import { PrintFrame } from "@/features/stock-card/components/print-view";
import { PARTY_COLUMN, type DaybookConfig, type PrintRow } from "./model";

const cell = "border border-black px-1.5 py-1 text-left align-top";
const num = `${cell} text-right`;

/**
 * daybook-filters FE-DB-006 (S-09, S-10, SA-DBK-11): the printed report of the selected, loaded Daybook rows in the
 * list's order. Pages without a party print "Details" and no Grand total; no totals row (Q-DB-07).
 */
export function DaybookPrintContent({ config, rows, scope, printedAt }: { config: DaybookConfig; rows: readonly PrintRow[]; scope: readonly string[]; printedAt: string }) {
  const partyColumn = config.partyKind ? PARTY_COLUMN[config.partyKind] : "Details";
  return (
    <PrintFrame title={`${config.title} Daybook`} scope="Selected documents" filters={scope} printedAt={printedAt}>
      <table className="mt-3 w-full border-collapse text-gms-label">
        <thead className="table-header-group">
          <tr>
            <th className={num}>#</th>
            <th className={cell}>Doc No.</th>
            <th className={cell}>Doc date</th>
            <th className={cell}>{partyColumn}</th>
            <th className={cell}>Status</th>
            {config.hasGrandTotal && <th className={num}>Grand total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="break-inside-avoid">
              <td className={num}>{row.no}</td>
              <td className={cell}>{row.docNo}</td>
              <td className={cell}>{row.docDate}</td>
              <td className={cell}>{row.party || "—"}</td>
              <td className={cell}>{row.status}</td>
              {config.hasGrandTotal && <td className={num}>{row.total ?? "—"}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </PrintFrame>
  );
}
