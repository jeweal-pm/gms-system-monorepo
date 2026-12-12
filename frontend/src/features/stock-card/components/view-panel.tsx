"use client";

import type { RefObject } from "react";
import { CustomizeViewPanelShell } from "@/components/ui/customize-view";
import { hideAllColumns, LOCKED_COLUMNS, setColumnShown, showAllColumns, viewLists, type ViewPrefs } from "../view-prefs";

type PanelProps = {
  open: boolean;
  prefs: ViewPrefs;
  onChange: (prefs: ViewPrefs) => void;
  onClose: () => void;
  /** Toolbar button that gets focus back on close. */
  returnFocus: RefObject<HTMLButtonElement | null>;
};

/**
 * Customize view (Q-SC-12): Stone Code and Balance are locked; Location, Lot, the stone detail line and the lot vendor line switch per browser. Docked beside the report per design 392 through the shared
 * CustomizeViewPanelShell (rendered inside CustomizeViewLayout by the page).
 */
export function StockCardViewPanel({ open, prefs, onChange, onClose, returnFocus }: PanelProps) {
  const { shown, hidden } = viewLists(prefs);
  return (
    <CustomizeViewPanelShell
      open={open}
      onClose={onClose}
      returnFocus={returnFocus}
      locked={LOCKED_COLUMNS}
      shown={shown}
      hidden={hidden}
      onToggle={(key, show) => onChange(setColumnShown(prefs, key, show))}
      onHideAll={() => onChange(hideAllColumns())}
      onShowAll={() => onChange(showAllColumns())}
    />
  );
}
