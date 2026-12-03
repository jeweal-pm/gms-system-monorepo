"use client";

import { purchaseHref } from "@/features/purchase/form";
import { SettlementTable } from "@/features/settlement/components/settlement-table";
import { PAYABLE_LABELS, toSettlementRow, type PayableRow } from "../form";

/**
 * T-04 (payable UI rev 2) on the shared settlement table (receivable FE-RC-002): purchases paid, the Purchase number
 * links to the purchase in view mode.
 */
export function PayableTable({
  rows,
  onPaidChange,
  ...props
}: {
  rows: readonly PayableRow[];
  companyCurrency: string;
  readOnly: boolean;
  /** Row index → message (S-04 / S-05 / server row errors). */
  errors: ReadonlyMap<number, string>;
  today?: string;
  onPaidChange: (index: number, value: string) => void;
  onRemarkChange: (index: number, value: string) => void;
  onRemove: (index: number) => void;
}) {
  return <SettlementTable {...props} labels={PAYABLE_LABELS} documentHref={purchaseHref} rows={rows.map(toSettlementRow)} onAmountChange={onPaidChange} />;
}

export { viewDate } from "@/features/settlement/components/settlement-table";
