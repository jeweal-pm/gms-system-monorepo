"use client";

import { useCallback, type ComponentProps } from "react";
import {
  OutstandingBody as SharedOutstandingBody,
  OutstandingDocumentsDialog,
  type OutstandingState,
} from "@/features/settlement/components/outstanding-documents-dialog";
import { outstandingQuery, visibleRows as sharedVisibleRows, type OutstandingFilters } from "@/features/settlement/form";
import { PAYABLE_LABELS } from "../form";
import { usePayableOutstanding } from "../api";
import type { PayableOutstandingInput, PayableOutstandingRow } from "../types";

/**
 * P-01 Outstanding Payable (FE-PA-004) on the shared settlement dialog (receivable FE-RC-002): the vendor's approved
 * purchases still owed; `payableId` on edit adds back this payable's own amounts.
 */

export { SEARCH_MAX, RANGE_MAX_DAYS, RANGE_ERROR, DEFAULT_FILTERS, rangeError, nextSort, type OutstandingFilters } from "@/features/settlement/form";
export type { OutstandingState };
export const LOAD_ERROR = PAYABLE_LABELS.loadError;
export const EMPTY_TEXT = PAYABLE_LABELS.emptyText;
export const FILTERED_EMPTY_TEXT = PAYABLE_LABELS.filteredEmptyText;

const purchaseIdOf = (row: PayableOutstandingRow) => row.purchaseId;

/** The `payable.outstanding` input (cursor added by the infinite query); null while the range is invalid. */
export function outstandingInput(vendorId: string, filters: OutstandingFilters, payableId: string | null): PayableOutstandingInput | null {
  const shared = outstandingQuery(filters);
  if (!shared) return null;
  const { q, from, to, sort, dir, limit } = shared;
  return {
    vendorId,
    ...(q ? { q } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    sort,
    dir,
    ...(payableId ? { payableId } : {}),
    limit,
  };
}

/** Loaded rows minus those on the form, each purchase once. */
export const visibleRows = (pages: readonly { items: readonly PayableOutstandingRow[] }[] | undefined, excluded: ReadonlySet<string>) => sharedVisibleRows(pages, excluded, purchaseIdOf);

export function OutstandingPayableDialog({
  vendorId,
  payableId,
  ...props
}: {
  vendorId: string;
  payableId: string | null;
  excluded: ReadonlySet<string>;
  companyCurrency: string;
  onCancel: () => void;
  onConfirm: (rows: PayableOutstandingRow[]) => void;
}) {
  const toInput = useCallback((filters: OutstandingFilters) => outstandingInput(vendorId, filters, payableId), [vendorId, payableId]);
  return <OutstandingDocumentsDialog {...props} labels={PAYABLE_LABELS} rowId={purchaseIdOf} toInput={toInput} useRows={usePayableOutstanding} />;
}

/** The dialog's rows with the payable texts. */
export function OutstandingBody(props: Omit<ComponentProps<typeof SharedOutstandingBody<PayableOutstandingRow>>, "labels" | "rowId">) {
  return <SharedOutstandingBody {...props} labels={PAYABLE_LABELS} rowId={purchaseIdOf} />;
}
