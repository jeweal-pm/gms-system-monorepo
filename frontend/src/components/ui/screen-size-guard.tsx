import { Monitor, RotateCw } from "lucide-react";

/**
 * Owner 2026-12-11: transaction and report pages need at least 1024 px — the smallest design is the iPad in
 * landscape. Below that a notice covers the page (CSS media queries only, so it is right on the first paint):
 * - < 768 px (phones): the page is not available on a mobile phone.
 * - 768–1023 px (an iPad held upright, or a narrow window): turn the device to landscape.
 * - Owner 2026-12-11 (follow-up): phones get the "not available" notice on EVERY page (`mobileOnly`), Home included;
 *   Home, Setup, Approve and Settings stay usable on an upright iPad.
 */
export const SCREEN_GUARDED_PREFIXES = ["/pre-sale", "/memo", "/purchase-order", "/purchase", "/inventory", "/sale", "/account", "/report"] as const;

/** Whether `pathname` is a transaction or report page (prefix match on a whole path segment). */
export function isScreenGuarded(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return SCREEN_GUARDED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export const MOBILE_TITLE = "Not available on mobile";
export const MOBILE_TEXT = "This page needs a larger screen. Open it on a computer or an iPad in landscape.";
export const ROTATE_TITLE = "Turn your device to landscape";
export const ROTATE_TEXT = "This page needs a wider screen. Rotate your iPad to landscape, or make the window wider.";

/** `mobileOnly`: pages other than transactions / reports are blocked on phones only (< 768 px). */
export function ScreenSizeGuard({ mobileOnly = false }: { mobileOnly?: boolean }) {
  return (
    <div
      data-screen-guard
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="screen-guard-title"
      data-mobile-only={mobileOnly || undefined}
      className={`fixed inset-0 z-[80] flex items-center justify-center bg-gms-page p-6 ${mobileOnly ? "md:hidden" : "lg:hidden"}`}
    >
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        {/* Phones */}
        <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-gms-surface text-gms-primary shadow-gms-overlay md:hidden">
          <Monitor size={28} strokeWidth={1.75} />
        </span>
        <h2 id="screen-guard-title" className="text-lg leading-7 font-semibold text-[#1C252E]">
          <span className="md:hidden">{MOBILE_TITLE}</span>
          <span className="max-md:hidden">{ROTATE_TITLE}</span>
        </h2>
        {/* Tablets held upright */}
        <span aria-hidden className="order-first hidden size-14 items-center justify-center rounded-full bg-gms-surface text-gms-primary shadow-gms-overlay md:flex">
          <RotateCw size={28} strokeWidth={1.75} />
        </span>
        <p className="text-sm leading-5 text-gms-text-secondary">
          <span className="md:hidden">{MOBILE_TEXT}</span>
          <span className="max-md:hidden">{ROTATE_TEXT}</span>
        </p>
      </div>
    </div>
  );
}
