/**
 * Report toolbar icons from the owner's Figma (2026-12-03): the party filter (people), the date range (calendar) and Excel.
 * Stroke icons follow `currentColor`; the Excel mark keeps its brand greens.
 */

type IconProps = { className?: string };

/** Vendor / customer filter (18 px people icon). */
export function PartyIcon({ className }: IconProps) {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M13.875 5.25C13.875 6.90686 12.5318 8.25 10.875 8.25C9.21817 8.25 7.875 6.90686 7.875 5.25C7.875 3.59314 9.21817 2.25 10.875 2.25C12.5318 2.25 13.875 3.59314 13.875 5.25Z" />
      <path d="M6 8.25C4.75736 8.25 3.75 7.24264 3.75 6C3.75 4.75736 4.75736 3.75 6 3.75" />
      <path d="M10.875 10.5C7.35938 10.5 5.25 12.375 5.25 14.25C5.25 15.0784 5.8796 15.75 6.65625 15.75H15.0938C15.8704 15.75 16.5 15.0784 16.5 14.25C16.5 12.375 14.3906 10.5 10.875 10.5Z" />
      <path d="M3 14.9989H2.625C2.00368 14.9989 1.5 14.4233 1.5 13.7132C1.5 12.5043 2.4548 11.2954 4.125 10.7705" />
    </svg>
  );
}

/** Start / Due calendar (16 px). */
/** Owner 2026-12-17: the one calendar icon of the website (date fields, Start → Due ranges); #1C252E unless the caller tints it. */
export function CalendarIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M10.6666 1.33333V3.99999M5.33325 1.33333V3.99999" />
      <path d="M8.66667 2.66667H7.33333C4.81917 2.66667 3.5621 2.66667 2.78105 3.44772C2 4.22877 2 5.48585 2 8.00001V9.33334C2 11.8475 2 13.1046 2.78105 13.8856C3.5621 14.6667 4.81917 14.6667 7.33333 14.6667H8.66667C11.1808 14.6667 12.4379 14.6667 13.2189 13.8856C14 13.1046 14 11.8475 14 9.33334V8.00001C14 5.48585 14 4.22877 13.2189 3.44772C12.4379 2.66667 11.1808 2.66667 8.66667 2.66667Z" />
      <path d="M2 6.66667H14" />
    </svg>
  );
}

/**
 * Owner 2026-12-15: one Excel mark on the whole website — reports use the same PNG as the page headers
 * (document-actions ExcelIcon, /icons/excel.png) instead of a hand-drawn vector.
 */
export { ExcelIcon } from "./document-actions";

/** Owner SVG 2026-12-15: the report toolbar's "Show subtasks" icon (a collapsed row over two sub lines), 16 px artboard. */
export function SubtasksIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11.9997 2.6665H3.99967C3.06625 2.6665 2.59954 2.6665 2.24302 2.84816C1.92942 3.00795 1.67445 3.26292 1.51466 3.57652C1.33301 3.93304 1.33301 4.39975 1.33301 5.33317C1.33301 6.26659 1.33301 6.7333 1.51466 7.08984C1.67445 7.40344 1.92942 7.65837 2.24302 7.81817C2.59954 7.99984 3.06625 7.99984 3.99967 7.99984H11.9997C12.9331 7.99984 13.3998 7.99984 13.7563 7.81817C14.0699 7.65837 14.3249 7.40344 14.4847 7.08984C14.6663 6.7333 14.6663 6.26659 14.6663 5.33317C14.6663 4.39975 14.6663 3.93304 14.4847 3.57652C14.3249 3.26292 14.0699 3.00795 13.7563 2.84816C13.3998 2.6665 12.9331 2.6665 11.9997 2.6665Z" />
      <path d="M11.9997 4.66652C11.9997 4.66652 11.0177 5.99984 10.6663 5.99984C10.3149 5.99984 9.33301 4.6665 9.33301 4.6665" />
      <path d="M1.33301 10.6665H9.33301" />
      <path d="M1.33301 13.3335H9.33301" />
    </svg>
  );
}
