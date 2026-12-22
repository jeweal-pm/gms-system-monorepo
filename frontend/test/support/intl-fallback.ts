import { vi } from "vitest";
import en from "../../messages/en.json";

/**
 * i18n FE-I18N-002/003: the shell and shared components read their text with next-intl. In the app the root layout always
 * provides the messages; most unit tests render a page or component on its own, so without a provider `useTranslations`
 * falls back to the English messages here (the English text the tests assert). Tests that check a language wrap the
 * element in `NextIntlClientProvider` themselves, which takes precedence.
 */
vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  const useTranslations = ((namespace?: string) => {
    try {
      return actual.useTranslations(namespace as never);
    } catch {
      return actual.createTranslator({ locale: "en", messages: en, namespace: namespace as never });
    }
  }) as typeof actual.useTranslations;
  // FE-I18N-004: `useDocText` reads the locale; without a provider it is English.
  const useLocale = (() => {
    try {
      return actual.useLocale();
    } catch {
      return "en";
    }
  }) as typeof actual.useLocale;
  return { ...actual, useTranslations, useLocale };
});
