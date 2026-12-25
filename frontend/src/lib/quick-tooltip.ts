import { pageZoom } from "./viewport";

/**
 * Every tooltip on the site shows quickly as one dark bubble.
 * Owner 2026-12-16: it sits BELOW the thing being pointed at, centred (top navbar, filter / search toolbars and the rest),
 * so it no longer covers the neighbouring controls; only when there is no room below does it go above.
 * (Was: to the left, owner 2026-12-14.)
 * Owner 2026-12-16: only icon-only, cut-off or disabled things get one (wantsTip); none on labelled fields and buttons.
 * Owner 2026-12-16: the bubble has a pointer arrow, and an element can ask for another side with
 * `data-tip-side="left" | "right" | "top" | "bottom"` (e.g. the Daybook / Summary rail icons go left).
 *
 * The app uses plain `title` attributes (≈ 280 of them). The browser shows those late (~1 s) and wherever it likes, so
 * while the pointer is over an element with a title this lifts the text into `data-gms-tip`, removes `title` (no native
 * tooltip), and shows the bubble after `SHOW_DELAY_MS`. Leaving puts `title` back, so the accessible description and
 * any React update keep working.
 */

export const SHOW_DELAY_MS = 120;
export const TIP_GAP = 8;
const EDGE = 4;
const TIP_ATTR = "data-gms-tip";

type Box = { left: number; top: number; right: number; bottom: number; width: number; height: number };

export type TipSide = "bottom" | "top" | "left" | "right";
const OPPOSITE: Record<TipSide, TipSide> = { bottom: "top", top: "bottom", left: "right", right: "left" };
export const isTipSide = (value: string | null): value is TipSide => value === "bottom" || value === "top" || value === "left" || value === "right";

/**
 * Where the bubble goes, in screen pixels: on the `prefer` side of the target (default below), centred on it, kept inside
 * the window. A side without room falls back to its opposite, then below / above.
 */
export function tipPosition(target: Box, tip: { width: number; height: number }, viewport: { width: number; height: number }, prefer: TipSide = "bottom") {
  const clamp = (value: number, size: number, max: number) => Math.min(Math.max(value, EDGE), Math.max(EDGE, max - EDGE - size));
  const midX = target.left + target.width / 2 - tip.width / 2;
  const midY = target.top + target.height / 2 - tip.height / 2;
  const place: Record<TipSide, () => { left: number; top: number } | null> = {
    bottom: () => (target.bottom + TIP_GAP + tip.height <= viewport.height - EDGE ? { left: clamp(midX, tip.width, viewport.width), top: target.bottom + TIP_GAP } : null),
    top: () => (target.top - TIP_GAP - tip.height >= EDGE ? { left: clamp(midX, tip.width, viewport.width), top: target.top - TIP_GAP - tip.height } : null),
    left: () => (target.left - TIP_GAP - tip.width >= EDGE ? { left: target.left - TIP_GAP - tip.width, top: clamp(midY, tip.height, viewport.height) } : null),
    right: () => (target.right + TIP_GAP + tip.width <= viewport.width - EDGE ? { left: target.right + TIP_GAP, top: clamp(midY, tip.height, viewport.height) } : null),
  };
  for (const side of [...new Set<TipSide>([prefer, OPPOSITE[prefer], "bottom", "top"])]) {
    const at = place[side]();
    if (at) return { ...at, side };
  }
  return { left: clamp(midX, tip.width, viewport.width), top: clamp(target.bottom + TIP_GAP, tip.height, viewport.height), side: "bottom" as TipSide };
}

/** The arrow points at the target centre from the bubble edge that faces it (bubble-relative pixels). */
export function arrowPosition(target: Box, at: { left: number; top: number; side: TipSide }, tip: { width: number; height: number }) {
  const inset = 8;
  const x = Math.min(Math.max(target.left + target.width / 2 - at.left, inset), tip.width - inset);
  const y = Math.min(Math.max(target.top + target.height / 2 - at.top, inset), tip.height - inset);
  if (at.side === "bottom") return { left: x, top: 0 };
  if (at.side === "top") return { left: x, top: tip.height };
  if (at.side === "left") return { left: tip.width, top: y };
  return { left: 0, top: y };
}

export const ARROW_CLASS = "absolute size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[#1C252E]";

/**
 * Owner 2026-12-16: tooltips only where they help — icon-only controls (no visible text), text cut off with "…" (shows the
 * full text), disabled controls (says why) and anything marked `data-tip-always`. Labelled fields and buttons get none.
 */
export function wantsTip(element: Element): boolean {
  if (element.hasAttribute("data-tip-always")) return true;
  if (!(element.textContent ?? "").trim()) return true;
  const box = element as HTMLElement;
  if (box.scrollWidth > box.clientWidth + 1) return true;
  const truncated = element.querySelector<HTMLElement>(".truncate, [class*='text-ellipsis']");
  if (truncated && truncated.scrollWidth > truncated.clientWidth + 1) return true;
  return element.matches(":disabled, [aria-disabled='true']") || element.querySelector(":disabled, [aria-disabled='true']") !== null;
}

/**
 * Owner 2026-12-24: where the bubble is mounted. Inside an open <dialog> or a popover (the photo viewer) — those sit in the
 * browser's top layer, so a bubble on <body> would be drawn behind them whatever its z-index; else on <body>.
 */
export function tipHost(element: Element): Element {
  return element.closest("dialog[open], [popover]") ?? element.ownerDocument.body;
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
    tipHost(element).append(bubble);
    const zoom = pageZoom(bubble);
    const tip = bubble.getBoundingClientRect();
    const target = element.getBoundingClientRect();
    const wanted = element.closest("[data-tip-side]")?.getAttribute("data-tip-side") ?? null;
    const at = tipPosition(target, tip, { width: win.innerWidth, height: win.innerHeight }, isTipSide(wanted) ? wanted : "bottom");
    const arrow = doc.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.className = ARROW_CLASS;
    const point = arrowPosition(target, at, tip);
    arrow.style.left = `${point.left / zoom}px`;
    arrow.style.top = `${point.top / zoom}px`;
    bubble.append(arrow);
    bubble.dataset.side = at.side;
    bubble.style.left = `${at.left / zoom}px`;
    bubble.style.top = `${at.top / zoom}px`;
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
    if (!text || !wantsTip(element)) return;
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
