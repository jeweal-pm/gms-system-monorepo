"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useApprovalTotal } from "@/features/approve-center/api";
import { capCount } from "@/features/approve-center/model";
import { GmsMark } from "./gms-mark";
import { useNavText } from "./nav-text";
import { activeDisclosureIds, isNavItemActive, sidebarSections, visibleSections, type NavLink } from "./navigation";
import { NavLabel, SIDEBAR_ICON_SIZE, SidebarDisclosure, sidebarFocusRing, sidebarRow, UPCOMING_TEXT } from "./sidebar-disclosure";
import { type SidebarFocusRequest, type TakeSidebarFocusRequest } from "./sidebar-rail";
import { useMenuAccess } from "./use-menu-access";

/** C-AP-01: the Approve total pill (26 × 20, #E2F0F0 / #1C7B80), capped at 99+. */
export function SidebarCountBadge({ count }: { count: number }) {
  const t = useTranslations("shell");
  return (
    <span className="ml-auto inline-flex h-5 min-w-[26px] shrink-0 items-center justify-center rounded-full bg-gms-count-badge px-1.5 text-gms-label font-medium text-gms-count-badge-text tabular-nums">
      <span className="sr-only">, </span>
      {capCount(count)}
      <span className="sr-only">{t("waitingForApproval")}</span>
    </span>
  );
}

function SidebarLink({ item, pathname, onNavigate, badge }: Readonly<{ item: NavLink; pathname: string; onNavigate?: () => void; badge?: number | null }>) {
  const active = isNavItemActive(item, pathname);
  const Icon = item.icon;
  return (
    <Link href={item.href} aria-current={active ? "page" : undefined} onNavigate={onNavigate} className={`${sidebarRow} ${active ? "bg-gms-nav-active font-semibold" : ""} ${item.stage === "upcoming" ? UPCOMING_TEXT : ""}`}>
      {Icon && <Icon aria-hidden size={SIDEBAR_ICON_SIZE} strokeWidth={1.5} className="gms-nav-icon shrink-0" />}
      <NavLabel label={item.label} stage={item.stage} className="gms-nav-label truncate" />
      {badge ? <SidebarCountBadge count={badge} /> : null}
    </Link>
  );
}

/**
 * Disclosure parents opened in this browser tab. In-memory only (not persisted, ui-spec); it lets
 * opening stay additive across client navigations, which remount the shell. It is mutated only in a
 * client effect, so it is empty on the server and at hydration and the first render stays deterministic.
 */
const rememberedOpenIds = new Set<string>();

/** The desktop sidebar's focus request after a rail group opens it (the toggle itself now sits above, in app-shell). */
type CollapseControl = { takeFocusRequest: TakeSidebarFocusRequest };

/**
 * Expanded sidebar (C-01 / N-03; S3, S2): 236 px, #FCFCFC, 1 px #EDEDED right border, padding 16/14,
 * sections with grey group labels, disclosure parents, and, at ≥ md only, the ⇆ "Collapse sidebar"
 * toggle pinned at the bottom (Q-NAV-07). The mobile drawer renders it without `collapse`.
 */
export function Sidebar({
  pathname,
  onNavigate,
  collapse,
  headerAction,
  className = "",
}: Readonly<{
  pathname: string;
  onNavigate?: () => void;
  collapse?: CollapseControl;
  /** Owner design 2026-11-11: the expand / collapse toggle, at the right of the logo row. */
  headerAction?: ReactNode;
  className?: string;
}>) {
  const idPrefix = useId();
  const t = useTranslations("shell");
  const text = useNavText();
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Menus without VIEW are not shown at all (owner 2026-10-17).
  const sections = visibleSections(sidebarSections, useMenuAccess());
  // approve-center FE-AP-003: pending total on the Approve item (no badge while loading, on error or at 0).
  const approvalTotal = useApprovalTotal();
  const [openIds, setOpenIds] = useState(() => new Set([...rememberedOpenIds, ...activeDisclosureIds(pathname)]));
  const [openedForPath, setOpenedForPath] = useState(pathname);

  // Same shell, new route (e.g. /modules/a → /modules/b): open the active child's parent, additively.
  if (openedForPath !== pathname) {
    setOpenedForPath(pathname);
    const missing = activeDisclosureIds(pathname).filter((id) => !openIds.has(id));
    if (missing.length > 0) setOpenIds(new Set([...openIds, ...missing]));
  }

  useEffect(() => {
    rememberedOpenIds.clear();
    for (const id of openIds) rememberedOpenIds.add(id);
  }, [openIds]);

  // On mount and navigation: keep the active item visible (e.g. Barcode Printing or a Report child).
  // Right after a layout switch, the switch's focus request wins instead: focus the collapse toggle, or
  // scroll a section's label into view and focus its first item (Q-NAV-02). The request is taken once
  // and remembered for this pathname, so a repeated effect run cannot undo the section scroll.
  const takeFocusRequest = collapse?.takeFocusRequest;
  const focusRequestRef = useRef<{ pathname: string; request: SidebarFocusRequest | null } | null>(null);
  useEffect(() => {
    focusRequestRef.current ??= { pathname, request: takeFocusRequest?.() ?? null };
    const request = focusRequestRef.current.pathname === pathname ? focusRequestRef.current.request : null;
    if (request?.target === "section") {
      const section = listRef.current?.querySelector<HTMLElement>(`[data-nav-section="${request.sectionId}"]`);
      section?.scrollIntoView({ block: "start" });
      section?.querySelector<HTMLElement>("a[href], button")?.focus({ preventScroll: true });
      return;
    }
    listRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    if (request?.target === "toggle") rootRef.current?.querySelector<HTMLElement>("[data-sidebar-toggle]")?.focus();
  }, [pathname, takeFocusRequest]);

  function toggle(id: string) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div ref={rootRef} className={`flex h-full w-gms-sidebar shrink-0 flex-col gap-[15px] border-r border-gms-border bg-gms-surface-muted px-[14px] py-4 ${className}`}>
      <div className="flex shrink-0 items-start justify-between gap-2">
        <Link href="/" onNavigate={onNavigate} aria-label={t("gmsHome")} className={`flex h-[52px] shrink-0 items-start self-start rounded-gms-sm pt-0.5 ${sidebarFocusRing}`}>
          <GmsMark />
        </Link>
        {/* Owner 2026-12-04: the toggle lines up with the Home tab pin (centre 22 px below the top, as the 36 px tab in the
            40 px tab bar): 6 px from the top, so 10 px above the 16 px padding. */}
        {headerAction && <div data-sidebar-toggle-slot className="-mt-2.5">{headerAction}</div>}
      </div>
      <nav aria-label={t("mainMenu")} className="flex min-h-0 flex-1 flex-col">
        <div ref={listRef} className="scrollbar-none flex min-h-0 flex-1 flex-col gap-[15px] overflow-y-auto">
          {sections.map((section) => {
            const headingId = section.title ? `${idPrefix}-section-${section.id}` : undefined;
            return (
              <div key={section.id} data-nav-section={section.id}>
                {section.title && (
                  <h2 id={headingId} className="mb-1 text-gms-label font-normal text-gms-text-subtle">
                    {text.label(section.title)}
                  </h2>
                )}
                <ul aria-labelledby={headingId} className="flex flex-col gap-1">
                  {section.items.map((item) => (
                    <li key={item.id}>
                      {item.kind === "link" ? (
                        <SidebarLink item={item} pathname={pathname} onNavigate={onNavigate} badge={item.id === "approve" ? approvalTotal : undefined} />
                      ) : (
                        <SidebarDisclosure
                          item={item}
                          listId={`${idPrefix}-sub-${item.id}`}
                          open={openIds.has(item.id)}
                          onToggle={() => toggle(item.id)}
                          pathname={pathname}
                          onNavigate={onNavigate}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
