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
 * Customize view (Q-SV-22): Stone Code, the BALANCE columns and Profit/Loss are locked; Location, Lot No., the stone detail line, Unit and the price source line switch per browser. Docked beside the report per design 392 through the shared
 * CustomizeViewPanelShell (rendered inside CustomizeViewLayout by the page).
 */
export function StockValueViewPanel({ open, prefs, onChange, onClose, returnFocus }: PanelProps) {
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
