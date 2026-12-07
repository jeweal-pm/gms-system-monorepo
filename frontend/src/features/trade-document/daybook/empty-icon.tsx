import type { SVGProps } from "react";

/**
 * daybook-filters empty state (ui-spec "Empty"): 48 px, stroke 2, `currentColor` (#1C252E), round caps / joins — a
 * document with two lines and a magnifier, the Daybook rail icon's shape drawn on a 48 grid. Replaces `FileSearch` in
 * the Daybook only.
 */
export function DaybookEmptyIcon({ className = "size-12", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className} {...props}>
      <path d="M38 19V16.6C37.984 10.993 37.81 8.021 35.934 6.108C33.866 4 30.539 4 23.883 4H20.118C13.463 4 10.135 4 8.068 6.108C6 8.217 6 11.611 6 18.4V27.6C6 34.387 6 37.781 8.068 39.89C9.903 41.762 12.732 41.973 18 41.996" />
      <path d="M37.353 39.377L42 44M37.353 39.377C35.725 40.998 33.48 42 31 42C26.03 42 22 37.971 22 33C22 28.029 26.03 24 31 24C35.971 24 40 28.029 40 33C40 35.492 38.99 37.748 37.353 39.377Z" />
      <path d="M14 14H30" />
      <path d="M14 22H20" />
    </svg>
  );
}
