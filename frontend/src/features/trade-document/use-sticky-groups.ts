import { useLayoutEffect, type RefObject } from "react";

/**
 * Owner 2026-12-15: in a report table with expandable rows, an open main row stays pinned under the sticky header
 * while its sub-rows scroll by, then is pushed up and away by the end of its group so the next main row takes over.
 *
 * Mark every main row `data-group-head` and the open ones also `data-group-open`; the group is that row plus the rows
 * after it up to the next main row. globals.css makes an open row's cells sticky at
 * `top: calc(var(--gms-sticky-top) - var(--gms-push))`; this hook keeps `--gms-sticky-top` (the header height) on the
 * box and `--gms-push` on each open row (how far its group's end has pushed it up). Sticky cells are limited by the
 * whole table, not their group, hence the push.
 *
 * `page`: the table has no scroll box of its own (the page column scrolls) and its own sticky rows end at `top` px
 * (User & Permission: header + Select All). `ref` is then any wrapper of the table, `head` the selector of the lowest
 * sticky row, and scrolling anywhere on the page updates the push.
 */
export function useStickyGroups(ref: RefObject<HTMLElement | null>, page?: { top: number; head: string }) {
  const pageTop = page?.top;
  const pageHead = page?.head;
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      // A sticky table row does not move itself, only its cells do: measure its first cell.
      const found = box.querySelector(pageHead ?? "thead");
      const head = found instanceof HTMLTableRowElement ? (found.cells[0] ?? found) : found;
      // 1 px under the header: a fractional zoom must never leave a see-through seam between header and row.
      const zoomNow = (box as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      // Measured from the scrollport top to the header bottom (the header box can sit a border below the top).
      const portTop = box.getBoundingClientRect().top + box.clientTop * zoomNow;
      const headHeight = head ? (head.getBoundingClientRect().bottom - portTop) / zoomNow : 0;
      box.style.setProperty("--gms-sticky-top", `${pageTop ?? Math.max(0, Math.floor(headHeight) - 1)}px`);
      const rows = box.querySelectorAll<HTMLTableRowElement>("tr[data-group-open]");
      if (rows.length === 0) return;
      // Screen pixels → CSS pixels of the table (page zoom, lib/viewport).
      const zoom = (box as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      const headBottom = head ? head.getBoundingClientRect().bottom : box.getBoundingClientRect().top + box.clientTop;
      for (const row of rows) {
        let last: Element = row;
        while (last.nextElementSibling && !last.nextElementSibling.hasAttribute("data-group-head")) last = last.nextElementSibling;
        const rowHeight = row.getBoundingClientRect().height;
        const groupBottom = last.getBoundingClientRect().bottom;
        const push = Math.max(0, headBottom - zoom + rowHeight - groupBottom) / zoom;
        row.style.setProperty("--gms-push", `${Math.round(push * 100) / 100}px`);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    // Scroll events do not bubble; on the page they are caught on the way down.
    const scroller: EventTarget = pageTop === undefined ? box : document;
    scroller.addEventListener("scroll", schedule, { passive: true, capture: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(box);
    const table = box.querySelector("table");
    if (table) observer?.observe(table);
    const headEl = box.querySelector("thead");
    if (headEl) observer?.observe(headEl);
    return () => {
      scroller.removeEventListener("scroll", schedule, { capture: true });
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  });
}
