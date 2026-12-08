"use client";

import { useMemo, type ReactNode } from "react";
import { DaybookHostContext } from "./daybook-panel";

/**
 * daybook-filters FE-DB-003 (ui-spec "Placement", Q-DB-01/02): the slot of the rail's panel (Daybook or Summary Value)
 * inside the Item card, between the item content and the 40 px rail column. The card needs `relative`.
 *
 * - ≥ 1280 px (`xl`): inline, 420 px wide, sticky at the top of the scroll area, fixed 637 px high (owner 2026-12-07);
 *   the list scrolls inside; the item content narrows; no shadow. Below `xl` the overlay is at most 637 px high.
 * - < 1280 px: today's overlay over the card (absolute, 440 px, at most the card width less the rail).
 *
 * A `fieldset` so a read-only document can disable the Summary Value panel only (`disabled`); the Daybook's filters
 * stay usable (form-guidelines). `onClose` and the page's options payload reach the Daybook through context.
 */
export function RailPanelSlot({ children, onClose, disabled, partySource }: { children?: ReactNode; onClose: () => void; disabled?: boolean; partySource?: unknown }) {
  const host = useMemo(() => ({ onClose, partySource }), [onClose, partySource]);
  return (
    <DaybookHostContext.Provider value={host}>
      <fieldset
        disabled={disabled}
        data-rail-slot=""
        className={[
          "absolute top-4 right-16 bottom-4 z-30 flex max-h-[637px] w-[440px] max-w-[calc(100%-5rem)] min-h-[480px] min-w-0 flex-col",
          "xl:sticky xl:top-4 xl:right-auto xl:bottom-auto xl:z-auto xl:-mr-2 xl:h-[637px] xl:max-h-none xl:w-[420px] xl:max-w-none xl:shrink-0 xl:self-start",
        ].join(" ")}
      >
        {children}
      </fieldset>
    </DaybookHostContext.Provider>
  );
}
