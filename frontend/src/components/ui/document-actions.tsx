/**
 * Owner design 2026-12-12: the page header's Print · Excel | Duplicate · Refresh actions, one set for every page that has
 * them. The 1280 design (drawn at × 2/3 of these sizes) has 18.67 px buttons, 10.67 px icons with 0.67 px strokes, 5.33 px
 * gaps and a 3 × 10 px divider; here they are 28 / 16 / 1 / 8 and the page zoom scales them (globals.css).
 * Stroke icons follow `currentColor` (#1C252E, #A9A9A9 when disabled); the Excel mark keeps its greens.
 */
type IconProps = { className?: string };

/** The owner's Excel mark (design PNG, 64 px for sharp 2× / 3× screens), 16 px (10.67 at 1280). */
export function ExcelIcon({ className }: IconProps) {
  // A 6.5 kB static icon: next/image would add a loader round-trip for nothing.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/icons/excel.png" alt="" aria-hidden="true" width={16} height={16} draggable={false} className={className} />;
}

/** Button box: 28 px square, radius 8 (important: the IconButtons have their own size), #1C252E; disabled → solid #A9A9A9. */
export const ACTION_BUTTON_CLASS =
  "!size-7 !rounded-lg !text-[#1C252E] disabled:!text-[#A9A9A9] disabled:!opacity-100 aria-disabled:!text-[#A9A9A9] aria-disabled:!opacity-100";

/**
 * The Excel button: same box. Owner 2026-12-12: disabled greys the mark like the other icons — the colour PNG turns
 * grey (grayscale) and light (≈ #A9A9A9); the button itself keeps full opacity like the others.
 */
export const EXCEL_BUTTON_CLASS =
  "!size-7 !rounded-lg disabled:!opacity-100 aria-disabled:!opacity-100 [&:disabled_img]:opacity-45 [&:disabled_img]:grayscale [&[aria-disabled=true]_img]:opacity-45 [&[aria-disabled=true]_img]:grayscale";

/** The action row: 8 px between buttons. */
export const ACTION_ROW_CLASS = "flex items-center gap-2";

/** The "|" between Excel and Duplicate (3 × 10 at 1280). */
export function ActionDivider() {
  return <span aria-hidden="true" className="h-[15px] w-[1.5px] shrink-0 rounded-full bg-[#EDEDED]" />;
}

export function PrintIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="0 0 10.6667 10.6667" fill="none" stroke="currentColor" strokeWidth={0.666667} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M2.66669 8H1.7778C1.54206 8 1.31596 7.90635 1.14927 7.73965C0.982567 7.57295 0.888916 7.34686 0.888916 7.11111V4.88889C0.888916 4.65314 0.982567 4.42705 1.14927 4.26035C1.31596 4.09365 1.54206 4 1.7778 4H8.88892C9.12466 4 9.35076 4.09365 9.51746 4.26035C9.68415 4.42705 9.77781 4.65314 9.77781 4.88889V7.11111C9.77781 7.34686 9.68415 7.57295 9.51746 7.73965C9.35076 7.90635 9.12466 8 8.88892 8H8.00003" />
      <path d="M2.66675 3.99978V1.33312C2.66675 1.21524 2.71357 1.1022 2.79692 1.01885C2.88027 0.935497 2.99332 0.888672 3.11119 0.888672H7.55564C7.67351 0.888672 7.78656 0.935497 7.86991 1.01885C7.95326 1.1022 8.00008 1.21524 8.00008 1.33312V3.99978" />
      <path d="M3.11119 6.22266H7.55564C7.8011 6.22266 8.00008 6.42164 8.00008 6.6671V9.33377C8.00008 9.57923 7.8011 9.77821 7.55564 9.77821H3.11119C2.86573 9.77821 2.66675 9.57923 2.66675 9.33377V6.6671C2.66675 6.42164 2.86573 6.22266 3.11119 6.22266Z" />
    </svg>
  );
}

export function DuplicateIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="4 4 10.6667 10.6667" fill="none" stroke="currentColor" strokeWidth={0.666667} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M10.2227 7.11133V9.77799M11.5583 8.44244H8.8916" />
      <path d="M7.11108 8.88867V7.99978C7.11108 6.53319 7.11108 5.79989 7.5667 5.34429C8.02231 4.88867 8.75562 4.88867 10.2222 4.88867C11.6888 4.88867 12.4221 4.88867 12.8777 5.34429C13.3333 5.79989 13.3333 6.53319 13.3333 7.99978V8.88867C13.3333 10.3553 13.3333 11.0885 12.8777 11.5442C12.4221 11.9998 11.6888 11.9998 10.2222 11.9998C8.75562 11.9998 8.02231 11.9998 7.5667 11.5442C7.11108 11.0885 7.11108 10.3553 7.11108 8.88867Z" />
      <path d="M5.33325 6.66699V10.667C5.33325 12.1336 5.33325 12.8669 5.78887 13.3225C6.24447 13.7781 6.97777 13.7781 8.44436 13.7781H11.5555" />
    </svg>
  );
}

export function RefreshIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="0 0 10.6667 10.6667" fill="none" stroke="currentColor" strokeWidth={0.666667} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M9.10565 6.66634C8.55654 8.21994 7.0749 9.33301 5.33325 9.33301C3.12411 9.33301 1.33325 7.54216 1.33325 5.33301C1.33325 3.12387 3.12411 1.33301 5.33325 1.33301C6.99067 1.33301 8.41263 2.34103 9.01952 3.77745" />
      <path d="M6.66675 3.99967H8.00008C8.62861 3.99967 8.94288 3.99967 9.13817 3.80441C9.33341 3.60915 9.33341 3.29488 9.33341 2.66634V1.33301" />
    </svg>
  );
}
