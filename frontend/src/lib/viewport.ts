/**
 * Owner 2026-12-11 (1024 × 768 design): between 1024 and 1279 px the whole app is drawn at 0.8 (CSS `zoom` on <html>,
 * globals.css), i.e. the 1280 layout scaled down, as the design's numbers (12.8, 10.67, 19.2 …) show.
 *
 * Under that zoom `getBoundingClientRect()` and `window.innerHeight` are screen pixels, while `style.top` / `height` set
 * in px are scaled again by the zoom. Divide screen measurements by `pageZoom()` before writing them into styles.
 */
export function pageZoom(): number {
  if (typeof window === "undefined" || typeof document === "undefined") return 1;
  const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom);
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

/** Window height in the page's CSS pixels. */
export const viewportHeight = (zoom = pageZoom()) => window.innerHeight / zoom;

/** A screen-space rect in the page's CSS pixels. */
export function cssRect<T extends Partial<Record<"top" | "bottom" | "left" | "right" | "width" | "height", number>>>(rect: T, zoom = pageZoom()): T {
  if (zoom === 1) return rect;
  const out: Record<string, number> = {};
  for (const key of ["top", "bottom", "left", "right", "width", "height"] as const) {
    const value = rect[key];
    if (typeof value === "number") out[key] = value / zoom;
  }
  return out as T;
}
