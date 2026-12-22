"use client";

import { ChevronDown, CircleX } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useNavText } from "../nav-text";
import type { TabView } from "./tab-host";
import { HOME_PATH, HOME_TITLE, MAX_TABS } from "./tab-state";

const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gms-primary";

export type TabBarProps = {
  tabs: TabView[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseAll: () => void;
};

/**
 * App Shell tab bar (app-shell-tabs UI rev 1, sources 03–07): ← tabs →, the count box with the list of
 * tabs, and Close all. Below `md` only the count box and its list are shown.
 */
export function TabBar({ tabs, activeId, onSelect, onClose, onCloseAll }: Readonly<TabBarProps>) {
  // Home has no tab (owner 2026-11-03), so an empty strip means only Home is open.
  const none = tabs.length === 0;
  const t = useTranslations("tabs");
  return (
    <div className="flex h-full min-w-0 flex-1 items-stretch">
      <PinnedHomeTab active={activeId === ""} />
      <TabStrip tabs={tabs} activeId={activeId} onSelect={onSelect} onClose={onClose} />
      <div className="flex shrink-0 items-center gap-3 pl-2 md:pl-3">
        <TabCountMenu tabs={tabs} activeId={activeId} disabled={none} onSelect={onSelect} onClose={onClose} onCloseAll={onCloseAll} closeAllDisabled={none} />
        <button
          type="button"
          onClick={onCloseAll}
          disabled={none}
          className={`hidden h-8 items-center gap-2 rounded-gms-md px-2 text-gms-body whitespace-nowrap text-gms-text-muted transition-colors hover:bg-gms-surface-sunken hover:text-gms-text disabled:bg-transparent disabled:text-gms-text-placeholder sm:flex ${focusRing}`}
        >
          <CircleX aria-hidden size={18} strokeWidth={1.5} />
          {t("closeAll")}
        </button>
      </div>
    </div>
  );
}

/** The selected tab glides to the middle of the strip (smooth unless the user asks for reduced motion). */
export function centerTab(strip: HTMLElement, tab: HTMLElement): void {
  const left = Math.max(0, tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2);
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  strip.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
}

/**
 * Owner 2026-11-30: the strip starts flush against the sidebar (pinned Home first), has no ← → arrows (it scrolls
 * with the wheel / trackpad), and the selected tab slides to the centre.
 */
function TabStrip({ tabs, activeId, onSelect, onClose }: Readonly<Pick<TabBarProps, "tabs" | "activeId" | "onSelect" | "onClose">>) {
  const stripRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("tabs");
  const text = useNavText();

  useEffect(() => {
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>(`[data-tab-id="${CSS.escape(activeId)}"]`);
    if (strip && tab) centerTab(strip, tab);
  }, [activeId, tabs.length]);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const buttons = Array.from(stripRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next = buttons[(index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length];
      next?.focus();
    } else if (event.key === "Delete") {
      event.preventDefault();
      onClose(tabs[index].id);
    }
  }

  return (
    <div className="hidden min-w-0 flex-1 items-stretch md:flex">
      <div ref={stripRef} role="tablist" aria-label={t("openPages")} className="-mb-px flex min-w-0 flex-1 items-end overflow-x-auto relative [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((tab, index) => {
          const active = tab.id === activeId;
          // i18n FE-I18N-002: the stored title stays English; the menu part is shown in the chosen language.
          const title = text.title(tab.title);
          return (
            <div
              key={tab.id}
              data-tab-id={tab.id}
              role="presentation"
              className={`group flex h-9 max-w-[220px] shrink-0 items-center gap-2 rounded-t-gms-md border-r border-gms-border-header px-3 transition-colors duration-200 ease-out ${
                // Owner 2026-11-07: the tab shell is 40px high and each tab 36px, bottom-aligned. Owner 2026-11-05: hover #F9F9F9, inactive #EDEDED; owner 2026-11-27: active #F9F9F9 (was #FFFFFF), matching the page. The strip overlaps the topbar's bottom
                // border by 1px (-mb-px): the active tab covers it so it joins the page below; inactive tabs draw the line.
                active
                  ? "bg-[#F9F9F9] text-gms-text"
                  : "bg-[#EDEDED] text-gms-text-muted shadow-[inset_0_-1px_0_var(--color-gms-border-header)] hover:bg-[#F9F9F9]"
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                title={title}
                onClick={() => onSelect(tab.id)}
                onKeyDown={(event) => handleKeyDown(event, index)}
                // Owner 2026-11-13: the shown tab's name is bold; the others are regular. `!` because the unlayered
                // `button { font: inherit }` in globals.css outranks layered utilities on a <button>.
                className={`min-w-0 truncate rounded-gms-sm py-1 text-gms-body tracking-normal ${active ? "font-semibold!" : "font-normal!"} ${focusRing}`}
              >
               {title}
              </button>
              {/* Owner 2026-11-03: no dot on the shown tab; it marks unsaved changes in the other tabs. */}
              {tab.dirty && !active && <span aria-label={t("unsavedChanges")} role="img" className="size-1.5 shrink-0 rounded-full bg-gms-primary" />}
              <CloseButton title={title} alwaysVisible={active} onClick={() => onClose(tab.id)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Owner 2026-11-30 pin icon (16 px); it takes the label colour, so it darkens with the shown Home tab. */
function PinIcon() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0">
      <path d="M8 10.6667V14" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
      <path
        d="M10 8L9.49493 5.47465C9.43593 5.17979 9.40647 5.03236 9.43433 4.89897C9.45707 4.79006 9.50667 4.68857 9.57873 4.60376C9.66687 4.49989 9.8014 4.43265 10.0703 4.29817L10.2444 4.21115C10.2963 4.18519 10.3223 4.17221 10.3453 4.15827C10.5285 4.04736 10.6472 3.85521 10.6645 3.64176C10.6667 3.61491 10.6667 3.5859 10.6667 3.52787C10.6667 3.34719 10.6667 3.25686 10.6579 3.18088C10.5871 2.56526 10.1014 2.0796 9.4858 2.00875C9.4098 2 9.31947 2 9.1388 2H6.8612C6.68053 2 6.59019 2 6.51422 2.00875C5.89859 2.0796 5.41293 2.56526 5.34208 3.18088C5.33333 3.25686 5.33333 3.34719 5.33333 3.52787C5.33333 3.5859 5.33333 3.61491 5.33551 3.64176C5.35278 3.85521 5.47154 4.04736 5.65472 4.15827C5.67777 4.17221 5.70372 4.18519 5.75563 4.21115L5.92968 4.29817C6.19863 4.43265 6.3331 4.49989 6.42129 4.60376C6.4933 4.68857 6.54294 4.79006 6.56568 4.89897C6.59353 5.03236 6.56404 5.17979 6.50507 5.47465L6 8H5.77778C5.36446 8 5.15779 8 4.98824 8.0454C4.52812 8.16873 4.16872 8.52813 4.04543 8.98827C4 9.1578 4 9.36447 4 9.7778C4 9.98447 4 10.0878 4.02271 10.1725C4.08436 10.4026 4.26406 10.5823 4.49412 10.6439C4.5789 10.6667 4.68223 10.6667 4.88889 10.6667H11.1111C11.3178 10.6667 11.4211 10.6667 11.5059 10.6439C11.7359 10.5823 11.9157 10.4026 11.9773 10.1725C12 10.0878 12 9.98447 12 9.7778C12 9.36447 12 9.1578 11.9546 8.98827C11.8313 8.52813 11.4719 8.16873 11.0117 8.0454C10.8422 8 10.6355 8 10.2222 8H10Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Owner 2026-11-30: Home is pinned as the first tab: a pin instead of ×, never closed, always shown (also below `md`).
 * It is a link to Home, so the tab host shows Home and leaves the other tabs inactive, as the sidebar's Home does.
 */
function PinnedHomeTab({ active }: Readonly<{ active: boolean }>) {
  const text = useNavText();
  return (
    <div className="-mb-px flex shrink-0 items-end">
      <Link
        href={HOME_PATH}
        data-pinned-home=""
        aria-current={active ? "page" : undefined}
        className={`flex h-9 items-center gap-2 rounded-tr-gms-md border-r border-gms-border-header px-3 text-gms-body tracking-normal transition-colors ${
          active ? "bg-[#F9F9F9] font-semibold text-gms-text" : "bg-[#EDEDED] text-gms-text-muted shadow-[inset_0_-1px_0_var(--color-gms-border-header)] hover:bg-[#F9F9F9]"
        } ${focusRing}`}
      >
        <PinIcon />
        {text.label(HOME_TITLE)}
      </Link>
    </div>
  );
}

/**
 * Owner 2026-11-13: the shown tab always has its ×; another tab shows it on hover (or while the tab has keyboard focus).
 * Hidden with opacity, not removed, so the tab keeps its width and the × stays reachable by keyboard.
 */
function CloseButton({ title, alwaysVisible, onClick }: Readonly<{ title: string; alwaysVisible: boolean; onClick: () => void }>) {
  const visibility = alwaysVisible ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100";
  const label = useTranslations("tabs")("closeTab", { title });
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={`shrink-0 rounded-full text-gms-text-muted transition-opacity hover:text-gms-text ${visibility} ${focusRing}`}>
      <CircleX aria-hidden size={18} strokeWidth={1.25} />
    </button>
  );
}

/** Q-TAB-07: the number of open tabs; opens the list of tabs to switch to or close. */
function TabCountMenu({
  tabs,
  activeId,
  disabled,
  closeAllDisabled,
  onSelect,
  onClose,
  onCloseAll,
}: Readonly<Pick<TabBarProps, "tabs" | "activeId" | "onSelect" | "onClose" | "onCloseAll"> & { disabled: boolean; closeAllDisabled: boolean }>) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("tabs");
  const text = useNavText();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const isOpen = open && !disabled;

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={t(tabs.length >= MAX_TABS ? "openTabsFull" : "openTabs", { count: tabs.length })}
        data-tabs-full={tabs.length >= MAX_TABS || undefined}
        onClick={() => setOpen((value) => !value)}
        // Owner design 2026-11-16: at the 15-tab limit the count box turns red (border and number).
        className={`flex h-8 items-center gap-1.5 rounded-gms-md border bg-gms-surface px-2 text-gms-body font-medium disabled:text-gms-text-placeholder ${
          tabs.length >= MAX_TABS ? "border-gms-danger text-gms-danger" : "border-gms-border text-gms-text"
        } ${focusRing}`}
      >
        {tabs.length}
        <ChevronDown aria-hidden size={16} strokeWidth={1.75} />
      </button>
      {isOpen && (
        <div
          id={menuId}
          role="menu"
          aria-label={t("openPages")}
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-10 z-50 w-[280px] overflow-hidden rounded-gms-md border border-gms-border bg-gms-surface py-1 shadow-gms-overlay"
        >
          <ul className="max-h-[calc(var(--app-vh)*0.6)] overflow-y-auto">
            {tabs.map((tab) => {
              const title = text.title(tab.title);
              return (
                <li key={tab.id} className={`flex items-center gap-2 px-2 ${tab.id === activeId ? "bg-[#FFFFFF]" : "hover:bg-gms-surface-sunken"}`}>
                  <button
                    type="button"
                    role="menuitem"
                    title={title}
                    onClick={() => {
                      close(false);
                      onSelect(tab.id);
                    }}
                    className={`min-w-0 flex-1 truncate rounded-gms-sm px-1 py-2 text-left text-gms-body ${tab.id === activeId ? "font-semibold text-gms-text" : "text-gms-text-muted"} ${focusRing}`}
                  >
                    {title}
                  </button>
                  {tab.dirty && tab.id !== activeId && <span aria-label={t("unsavedChanges")} role="img" className="size-1.5 shrink-0 rounded-full bg-gms-primary" />}
                  {/* The open-tabs list keeps every × visible: its rows are a menu, not the strip. */}
                  <CloseButton title={title} alwaysVisible onClick={() => onClose(tab.id)} />
                </li>
              );
            })}
          </ul>
          <div className="border-t border-gms-border pt-1">
            <button
              type="button"
              role="menuitem"
              disabled={closeAllDisabled}
              onClick={() => {
                close(true);
                onCloseAll();
              }}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left text-gms-body text-gms-text-muted hover:bg-gms-surface-sunken disabled:text-gms-text-placeholder ${focusRing}`}
            >
              <CircleX aria-hidden size={18} strokeWidth={1.5} />
              {t("closeAll")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
