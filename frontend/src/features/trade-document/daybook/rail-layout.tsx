"use client";

import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { pageZoom, viewportHeight } from "@/lib/viewport";
import { DaybookHostContext } from "./daybook-panel";

/** Owner 2026-12-11: the panel ends 24 px above the bottom of the window, so its footer (Print report) is always in view. */
export const RAIL_PANEL_BOTTOM_GAP = 24;
/** Owner 2026-12-11: never taller than this, however much window is left. */
export const RAIL_PANEL_MAX_HEIGHT = 713;
/** Below this the panel stops shrinking (header, filters, a few rows and the footer still fit). */
export const RAIL_PANEL_MIN_HEIGHT = 360;

/** The panel's height for a top edge at `top` px in a window `windowHeight` px high. */
export const railPanelHeight = (top: number, windowHeight: number) =>
  Math.max(RAIL_PANEL_MIN_HEIGHT, Math.min(RAIL_PANEL_MAX_HEIGHT, Math.round(windowHeight - RAIL_PANEL_BOTTOM_GAP - top)));

/**
 * daybook-filters FE-DB-003 (ui-spec "Placement", Q-DB-01/02): the slot of the rail's panel (Daybook or Summary Value)
 * inside the Item card, between the item content and the 40 px rail column. The card needs `relative`.
 *
 * - ≥ 1280 px (`xl`): inline, 420 px wide, sticky at the top of the scroll area; the list scrolls inside; the item
 *   content narrows; no shadow.
 * - < 1280 px: today's overlay over the card (absolute, 440 px, at most the card width less the rail).
 * - Height (owner 2026-12-11, replaces the fixed 637 px): from the panel's top down to 24 px above the window's bottom,
 *   at most 713 px, re-measured on scroll and resize (CSS alone can't follow a sticky top); the CSS fallback covers the first paint.
 *
 * A `fieldset` so a read-only document can disable the Summary Value panel only (`disabled`); the Daybook's filters
 * stay usable (form-guidelines). `onClose` and the page's options payload reach the Daybook through context.
 */
export function RailPanelSlot({
  children,
  onClose,
  disabled,
  partySource,
  fill = false,
}: {
  children?: ReactNode;
  onClose: () => void;
  disabled?: boolean;
  partySource?: unknown;
  /** Owner 2026-12-16 (Payable / Receivable): cover the parent's box instead, so the panel is exactly as tall as it. */
  fill?: boolean;
}) {
  const host = useMemo(() => ({ onClose, partySource }), [onClose, partySource]);
  const ref = useRef<HTMLFieldSetElement>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const slot = ref.current;
    if (!slot) return undefined;
    let scroller: HTMLElement | null = slot.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    let frame = 0;
    const fit = () => {
      frame = 0;
      // In the page's CSS pixels (0.8 zoom at 1024–1279 px, lib/viewport).
      const zoom = pageZoom();
      const next = railPanelHeight(slot.getBoundingClientRect().top / zoom, viewportHeight(zoom));
      setHeight((current) => (current === next ? current : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(fit);
    };
    fit();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      target.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return (
    <DaybookHostContext.Provider value={host}>
      <fieldset
        ref={ref}
        disabled={disabled}
        data-rail-slot=""
        style={fill || height === null ? undefined : { height }}
        className={
          fill
            ? "absolute inset-0 flex min-w-0 flex-col"
            : [
                "absolute top-4 right-16 z-30 flex h-[min(713px,calc(var(--app-vh)-160px))] w-[440px] max-w-[calc(100%-5rem)] min-w-0 flex-col",
                "xl:sticky xl:top-4 xl:right-auto xl:z-auto xl:-mr-2 xl:w-[420px] xl:max-w-none xl:shrink-0 xl:self-start",
              ].join(" ")
        }
      >
        {children}
      </fieldset>
    </DaybookHostContext.Provider>
  );
}
