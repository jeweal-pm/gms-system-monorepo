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
 * Customize view (FE-AG-008, Q-AG-12): Stock ID, Load date, Stone code, Aging and Balance are locked; Load no., Account and the stone detail line switch per browser. Docked beside the report per design 392 through the shared
 * CustomizeViewPanelShell (rendered inside CustomizeViewLayout by the page).
 */
export function AgingStockViewPanel({ open, prefs, onChange, onClose, returnFocus }: PanelProps) {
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
