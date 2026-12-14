"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { isNavItemActive, type NavDisclosure, type NavLink } from "./navigation";

export const sidebarFocusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gms-primary";
/** Shared row look of `SidebarLink` and the disclosure parent: 36 px, padding 10, gap 8, 15 px label. */
/** Sidebar row icons render at 20 × 20 px (owner 2026-12-14; was 16, owner 2026-10-20). */
export const SIDEBAR_ICON_SIZE = 20;
export const sidebarRow = `flex h-9 w-full items-center gap-2 rounded-gms-md px-2.5 text-left text-gms-body leading-5 text-gms-text transition-colors hover:bg-gms-nav-active ${sidebarFocusRing}`;

/** Sub-item (N-04): no icon, label aligned with the parent label (36 px inset), 14 px secondary text. */
function SidebarSubLink({ item, pathname, onNavigate }: Readonly<{ item: NavLink; pathname: string; onNavigate?: () => void }>) {
  const active = isNavItemActive(item, pathname);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onNavigate={onNavigate}
      className={`flex h-8 items-center rounded-gms-md pr-2.5 pl-9 text-gms-body leading-5 transition-colors hover:bg-gms-nav-active ${sidebarFocusRing} ${
        active ? "bg-gms-nav-active font-semibold text-gms-text" : "text-gms-text-secondary"
      }`}
    >
      <span className="gms-nav-label truncate">{item.label}</span>
    </Link>
  );
}

/**
 * Disclosure parent (D-05, APG disclosure navigation): a button with `aria-expanded`/`aria-controls`
 * and a › / ⌄ chevron; children are `inert` while closed, so Tab skips them. No active style on
 * the parent (Q-NAV-03); the active child carries `aria-current="page"`.
 */
export function SidebarDisclosure({
  item,
  listId,
  open,
  onToggle,
  pathname,
  onNavigate,
}: Readonly<{ item: NavDisclosure; listId: string; open: boolean; onToggle: () => void; pathname: string; onNavigate?: () => void }>) {
  const Icon = item.icon;
  return (
    <>
      {/* The chevron sits 3 px from the right edge (S3: ≈10 px) and the label may run up to it, so the
          longest labels ("Account Outstanding" ≈150 px on Windows rendering) are not truncated. */}
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={onToggle} className={`${sidebarRow} relative pr-[21px]`}>
        <Icon aria-hidden size={SIDEBAR_ICON_SIZE} strokeWidth={1.5} className="gms-nav-icon shrink-0" />
        <span className="gms-nav-label min-w-0 flex-1 truncate">{item.label}</span>
        {/* Owner 2026-12-14: the chevron turns › → ⌄ and the list slides open / closed (200 ms, none with reduced motion). */}
        <ChevronRight aria-hidden size={20} strokeWidth={1.5} className={`absolute top-1/2 right-[3px] -translate-y-1/2 transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? "rotate-90" : ""}`} />
      </button>
      {/* Closed children are `inert` (Tab skips them, hidden from assistive tech) while the 0fr row animates the height. */}
      <div
        data-disclosure-panel
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
        inert={!open}
      >
        {/* Owner 2026-12-14: 4 px between sub items and above the first. */}
        <ul id={listId} className="flex min-h-0 flex-col gap-1 overflow-hidden pt-1">
          {item.children.map((child) => (
            <li key={child.id}>
              <SidebarSubLink item={child} pathname={pathname} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
