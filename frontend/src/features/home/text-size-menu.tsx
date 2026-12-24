"use client";

import { Check, ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { readTextSize, saveTextSize, TEXT_SIZES, type TextSize } from "@/lib/text-size";

/** Fixed "Aa" sample size per row (owner design 2026-12-24); not scaled by the current text size. */
const SAMPLE_PX: Record<TextSize, number> = { small: 11, medium: 14, large: 18 };

const itemClass =
  "flex h-9 w-full items-center gap-2 px-4 text-left text-gms-body outline-none transition-colors hover:bg-gms-nav-active focus:bg-gms-nav-active focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gms-primary";

/**
 * Topbar text size button (owner 2026-12-24): "A" with a chevron, between the language flag and the bell. Opens a radio
 * menu (Small / Medium / Large); the choice sets html[data-text-size] and is saved on this computer only.
 */
// The saved size lives in localStorage (an external store). Listeners re-read it after a change here or in another tab.
const textSizeListeners = new Set<() => void>();
function subscribeTextSize(listener: () => void) {
  textSizeListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    textSizeListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
const serverTextSize = (): TextSize => "small";

export function TextSizeMenu({ topbarIconButton }: Readonly<{ topbarIconButton: string }>) {
  const t = useTranslations("textSize");
  const [isOpen, setIsOpen] = useState(false);
  // The layout's inline script already applied the saved size; read the same value so the menu matches it.
  const current = useSyncExternalStore(subscribeTextSize, readTextSize, serverTextSize);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!isOpen) return;
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    function handlePointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isOpen]);

  function close(returnFocus: boolean) {
    setIsOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function choose(size: TextSize) {
    saveTextSize(size);
    textSizeListeners.forEach((listener) => listener());
    close(true);
  }

  function handleMenuKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "Tab") {
      setIsOpen(false);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
      const index = items.indexOf(document.activeElement as HTMLElement);
      const next = event.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
      items[next]?.focus();
    }
  }

  const label = `${t("menu")}: ${t(current)}`;
  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        onClick={() => setIsOpen((open) => !open)}
        className={`${topbarIconButton} w-auto! gap-1 rounded-full! border border-gms-text-secondary/60 px-3 ${isOpen ? "bg-gms-nav-active" : ""}`}
      >
        <span aria-hidden className="text-gms-body font-semibold leading-none">A</span>
        <ChevronDown aria-hidden size={14} strokeWidth={2} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>
      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t("menu")}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-gms-border bg-gms-surface shadow-gms-overlay"
        >
          <p className="px-4 pb-2 pt-4 text-gms-label font-semibold uppercase tracking-wide text-gms-text-secondary">{t("menu")}</p>
          {TEXT_SIZES.map((size) => {
            const selected = size === current;
            return (
              <button
                key={size}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-text-size-option={size}
                onClick={() => choose(size)}
                className={`${itemClass} ${selected ? "font-semibold text-gms-primary" : "text-gms-text"}`}
              >
                <span aria-hidden className="w-9 shrink-0 font-semibold" style={{ fontSize: `${SAMPLE_PX[size]}px`, lineHeight: 1 }}>
                  Aa
                </span>
                <span className="flex-1">{t(size)}</span>
                {selected && <Check aria-hidden size={16} strokeWidth={2.5} className="text-gms-primary" />}
              </button>
            );
          })}
          <div className="mx-4 mt-2 border-t border-gms-border" />
          <p className="px-4 pb-4 pt-3 text-gms-label text-gms-text-secondary">{t("note")}</p>
        </div>
      )}
    </div>
  );
}
