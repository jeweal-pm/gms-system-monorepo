import type { ReactNode } from "react";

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
export function ProfileSection({ id, title, children }: Readonly<{ id: string; title: string; children: ReactNode }>) {
  const titleId = `${id}-title`;
  return (
    <section aria-labelledby={titleId} className="min-w-0 border-t border-gms-border py-6 first-of-type:border-t-0 first-of-type:pt-0 last-of-type:pb-0 lg:col-start-2">
      <h2 id={titleId} className={sectionTitle}>
        {title}
      </h2>
      <div className="max-w-[860px] min-w-0">{children}</div>
    </section>
  );
}

/** Two-column field grid (one column below 768 px): 16 px between the columns, 20 px between the rows (owner design 2026-12-04). */
export const fieldGrid = "grid grid-cols-1 items-start gap-x-4 gap-y-5 md:grid-cols-2";
