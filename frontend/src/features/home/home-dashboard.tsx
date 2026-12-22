"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { authTrpc } from "@/lib/auth-trpc";
import { retryTransient } from "@/lib/trpc-error";
import { useNavText } from "./nav-text";
import { canViewWith, homeCards, visibleHomeCards, type HomeCard } from "./navigation";

/** Shown when the user may view none of the shortcut menus (user-permission SA rev 3 D3-02). */
export const NO_SHORTCUTS_MESSAGE = "You don't have access to any menu yet. Ask your administrator.";
export const ACCESS_ERROR_MESSAGE = "Couldn't load your menu access. Refresh the page to try again.";

/** True when the access check answered and no shortcut is left (not while loading, not on an error). */
export function hasNoShortcuts(loaded: boolean, cards: readonly HomeCard[] | undefined): boolean {
  return loaded && (cards?.length ?? 0) === 0;
}

export const shortcutCount = (cards: readonly HomeCard[]) => cards.reduce((total, card) => total + card.blocks.reduce((sum, block) => sum + block.links.length, 0), 0);

/**
 * Home shortcuts (owner design 2026-11-09): the sidebar's menus as cards, 4 columns on wide screens. A card with
 * several blocks (Memo, Account, Report) lays them out in two columns; a titled block is a sub-group.
 */
export function HomeDashboard() {
  // Same query and cache as the sidebar (useMenuAccess): a menu without VIEW is not shown.
  const mine = authTrpc.permission.mine.useQuery(undefined, { retry: retryTransient, staleTime: 30_000 });
  const cards = visibleHomeCards(homeCards, (permission) => canViewWith(mine.data, permission));
  const t = useTranslations("home");

  return (
    // Owner design 2026-11-30: 24px page padding; the cards (4 × 363 px, 24 px apart) are centred.
    <div className="min-h-full bg-gms-page p-6">
      <div className="mx-auto max-w-[1524px] pb-4 pt-7">
        <div className="mb-8">
          <h1 className="text-2xl leading-8 font-semibold text-[#1C252E]">{t("shortcuts")}</h1>
          <p className="text-gms-body text-[#656B71]">
            {t("summary", { groups: cards.length, shortcuts: shortcutCount(cards) })}
          </p>
        </div>
        <section className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-label={t("shortcuts")}>
          {cards.map((card) => (
            <HomeCardView key={card.id} card={card} />
          ))}
        </section>
        {hasNoShortcuts(mine.isSuccess, cards) && (
          <p role="status" className="rounded-gms-md border border-gms-border bg-gms-surface-muted px-4 py-3 text-gms-body text-gms-text-secondary">
            {t("noShortcuts")}
          </p>
        )}
        {mine.isError && <p className="mt-4 text-gms-label text-amber-700">{t("accessError")}</p>}
      </div>
    </div>
  );
}

/**
 * A shortcut card (owner design 2026-11-30): padding 24, white, title 14 semibold, 16 px under it; links 14 / 20,
 * 16 px apart. A card with several blocks has two columns: the last block on the right, the others on the left
 * (Report: Stock Movement then Aging Stock | Sale Report), 24 px between blocks.
 */
export function HomeCardView({ card }: Readonly<{ card: HomeCard }>) {
  const twoColumns = card.blocks.length > 1;
  const columns = twoColumns ? [card.blocks.slice(0, -1), card.blocks.slice(-1)] : [card.blocks];
  const text = useNavText();
  return (
    <article className="min-h-[250px] rounded-[8px] border border-[#EEF0F2] bg-white p-6">
      <h2 className="mb-4 text-gms-body font-semibold text-[#1C252E]">{text.label(card.title)}</h2>
      <div className={twoColumns ? "grid grid-cols-2 gap-x-6" : undefined}>
        {columns.map((blocks, column) => (
          <div key={column} className="flex min-w-0 flex-col gap-6">
            {blocks.map((block, index) => (
              <div key={block.title ?? `links-${index}`} className="flex min-w-0 flex-col gap-4">
                {block.title && <h3 className="text-xs leading-4 text-[#A0A8AF]">{text.label(block.title)}</h3>}
                <ul className="flex flex-col gap-4">
                  {block.links.map((entry) => (
                    <li key={entry.id}>
                      <Link href={entry.href} className="block truncate text-gms-body text-[#656B71] transition hover:text-[#0E5E63] hover:underline">
                        {text.label(entry.label)}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        ))}
      </div>
    </article>
  );
}
