"use client";

import { Check } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cssRect, pageZoom, viewportHeight } from "@/lib/viewport";
import { cx } from "./button";

/**
 * Owner 2026-12-17: no browser (OS) dropdown lists on the website. Placed right after a native `<select>`, this opens
 * our own list (the SelectMenu look: white card, 15 px rows, grey hover, ✓ on the chosen row) instead of the browser's.
 * The select stays the trigger and the source of truth: its look, ref, name, value and onChange are untouched; a pick
 * sets its value and fires a normal `change` event, so React and react-hook-form see an ordinary change.
 *
 * The list is position: fixed and opens below the select, or above when the window has less room below. Owner 2026-12-24
 * (stone code dropdown hidden behind the next fields): it is portalled to `listHost` — not left in the select's subtree,
 * where a transformed ancestor (the draggable framer-motion part rows) confined it under the following rows.
 */

/**
 * Where the open list is mounted: the nearest open dialog / popover (it stays in the top layer, e.g. the calendar card),
 * else the nearest un-zoomed sidebar (keeps its zoom), else `document.body` — above every transformed or clipping box.
 */
export function listHost(select: Element): Element {
  return select.closest("dialog[open], [popover], .gms-unzoom") ?? select.ownerDocument.body;
}
export function SelectPopup() {
  const markerRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<SelectItem[]>([]);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<ListPlace | null>(null);
  const [chosenValue, setChosenValue] = useState("");
  const [listLabel, setListLabel] = useState<string | undefined>();
  const [host, setHost] = useState<Element | null>(null);

  const select = useCallback(() => {
    const el = markerRef.current?.previousElementSibling;
    return el instanceof HTMLSelectElement ? el : null;
  }, []);

  const openList = useCallback(() => {
    const el = select();
    if (!el || el.disabled) return;
    const next = selectItems(el);
    const zoom = pageZoom();
    setItems(next);
    setChosenValue(el.value);
    setListLabel(el.getAttribute("aria-label") ?? undefined);
    setHost(listHost(el));
    setActive(Math.max(0, next.findIndex((item) => item.value === el.value)));
    setPlace(listPlace(cssRect(el.getBoundingClientRect(), zoom), viewportHeight(zoom)));
    setOpen(true);
  }, [select]);

  const choose = useCallback(
    (item: SelectItem | undefined) => {
      const el = select();
      setOpen(false);
      if (!el || !item || item.disabled) return;
      el.focus();
      if (el.value === item.value) return;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(el, item.value);
      el.dispatchEvent(new Event("change", { bubbles: true }));
    },
    [select],
  );

  // The select opens our list instead of its own: mouse press and the keys that would open the native list.
  useEffect(() => {
    const el = select();
    if (!el) return undefined;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0 || el.disabled) return;
      event.preventDefault();
      el.focus();
      if (open) setOpen(false);
      else openList();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!open) {
        if (event.key === " " || event.key === "Enter" || (event.altKey && event.key === "ArrowDown") || event.key === "F4") {
          event.preventDefault();
          openList();
        }
        return;
      }
      const step = (from: number, by: number) => nextEnabled(items, from, by);
      if (event.key === "Escape" || event.key === "Tab") {
        // Esc closes only this list, not the calendar / panel around it.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
        }
        setOpen(false);
      } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive((i) => step(i, event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        setActive(event.key === "Home" ? step(-1, 1) : step(items.length, -1));
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        choose(items[active]);
      } else if (event.key.length === 1) {
        // Type to jump, as the native list does.
        const key = event.key.toLowerCase();
        const at = items.findIndex((item, i) => i > active && !item.disabled && item.label.toLowerCase().startsWith(key));
        const first = items.findIndex((item) => !item.disabled && item.label.toLowerCase().startsWith(key));
        if (at >= 0 || first >= 0) {
          event.preventDefault();
          setActive(at >= 0 ? at : first);
        }
      }
    };
    el.addEventListener("mousedown", onMouseDown);
    el.addEventListener("keydown", onKeyDown);
    return () => {
      el.removeEventListener("mousedown", onMouseDown);
      el.removeEventListener("keydown", onKeyDown);
    };
  }, [select, open, openList, choose, items, active]);

  // Closes on a press outside, on any scroll behind it and on resize; the chosen row starts in view.
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!listRef.current?.contains(target) && target !== select()) setOpen(false);
    };
    const onScroll = (event: Event) => {
      if (!listRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, select]);

  // On open the chosen row sits in the middle of the list (a long Year list); afterwards keys keep the active row in view.
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    }
  }, [open, active]);

  return (
    <>
      <span ref={markerRef} hidden data-select-popup />
      {open && place && host && createPortal(
        <ul
          ref={listRef}
          role="listbox"
          aria-label={listLabel}
          data-select-list
          data-placement={place.placement}
          // Inside a <label>: keep the click from re-targeting the labelled control.
          onClick={(event) => event.preventDefault()}
          style={{ position: "fixed", left: place.left, minWidth: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
          className="z-[80] w-max max-w-[360px] overflow-y-auto rounded-gms-lg border border-gms-border bg-gms-surface py-2 text-left font-normal shadow-gms-overlay"
        >
          {items.map((item, index) => {
            const chosen = item.value === chosenValue;
            return (
              <li
                key={`${item.value}-${index}`}
                role="option"
                aria-selected={chosen}
                aria-disabled={item.disabled || undefined}
                data-index={index}
                onMouseEnter={() => !item.disabled && setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
                className={cx(
                  "flex items-center justify-between gap-3 px-5 py-2.5 text-[length:calc(15px+var(--gms-text-step))] whitespace-nowrap text-gms-text",
                  item.disabled ? "cursor-not-allowed text-gms-text-placeholder" : "cursor-pointer",
                  index === active && !item.disabled && "bg-gms-surface-sunken",
                  chosen && "font-medium",
                )}
              >
                <span className="truncate">{item.label}</span>
                {chosen && <Check className="size-4 shrink-0 text-gms-primary" aria-hidden />}
              </li>
            );
          })}
        </ul>,
        host,
      )}
    </>
  );
}

export type SelectItem = { value: string; label: string; disabled: boolean };

/** The rows of a select: its options, without a disabled empty placeholder ("Select …"). */
export function selectItems(el: Pick<HTMLSelectElement, "options">): SelectItem[] {
  return Array.from(el.options)
    .filter((option) => !(option.disabled && option.value === ""))
    .map((option) => ({ value: option.value, label: option.label || option.text, disabled: option.disabled }));
}

/** The next enabled row from `from` in direction `by`; stays put at either end. */
export function nextEnabled(items: readonly SelectItem[], from: number, by: number): number {
  for (let i = from + by; i >= 0 && i < items.length; i += by) if (!items[i].disabled) return i;
  return Math.min(Math.max(from, 0), Math.max(items.length - 1, 0));
}

export type ListPlace = { placement: "below" | "above"; left: number; width: number; top?: number; bottom?: number; maxHeight: number };
const GAP = 8;
const MAX_HEIGHT = 320;

/** Below the select, or above it when the window has less room below; at most 320 px tall. */
export function listPlace(rect: Pick<DOMRect, "top" | "bottom" | "left" | "width">, height: number): ListPlace {
  const below = height - rect.bottom - GAP * 2;
  const above = rect.top - GAP * 2;
  if (below >= MAX_HEIGHT || below >= above) {
    return { placement: "below", left: rect.left, width: rect.width, top: rect.bottom + GAP, maxHeight: Math.max(0, Math.min(MAX_HEIGHT, below)) };
  }
  return { placement: "above", left: rect.left, width: rect.width, bottom: height - rect.top + GAP, maxHeight: Math.min(MAX_HEIGHT, above) };
}
