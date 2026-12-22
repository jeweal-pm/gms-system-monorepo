import { useTranslations } from "next-intl";
import { Monitor } from "lucide-react";

/**
 * Owner 2026-12-11: phones (< 768 px) get a "not available" notice over every page (CSS media query only, so it is
 * right on the first paint). Owner 2026-12-12: no "turn your device to landscape" notice any more — 768 px and wider
 * (an upright iPad, a narrow window) shows the page.
 */
export const MOBILE_TITLE = "Not available on mobile";
export const MOBILE_TEXT = "This page needs a larger screen. Open it on a computer or an iPad in landscape.";

export function ScreenSizeGuard() {
  // i18n FE-I18N-003: MOBILE_TITLE / MOBILE_TEXT stay the English wording (en.json screenGuard).
  const t = useTranslations("screenGuard");
  return (
    <div
      data-screen-guard
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="screen-guard-title"
      className="fixed inset-0 z-[80] flex items-center justify-center bg-gms-page p-6 md:hidden"
    >
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-gms-surface text-gms-primary shadow-gms-overlay">
          <Monitor size={28} strokeWidth={1.75} />
        </span>
        <h2 id="screen-guard-title" className="text-lg leading-7 font-semibold text-[#1C252E]">
          {t("title")}
        </h2>
        <p className="text-sm leading-5 text-gms-text-secondary">{t("text")}</p>
      </div>
    </div>
  );
}
