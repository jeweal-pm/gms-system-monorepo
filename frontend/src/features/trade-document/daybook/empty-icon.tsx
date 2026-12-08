import type { SVGProps } from "react";

/**
 * daybook-filters empty state (ui-spec "Empty"): the owner's SVG (2026-12-04) — 48 px, stroke 2, `currentColor`
 * (#1C252E), round caps / joins; a document with two lines and a magnifier. Replaces `FileSearch` in the Daybook only.
 */
export function DaybookEmptyIcon({ className = "size-12", ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className} {...props}>
      <path d="M38 19V16.6C37.984 10.9943 37.8102 8.0224 35.934 6.10884C33.8664 4 30.5388 4 23.8832 4H20.1184C13.4629 4 10.1352 4 8.0676 6.10884C6 8.21766 6 11.6118 6 18.4V27.6C6 34.3882 6 37.7824 8.0676 39.8912C9.9031 41.7632 12.7317 41.9734 18 41.997" />
      <path d="M37.3506 39.3772L42 44M40 33C40 28.0294 35.9706 24 31 24C26.0294 24 22 28.0294 22 33C22 37.9706 26.0294 42 31 42C35.9706 42 40 37.9706 40 33Z" />
      <path d="M14 14H30" />
      <path d="M14 22H20" />
    </svg>
  );
}
