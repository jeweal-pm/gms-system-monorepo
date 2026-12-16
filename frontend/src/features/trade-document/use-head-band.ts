import { useLayoutEffect, type RefObject } from "react";

const isPainted = (color: string) => color !== "" && color !== "transparent" && color !== "rgba(0, 0, 0, 0)";

/** The colour of a table section: on its first cell, that cell's row, or the section itself (outwards). */
function sectionColor(section: HTMLElement): string | undefined {
  const cell = section.querySelector("th, td");
  return [cell, cell?.parentElement, section].map((element) => (element ? getComputedStyle(element).backgroundColor : "")).find(isPainted);
}

/**
 * Owner 2026-12-14: report tables keep thin scrollbar gutters that are invisible until hover, so beside the grey header
 * (and under the grey Total row) they showed as white notches. This paints bands of those sections' colours across the
 * top and bottom of the scroll box (`.gms-head-band`, fixed to the box), sized to cover the section plus the gutter.
 */
export function useHeadBand(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const box = ref.current;
    const head = box?.querySelector("thead");
    if (!box || !head) return undefined;
    const foot = box.querySelector("tfoot");
    const apply = () => {
      // Owner 2026-12-15: inside a clipping frame (REPORT_TABLE_FRAME) pull the box out by its vertical scrollbar gutter,
      // so the frame hides the gutter and tinted rows reach the right edge instead of ending in a white strip.
      if (box.parentElement && getComputedStyle(box.parentElement).overflow === "hidden") {
        const gutter = box.offsetWidth - box.clientWidth - box.clientLeft * 2;
        box.style.marginRight = gutter > 0 ? `-${gutter}px` : "";
      }
      box.style.setProperty("--gms-head-h", `${head.offsetHeight + box.clientTop}px`);
      const headColor = sectionColor(head);
      if (headColor) box.style.setProperty("--gms-head-bg", headColor);
      if (!foot) return;
      // Everything below the scrollport (bottom border + horizontal gutter) plus the Total row itself.
      const below = box.offsetHeight - box.clientTop - box.clientHeight;
      box.style.setProperty("--gms-foot-h", `${foot.offsetHeight + below}px`);
      const footColor = sectionColor(foot);
      if (footColor) box.style.setProperty("--gms-foot-bg", footColor);
    };
    apply();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(apply);
    observer.observe(head);
    observer.observe(box);
    if (foot) observer.observe(foot);
    return () => observer.disconnect();
  });
}
