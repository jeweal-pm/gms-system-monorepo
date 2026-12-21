import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useNavText } from "./nav-text";
import type { Breadcrumb } from "./navigation";

/**
 * Topbar breadcrumbs: 12 px / 16 px (owner Figma 2026-12-04), earlier items #656B71, current item #1C252E medium (500).
 * Below `md` only the current item is shown so the topbar never scrolls horizontally.
 */
export function Breadcrumbs({ items }: Readonly<{ items: Breadcrumb[] }>) {
  const t = useTranslations("shell");
  // i18n FE-I18N-002: menu and group names are translated; page-specific crumbs stay as the page gives them.
  const text = useNavText();
  return (
    <nav aria-label={t("breadcrumb")} className="min-w-0 ">
      {/* Owner Figma 2026-12-04: Label/12Small-Medium — 12 px / 16 px line; the current page 500 #1C252E. */}
      <ol className="flex min-w-0 items-center gap-2 text-xs leading-4">
        {items.map((item, index) => {
          const isCurrent = index === items.length - 1;
          return (
            <li key={`${index}-${item.label}`} className={`min-w-0 items-center gap-2 ${isCurrent ? "flex" : "hidden md:flex"}`}>
              {index > 0 && <ChevronRight aria-hidden size={12} strokeWidth={2} className="hidden shrink-0 text-gms-text-secondary md:block" />}
              {isCurrent ? (
                <span aria-current="page" className="truncate text-xs leading-4 font-medium text-[#1C252E]">
                  {text.label(item.label)}
                </span>
              ) : item.href ? (
                <Link
                  href={item.href}
                  className="truncate rounded-gms-sm text-gms-text-secondary hover:text-gms-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gms-primary"
                >
                  {text.label(item.label)}
                </Link>
              ) : (
                <span className="truncate text-gms-text-secondary">{text.label(item.label)}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
