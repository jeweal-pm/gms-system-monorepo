"use client";

import type { RefObject } from "react";
import { CustomizeViewPanelShell } from "@/components/ui/customize-view";
import { hideAllColumns, lockedColumns, setColumnShown, showAllColumns, viewLists, type ViewPrefs } from "../model";
import { useReportSpec } from "./report-context";

export { ColumnSwitch } from "@/components/ui/customize-view";

type PanelProps = {
  open: boolean;
  prefs: ViewPrefs;
  onChange: (prefs: ViewPrefs) => void;
  onClose: () => void;
  /** Toolbar button that gets focus back on close. */
  returnFocus: RefObject<HTMLButtonElement | null>;
};

/**
 * Customize view (D 05/06, docked per design 392): "Shown in table" lists the locked columns (greyed, always on) and the
 * shown switchable columns; "Hidden in table" lists the rest, both in column-header order. Rendered inside
 * CustomizeViewLayout by the page; the shared shell owns the layout, focus and Escape behaviour.
 */
export function CustomizeViewPanel({ open, prefs, onChange, onClose, returnFocus }: PanelProps) {
  const spec = useReportSpec();
  const { shown, hidden } = viewLists(prefs, spec);
  return (
    <CustomizeViewPanelShell
      open={open}
      onClose={onClose}
      returnFocus={returnFocus}
      locked={lockedColumns(spec)}
      shown={shown}
      hidden={hidden}
      onToggle={(key, show) => onChange(setColumnShown(prefs, key, show))}
      onHideAll={() => onChange(hideAllColumns(prefs))}
      onShowAll={() => onChange(showAllColumns(prefs))}
    />
  );
}
