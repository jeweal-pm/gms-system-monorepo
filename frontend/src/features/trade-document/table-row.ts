import { useEffect, type RefObject } from "react";

/**
 * Transaction table look (owner table guide 2026-11-27); the CSS lives in globals.css (`.gms-row`, `.gms-head`).
 * Header #E9EDED (neutral group 30%); rows white, 56px; states come from data attributes.
 */
export const TABLE_HEAD = "gms-head bg-[#E9EDED]";

/** Abbreviations that stay in capitals inside a heading. */
const HEAD_KEEP = new Set(["ID", "PU", "PO", "MR", "SA", "STL", "THB", "USD"]);
/**
 * Owner 2026-11-30 (QA TC-26): table and modal headings in sentence case — the first letter is a capital, the rest
 * small ("Stone code", "Color · clarity", "Cer no."); abbreviations such as ID / PU / PO stay as written.
 */
export function headCase(text: string): string {
  let first = true;
  return text.replace(/[A-Za-z][A-Za-z.]*/g, (word) => {
    const keep = HEAD_KEEP.has(word.replace(/\.$/, ""));
    let out = keep ? word : word.toLowerCase();
    if (first && !keep) out = out.charAt(0).toUpperCase() + out.slice(1);
    first = false;
    return out;
  });
}
/**
 * Owner 2026-12-04: report tables (outstanding, O/S, aging) keep a fixed height and scroll inside, so the pager under
 * them stays on screen. At least 20 rem; otherwise the viewport less the page chrome above and the pager below.
 * The header row stays put (sticky top-0 on the thead).
 */
export const REPORT_TABLE_SCROLL = "gms-head-band max-h-[max(20rem,calc(var(--app-vh)-23rem))] overflow-auto";
/**
 * Owner 2026-12-15: the bordered, rounded frame around REPORT_TABLE_SCROLL. It clips the scroll box's vertical
 * scrollbar gutter (useHeadBand pulls the box out by the gutter width), so tinted rows reach the right edge with no
 * white strip; the box still scrolls by wheel, touch and keyboard, and the horizontal bar stays.
 */
export const REPORT_TABLE_FRAME = "overflow-hidden rounded-gms-md border bg-gms-surface";

export const TABLE_ROW = "gms-row border-b border-[#EEF0F2] bg-white";

/** Data attributes for a row's state: active (the row shown in the side panel), checkbox active, error. */
export function rowState(state: { active?: boolean; checked?: boolean; error?: boolean }) {
  return {
    "data-active": state.active ? "" : undefined,
    "data-checked": state.checked ? "" : undefined,
    "data-error": state.error ? "" : undefined,
  } as const;
}

/** Guide column groups: head 30%, sub-head 18%, cell 8%. */
export const COLUMN_TONE = {
  neutral: { head: "bg-[#E9EDED]", sub: "bg-[#F2F4F4]", body: "bg-[#FFFFFF]" },
  green: { head: "bg-[#C0E2CE]", sub: "bg-[#D9EEE1]", body: "bg-[#EEF7F2]" },
  red: { head: "bg-[#F4CBCE]", sub: "bg-[#F8E0E2]", body: "bg-[#FCF1F2]" },
  purple: { head: "bg-[#DDCEEE]", sub: "bg-[#EBE1F5]", body: "bg-[#F6F2FB]" },
  orange: { head: "bg-[#F6DCC0]", sub: "bg-[#F9EAD9]", body: "bg-[#FDF6EE]" },
  blue: { head: "bg-[#C5D7F4]", sub: "bg-[#DCE7F8]", body: "bg-[#F0F4FC]" },
  teal: { head: "bg-[#B7CDCF]", sub: "bg-[#D4E1E2]", body: "bg-[#ECF2F2]" },
} as const;

/**
 * Owner 2026-11-30: keeps `--gms-end-w` on the table equal to the width of its last header cell (More), so the
 * sticky Amount column (`gms-end2`) sits right next to the sticky More column (`gms-end`).
 */
export function useStickyEnd(tableRef: RefObject<HTMLTableElement | null>) {
  useEffect(() => {
    const table = tableRef.current;
    const last = table?.querySelector<HTMLElement>("thead tr:first-child > :last-child");
    if (!table || !last || typeof ResizeObserver === "undefined") return;
    const apply = () => table.style.setProperty("--gms-end-w", `${last.offsetWidth}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(last);
    return () => observer.disconnect();
  }, [tableRef]);
}

/**
 * Owner 2026-12-15: every item section heading ("Item 5 rows" + its tools) is the same: an 18 px title and a 36 px tall
 * row whether or not it has a From Stock / PU button, so switching between pages never moves the table.
 */
export const ITEM_SECTION_HEAD = "relative mb-4 flex min-h-9 flex-wrap items-center gap-4";
export const ITEM_SECTION_TITLE = "text-lg font-medium text-[#1C252E]";

/**
 * Owner design 2026-12-15 (report layout): the title sits on the grey page; the body (KPI cards, filters, toolbar, table,
 * pager) is one white card with 24 px padding and rounded corners. Every report page uses these two.
 */
export const REPORT_PAGE = "min-h-full space-y-4 bg-gms-page p-4 sm:p-6";
export const REPORT_CARD = "space-y-4 rounded-gms-lg bg-gms-surface p-4 sm:p-6";

/**
 * Owner 2026-12-16: the left edge of a column locked to the right of a table — a 1 px line plus a soft shadow to the left.
 * Owner 2026-12-17: it hides once the table is scrolled fully right (globals.css `.gms-lock-edge`).
 */
export const LOCKED_COLUMN_EDGE = "gms-lock-edge";
