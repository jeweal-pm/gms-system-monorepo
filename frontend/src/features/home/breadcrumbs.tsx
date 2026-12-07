import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { Breadcrumb } from "./navigation";

/**
 * Topbar breadcrumbs: 12 px / 16 px (owner Figma 2026-12-04), earlier items #656B71, current item #1C252E medium (500).
 * Below `md` only the current item is shown so the topbar never scrolls horizontally.
 */
export function Breadcrumbs({ items }: Readonly<{ items: Breadcrumb[] }>) {
  return (
    <nav aria-label="Breadcrumb" className="min-w-0 ">
      {/* Owner Figma 2026-12-04: Label/12Small-Medium — 12 px / 16 px line; the current page 500 #1C252E. */}
      <ol className="flex min-w-0 items-center gap-2 text-xs leading-4">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          return (
            <li key={`${index}-${item.label}`} className={`min-w-0 items-center gap-2 ${isCurrent ? "flex" : "hidden md:flex"}`}>
              {index > 0 && <ChevronRight aria-hidden size={12} strokeWidth={2} className="hidden shrink-0 text-gms-text-secondary md:block" />}
              {isCurrent ? (
                <span aria-current="page" className="truncate text-xs leading-4 font-medium text-[#1C252E]">
                  {item.label}
                </span>
              ) : item.href ? (
                <Link
                  href={item.href}
                  className="truncate rounded-gms-sm text-gms-text-secondary hover:text-gms-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary"
                >
                  {item.label}
                </Link>
              ) : (
                <span className="truncate text-gms-text-secondary">{item.label}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
