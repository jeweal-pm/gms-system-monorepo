"use client";

import { useNumberFormat } from "@/features/decimal-setup/number-format-provider";
import { shortDate, unitLabel, type LoadRowValues } from "../form";
import type { PurchaseLineRef } from "../types";
import { CerCell, GradeCell, HeaderCell, loadSortAccessors, StoneCell, StoneCodeCell } from "./cells";
import { usePickerSort } from "@/features/trade-document/picker-ui";
import { TABLE_HEAD, TABLE_ROW } from "@/features/trade-document/table-row";
import { useDocText } from "@/i18n/doc-text";

const SOURCE_SORT = loadSortAccessors<{ ref: PurchaseLineRef }>(({ ref }) => ({ attrs: ref, location: ref.location, pcs: ref.remainingPcs, weightCt: ref.remainingWeightCt, price: ref.unitPrice, amount: ref.remainingAmountBase }));

/** "per ct · rate 36.20" (the rate only when the PU is in another currency). */
export function priceSub(ref: Pick<PurchaseLineRef, "priceUnit" | "purchase">, companyCurrency: string): string {
  const unit = unitLabel(ref.priceUnit);
  return ref.purchase.currency !== companyCurrency ? `${unit} · rate ${ref.purchase.rate}` : unit;
}

/**
 * The Stock IDs issued from a PU line, in row order (INV-20261223-001 item 7): once a load is approved its Item table shows
 * them instead of "New on load · Auto". A merged row's one ID belongs to each of its lines.
 */
export function issuedStockIds(rows: readonly Pick<LoadRowValues, "sources" | "stockId">[], purchaseLineId: string): string {
  return [...new Set(rows.filter((row) => row.stockId && row.sources.includes(purchaseLineId)).map((row) => row.stockId))].join(", ");
}

/**
 * T-04 Item table (FE-LS-003): the picked PU lines, read-only, one row each. Pcs / Weight / Amount are the line's
 * remaining before this document (IT-7…10); the location is the PU line's (IT-3, DV-03).
 */
export function LoadSourceTable({ sources, rows = [], companyCurrency }: { sources: readonly PurchaseLineRef[]; rows?: readonly Pick<LoadRowValues, "sources" | "stockId">[]; companyCurrency: string }) {
  const nf = useNumberFormat();
  const tx = useDocText();
  // Owner 2026-12-24: the headers sort the rows on screen; # keeps each line's picked position.
  const { rows: sorted, sortProps } = usePickerSort(sources.map((ref, index) => ({ ref, index })), SOURCE_SORT);
  // Owner design 2026-11-30: the Item table keeps a fixed 200 px height; the empty state is the bordered "No data" box.
  if (sources.length === 0) return <SourceEmpty />;
  return (
    <div className="h-[200px] overflow-auto rounded-lg">
      <table className="w-full min-w-[1100px] border-collapse text-sm text-[#1C252E]" aria-label={tx("Picked purchase lines")}>
        <thead className={`sticky top-0 z-[1] text-left ${TABLE_HEAD}`}>
          <tr>
            <th scope="col" className="w-10 px-3 py-3 font-normal text-[#6B7480]">#</th>
            <HeaderCell title="Stone Code" sub="Stock ID · Lot" sort={sortProps("Stone Code")} />
            <HeaderCell title="Location" sort={sortProps("Location")} />
            <HeaderCell title="Stone" sub="Shape · Size" sort={sortProps("Stone")} />
            <HeaderCell title="Color · Clarity" sub="Cutting · Quality" sort={sortProps("Color · Clarity")} />
            <HeaderCell title="Cer Type" sub="Cer No." sort={sortProps("Cer Type")} />
            <HeaderCell title="Pcs" right sort={sortProps("Pcs")} />
            <HeaderCell title="Weight (cts)" right sort={sortProps("Weight (cts)")} />
            <HeaderCell title="Price" sub="Unit" right sort={sortProps("Price")} />
            <HeaderCell title="Amount" right sort={sortProps("Amount")} />
          </tr>
        </thead>
        <tbody className="whitespace-nowrap">
          {sorted.map(({ ref, index }) => {
            const stockIds = issuedStockIds(rows, ref.purchaseLineId);
            return (
            <tr key={ref.purchaseLineId} className={TABLE_ROW}>
              <td className="px-3 py-4 text-[#6B7480]">{index + 1}</td>
              <td className="px-3 py-4">
                <StoneCodeCell code={ref.stoneCode} label={stockIds ? "Stock ID" : "New on load"} stockId={stockIds || null} lot={ref.lot} note={`From ${ref.purchase.docNo} · ${shortDate(ref.purchase.docDate)}`} />
              </td>
              <td className="px-3 py-4">{ref.location || "—"}</td>
              <td className="px-3 py-4"><StoneCell attrs={ref} /></td>
              <td className="px-3 py-4"><GradeCell attrs={ref} /></td>
              <td className="px-3 py-4"><CerCell attrs={ref} /></td>
              <td className="px-3 py-4 text-right tabular-nums">{ref.remainingPcs}</td>
              <td className="px-3 py-4 text-right tabular-nums">{nf.weight(ref.remainingWeightCt)}</td>
              <td className="px-3 py-4 text-right tabular-nums">
                {nf.unitPrice(ref.unitPrice)} {ref.purchase.currency}
                <div className="mt-1 text-xs text-[#6B7480]">{tx(priceSub(ref, companyCurrency))}</div>
              </td>
              <td className="px-3 py-4 text-right font-medium tabular-nums">{nf.money(ref.remainingAmountBase)}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Empty Item table (owner design 2026-11-30): inbox icon, "No data" and the hint, in a 200 px bordered box. */
function SourceEmpty() {
  const tx = useDocText();
  return (
    <div role="status" className="flex h-[200px] flex-col items-center justify-center rounded-lg border border-[#EEF0F2] text-center">
      <svg aria-hidden width="48" height="36" viewBox="96 0 49 37" fill="none" className="mb-4">
        <path d="M143.5 13.6653L133.354 2.24866C132.867 1.47048 132.156 1 131.407 1H109.593C108.844 1 108.133 1.47048 107.646 2.24767L97.5 13.6663V22.8367H143.5V13.6653Z" stroke="#D9D9D9" />
        <path d="M130.113 16.8127C130.113 15.2197 131.107 13.9045 132.34 13.9035H143.5V31.9059C143.5 34.0131 142.18 35.7402 140.55 35.7402H100.45C98.82 35.7402 97.5 34.0121 97.5 31.9059V13.9035H108.66C109.893 13.9035 110.887 15.2167 110.887 16.8098V16.8316C110.887 18.4247 111.892 19.7111 113.124 19.7111H127.876C129.108 19.7111 130.113 18.4128 130.113 16.8197V16.8127V16.8127Z" fill="#FAFAFA" stroke="#D9D9D9" />
      </svg>
      <p className="text-base font-semibold text-[#1C252E]">{tx("No data")}</p>
      <p className="mt-1 text-sm text-[#637381]">{tx("Use the PU button above to add items.")}</p>
    </div>
  );
}
