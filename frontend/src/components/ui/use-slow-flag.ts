import { useEffect, useState } from "react";

/** Owner 2026-12-15 (flicker): a load shorter than this shows no skeleton at all. */
export const SLOW_LOAD_MS = 300;

/**
 * True once `active` has stayed true for `delayMs`; false again as soon as it ends. Master Code pages keep the current
 * form on screen while the next record loads and only swap to the skeleton when the load is actually slow, so picking
 * rows in the list no longer flashes skeleton → form on every click.
 */
export function useSlowFlag(active: boolean, delayMs = SLOW_LOAD_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setSlow(true), delayMs);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [active, delayMs]);
  return active && slow;
}
