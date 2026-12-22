"use client";

import type { ReactNode } from "react";
import { ViewModeProvider } from "@/features/quotation/components/ui";
import { useDocText } from "@/i18n/doc-text";

/** "Quotation No.:" → "Quotation Details". */
export const detailsTitle = (noLabel: string) => `${noLabel.replace(/\s*No\.?:?\s*$/, "").trim()} Details`;

/**
 * Owner design 2026-11-30 (Revamped / View Only): in view mode the header fields become a "<Doc> Details" card:
 * a bordered box (radius 8) with its title (padding 20, line under it) over one row of label / value pairs
 * (padding 12 / 20 / 18, 24 apart). The page's own fields stay in place and are restyled as text by `.gms-view-body`
 * (globals.css), so every transaction page gets it without a second copy of its fields.
 * `inset`: add the 24 px around the card (pages whose card has no padding of its own).
 */
export function ViewDetails({ view, title, inset = false, children }: Readonly<{ view: boolean; title: string; inset?: boolean; children?: ReactNode }>) {
  const tx = useDocText();
  if (!view) return <>{children}</>;
  return (
    <div className={inset ? "p-6" : undefined}>
      <section aria-label={tx(title)} className="rounded-[8px] border border-[#E3E6EA]">
        <h2 className="border-b border-[#E3E6EA] px-5 py-5 text-gms-body font-semibold text-[#1C252E]">{tx(title)}</h2>
        <div className="gms-view-body px-5 pt-3 pb-[18px]"><ViewModeProvider value>{children}</ViewModeProvider></div>
      </section>
    </div>
  );
}
