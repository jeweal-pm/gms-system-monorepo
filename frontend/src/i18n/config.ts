/**
 * i18n (owner 2026-12-18): Thai and English to start. The chosen language lives in the `NEXT_LOCALE` cookie, so URLs stay
 * as they are (no `/th/...` prefix). English is the default because every screen is written in English today.
 */
export const LOCALES = ["en", "th"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_COOKIE = "NEXT_LOCALE";
/** One year: the choice survives sign-out and browser restarts on this device. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

/** Any unknown or missing cookie value falls back to the default, never to user input. */
export function resolveLocale(value: string | undefined | null): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
