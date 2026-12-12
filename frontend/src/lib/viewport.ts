/**
 * Owner 2026-12-12 (1280 × 800 and 1024 × 768 designs): below 1920 px the content is drawn smaller with CSS `zoom` on
 * <html> (globals.css: 1280 = × 2/3, 768–1279 = × 0.533); the sidebar (`.gms-unzoom`) shrinks half as much.
 *
 * Under that zoom `getBoundingClientRect()` and `window.innerHeight` are screen pixels, while `style.top` / `height` set
 * in px are scaled again by the zoom. Divide screen measurements by `pageZoom()` before writing them into styles; pass
 * the element being positioned when it may sit in the sidebar (`.gms-unzoom`, its own zoom).
 */
export function pageZoom(element?: Element | null): number {
  if (typeof window === "undefined" || typeof document === "undefined") return 1;
  // The effective zoom of an element (its ancestors' zooms multiplied), e.g. 1 inside the un-zoomed sidebar.
  const own = (element as (Element & { currentCSSZoom?: number }) | null | undefined)?.currentCSSZoom;
  if (typeof own === "number" && own > 0) return own;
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
