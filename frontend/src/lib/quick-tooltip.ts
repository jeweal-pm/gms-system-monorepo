import { pageZoom } from "./viewport";

/**
 * Owner 2026-12-14: every tooltip on the site shows quickly and sits to the LEFT of the thing being pointed at.
 *
 * The app uses plain `title` attributes (≈ 280 of them). The browser shows those late (~1 s) and wherever it likes, so
 * while the pointer is over an element with a title this lifts the text into `data-gms-tip`, removes `title` (no native
 * tooltip), and shows one dark bubble after `SHOW_DELAY_MS`. Leaving puts `title` back, so the accessible description and
 * any React update keep working. Only when there is no room on the left does the bubble go to the right.
 */

export const SHOW_DELAY_MS = 120;
export const TIP_GAP = 8;
const EDGE = 4;
const TIP_ATTR = "data-gms-tip";

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

/** Where the bubble goes, in screen pixels: left of the target, vertically centred, kept inside the window. */
export function tipPosition(target: Box, tip: { width: number; height: number }, viewport: { width: number; height: number }) {
  let left = target.left - TIP_GAP - tip.width;
  let side: "left" | "right" = "left";
  if (left < EDGE) {
    const right = target.right + TIP_GAP;
    if (right + tip.width <= viewport.width - EDGE) {
      left = right;
      side = "right";
    } else left = EDGE;
  }
  const top = Math.min(Math.max(target.top + target.height / 2 - tip.height / 2, EDGE), Math.max(EDGE, viewport.height - EDGE - tip.height));
  return { left, top, side };
}

export const TIP_CLASS =
  "pointer-events-none fixed z-[1000] max-w-[280px] rounded-md bg-[#1C252E] px-2 py-1 text-xs leading-4 font-normal whitespace-pre-line text-white shadow-md";

export function installQuickTooltip(doc: Document): () => void {
  const win = doc.defaultView;
  if (!win) return () => undefined;
  let current: Element | null = null;
  let timer: number | undefined;
  let bubble: HTMLDivElement | null = null;

  const restore = () => {
    if (current) {
      const text = current.getAttribute(TIP_ATTR);
      if (text !== null && !current.hasAttribute("title")) current.setAttribute("title", text);
    }
  };
  const hide = () => {
    win.clearTimeout(timer);
    timer = undefined;
    bubble?.remove();
    bubble = null;
    restore();
    current = null;
  };
  const show = (element: Element, text: string) => {
    if (!element.isConnected) return;
    bubble = doc.createElement("div");
    bubble.setAttribute("role", "tooltip");
    bubble.className = TIP_CLASS;
    bubble.textContent = text;
    bubble.style.left = "0px";
    bubble.style.top = "0px";
    bubble.style.visibility = "hidden";
    doc.body.append(bubble);
    const zoom = pageZoom(bubble);
    const tip = bubble.getBoundingClientRect();
    const { left, top } = tipPosition(element.getBoundingClientRect(), tip, { width: win.innerWidth, height: win.innerHeight });
    bubble.style.left = `${left / zoom}px`;
    bubble.style.top = `${top / zoom}px`;
    bubble.style.visibility = "";
  };

  const onOver = (event: Event) => {
    const element = (event.target as Element | null)?.closest?.(`[title], [${TIP_ATTR}]`);
    if (!element || element === current) return;
    hide();
    const fresh = element.getAttribute("title");
    if (fresh !== null) {
      element.setAttribute(TIP_ATTR, fresh);
      element.removeAttribute("title");
    }
    const text = (element.getAttribute(TIP_ATTR) ?? "").trim();
    current = element;
    if (!text) return;
    timer = win.setTimeout(() => show(element, text), SHOW_DELAY_MS);
  };
  const onOut = (event: Event) => {
    if (!current) return;
    const next = (event as MouseEvent).relatedTarget as Node | null;
    if (next && current.contains(next)) return;
    hide();
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  doc.addEventListener("mouseover", onOver, true);
  doc.addEventListener("mouseout", onOut, true);
  doc.addEventListener("pointerdown", hide, true);
  doc.addEventListener("keydown", onKey, true);
  win.addEventListener("scroll", hide, true);
  win.addEventListener("blur", hide);
  return () => {
    hide();
    doc.removeEventListener("mouseover", onOver, true);
    doc.removeEventListener("mouseout", onOut, true);
    doc.removeEventListener("pointerdown", hide, true);
    doc.removeEventListener("keydown", onKey, true);
    win.removeEventListener("scroll", hide, true);
    win.removeEventListener("blur", hide);
  };
}
