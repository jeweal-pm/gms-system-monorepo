"use client";

import type { ReactNode } from "react";
import { useDocText } from "@/i18n/doc-text";

/**
 * Owner design 2026-12-04 (Form/Input/Form Label): section and "Company Logo" titles 14 px / 500 / 20 px, #1C252E.
 * About 30 px to the fields: the design group label carries 14 px of its own below the text, plus the 16 px gap.
 */
export const sectionTitle = "mb-[30px] text-sm leading-5 font-medium text-[#1C252E]";

/**
 * CP-03 (company-profile UI revision 3): a section of the form column. The title sits above its
 * fields (no label column any more); a 1 px divider runs across the form column above every section
 * but the first, with 24 px above and below it (owner design 2026-12-04). Fields stay within 860 px. At ≥ 1024 px
 * every section sits in the page grid's second column, beside the Company Logo column.
 */
export function ProfileSection({
  id,
  title,
  titleAdornment,
  actions,
  description,
  children,
}: Readonly<{
  id: string;
  title: string;
  /** company-bank-accounts CBA-04: shown right after the title (e.g. a count badge). */
  titleAdornment?: ReactNode;
  /** company-bank-accounts CBA-04: right side of the title row (e.g. Show all | Hide all). */
  actions?: ReactNode;
  /** company-bank-accounts revision 2: one line under the title (id `${id}-description`), 24 px above the fields. */
  description?: string;
  children: ReactNode;
}>) {
  const tx = useDocText();
  const titleId = `${id}-title`;
  const compact = Boolean(titleAdornment || actions || description);
  const heading = (
    <h2 id={titleId} className={compact ? "text-sm leading-5 font-medium text-[#1C252E]" : sectionTitle}>
      {tx(title)}
    </h2>
  );
  return (
    <section aria-labelledby={titleId} className="min-w-0 border-t border-gms-border py-6 first-of-type:border-t-0 first-of-type:pt-0 last-of-type:pb-0 lg:col-start-2">
      {titleAdornment || actions ? (
        <div className="flex max-w-[860px] min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <div className="flex items-center gap-2">
            {heading}
            {titleAdornment}
          </div>
          {actions}
        </div>
      ) : (
        heading
      )}
      {description && (
        <p id={`${id}-description`} className="mt-1 mb-6 text-sm text-gms-text-secondary">
          {tx(description)}
        </p>
      )}
      <div className="max-w-[860px] min-w-0">{children}</div>
    </section>
  );
}

/** Two-column field grid (one column below 768 px): 16 px between the columns, 20 px between the rows (owner design 2026-12-04). */
export const fieldGrid = "grid grid-cols-1 items-start gap-x-4 gap-y-5 md:grid-cols-2";
