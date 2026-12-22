"use client";

import { Trash2, X } from "lucide-react";
import type { ReactNode } from "react";
import { cx, focusRing } from "@/components/ui/button";
import { useDocText } from "@/i18n/doc-text";

type ItemSelectionBarProps = {
  /** Ticked rows. The bar renders nothing while this is 0. */
  count: number;
  /** Rows in the table. */
  total: number;
  onSelectAll: () => void;
  onClear: () => void;
  /** Omit to hide the Remove button (for example, read-only or a mode that cannot remove rows). */
  onRemove?: () => void;
  /** Overrides `count >= total` when the selection can hold rows that are not in `total` (report pages). */
  allSelected?: boolean;
  /** Extra controls after the Select all link (report Print / Excel). */
  actions?: ReactNode;
  /** Report wording, e.g. "Select all 3 matching" / "Deselect all 3 matching" / "3 selected". */
  labels?: { selectAll?: string; clear?: string; allCount?: string };
  /** Sit in the flow instead of covering the item section header. */
  inline?: boolean;
};

/**
 * Covers the item section header while rows are ticked.
 * The "Select all" link becomes "Clear selection" once every row is ticked,
 * so one click undoes the whole selection.
 * The header needs `relative` (ITEM_SECTION_HEAD has it).
 */
export function ItemSelectionBar({ count, total, onSelectAll, onClear, onRemove, allSelected, actions, labels, inline = false }: ItemSelectionBarProps) {
  const tx = useDocText();
  if (count <= 0) return null;
  const all = allSelected ?? (total > 0 && count >= total);
  const link = cx("rounded-gms-sm text-sm font-medium text-gms-primary underline-offset-2 hover:underline", focusRing);
  return (
    <div
      role="toolbar"
      aria-label={tx("Selected items")}
      data-item-selection-bar=""
      className={cx("flex items-center gap-3 bg-gms-surface", inline ? "min-h-9 w-full" : "absolute inset-0 z-10")}
    >
      <span className="text-sm text-[#1C252E]" aria-live="polite">
        {tx(all ? (labels?.allCount ?? `All ${count} selected`) : `${count} selected`)}
      </span>
      <span aria-hidden className="text-[#919EAB]">·</span>
      {all ? (
        <button type="button" className={link} onClick={onClear}>
          {tx(labels?.clear ?? "Clear selection")}
        </button>
      ) : (
        <button type="button" className={link} onClick={onSelectAll}>
          {tx(labels?.selectAll ?? `Select all (${total})`)}
        </button>
      )}
      {actions && <span className="ml-3 flex items-center gap-1">{actions}</span>}
      <span className="ml-auto flex items-center gap-2">
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className={cx(
              "inline-flex h-9 items-center gap-2 rounded-lg bg-gms-danger-button pl-1.5 pr-3 text-sm font-medium text-white hover:brightness-95",
              focusRing,
            )}
          >
            <Trash2 className="size-4" aria-hidden /> {tx("Remove")}
          </button>
        )}
        <button
          type="button"
          aria-label={tx("Clear selection")}
          onClick={onClear}
          className={cx("inline-flex size-8 items-center justify-center rounded-gms-md text-[#637381] hover:bg-black/5", focusRing)}
        >
          <X className="size-4" aria-hidden />
        </button>
      </span>
    </div>
  );
}
