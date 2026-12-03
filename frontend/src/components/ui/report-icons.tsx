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
export function CalendarIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d="M10.6668 1.33301V3.99967M5.3335 1.33301V3.99967" />
      <path d="M8.66667 2.66699H7.33333C4.81917 2.66699 3.5621 2.66699 2.78105 3.44804C2 4.22909 2 5.48617 2 8.00033V9.33366C2 11.8478 2 13.1049 2.78105 13.8859C3.5621 14.667 4.81917 14.667 7.33333 14.667H8.66667C11.1808 14.667 12.4379 14.667 13.2189 13.8859C14 13.1049 14 11.8478 14 9.33366V8.00033C14 5.48617 14 4.22909 13.2189 3.44804C12.4379 2.66699 11.1808 2.66699 8.66667 2.66699Z" />
      <path d="M2 6.66699H14" />
    </svg>
  );
}

/** Excel export (16 px): the green sheet with the X tile, drawn as vector so it stays sharp. */
export function ExcelIcon({ className }: IconProps) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" className={className}>
      <rect x="4.5" y="1.5" width="10.5" height="13" rx="1" fill="#FFFFFF" stroke="#185C37" strokeWidth="0.8" />
      <path d="M4.5 4.75H15M4.5 8H15M4.5 11.25H15M9.75 1.5V14.5" stroke="#21A366" strokeWidth="0.7" />
      <rect x="1" y="3.5" width="8" height="9" rx="1" fill="#107C41" />
      <path d="M3.1 5.6L6.9 10.4M6.9 5.6L3.1 10.4" stroke="#FFFFFF" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
